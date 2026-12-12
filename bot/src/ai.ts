// Трактовка для бота: та же инструкция для модели, та же очередь моделей и тот же демо-режим,
// что на сайте (src/lib/ai). Меняется промпт на сайте — трактовки в боте меняются вместе с ним.
//
// Порядок: основная модель → запасные (AI_*_2, AI_*_3) → базовая трактовка по значениям карт.
// Если модель начала не с заголовка расклада, её ответ отбрасывается в пользу запасной: такой
// ответ обычно теряет «Совет» и «Вопрос для размышления».

import { getAiConfig, type AiReady } from "@/lib/ai/config";
import { buildSystemPrompt, buildUserPrompt } from "@/lib/ai/prompt";
import { attemptModel } from "@/lib/ai/providers";
import { looksComplete } from "@/lib/ai/reading-completion";
import { buildDemoReading } from "@/lib/ai/demo";
import { CARDS } from "@/data/cards";
import { appendReadingLog, describeStats, logAttempt, newReadingLog, type ReadingLogEntry } from "@/lib/ai/reading-log";
import { SPREADS } from "@/data/spreads";
import type { ReadingRequest } from "@/lib/reading-protocol";
import { sleep } from "./util";

export interface ReadingResult {
  text: string;
  mode: "ai" | "demo";
  /** ответ оборвался на середине: человек видит часть текста, нужна вторая попытка */
  broken: boolean;
  /**
   * персональная трактовка не получилась и показана базовая. В демо-режиме (ключей нет вовсе)
   * это false: там базовая трактовка — обычный режим работы, а не сбой.
   */
  fallback: boolean;
  /** какая модель ответила — для журнала и отладки */
  model?: string;
  /** технические пояснения: переключение моделей, ошибки — в консоль и журнал, не человеку */
  notes: string[];
}

export interface ReadingOptions {
  onDelta: (text: string) => void;
  signal: AbortSignal;
  /** писать расклад в logs/readings.jsonl — как на сайте при локальной разработке */
  log?: boolean;
}

const isDev = (): boolean => process.env.NODE_ENV !== "production";
const who = (model: AiReady): string => `${model.title} (${model.label}, ${model.model})`;

/** Показываем базовую трактовку по частям, чтобы она появлялась так же, как ответ модели. */
async function streamDemo(text: string, opts: ReadingOptions): Promise<void> {
  const blocks = text.split(/\n{2,}/);
  for (const block of blocks) {
    if (opts.signal.aborted) return;
    const pieces = block.match(/[\s\S]{1,180}(?=\s|$)/g) ?? [block];
    for (const piece of pieces) {
      if (opts.signal.aborted) return;
      opts.onDelta(`${piece}`);
    }
    opts.onDelta("\n\n");
    await sleep(60);
  }
}

export function demoReading(req: ReadingRequest): string {
  return buildDemoReading(req);
}

/**
 * Проверочная трактовка: BOT_FAKE_AI=1 подставляет правдоподобный ответ, чтобы прогонять
 * сценарии с оплатой без настоящей модели. Только для тестов и bot:sim.
 */
export function fakeReading(req: ReadingRequest): string {
  const spread = SPREADS[req.spreadId];
  const sections = req.cards.map(
    (card, i) =>
      `### ${spread.positions[i].title} — ${CARDS[card.id].name}${card.reversed ? " (перевёрнутая)" : ""}\n\n` +
      "Проверочная трактовка: раздел карты на месте, текст короткий.",
  );
  return [
    ...sections,
    "### Общая картина\n\nПроверочная общая картина расклада.",
    "### Совет\n\nПроверочный совет на ближайшие дни.",
    "### Вопрос для размышления\n\nЧто вы замечаете в этой ситуации?",
  ].join("\n\n");
}

const isFake = (): boolean => process.env.BOT_FAKE_AI === "1";

/** Есть ли чем писать персональную трактовку: подключённая модель или проверочный режим. */
export function aiConfigured(): boolean {
  return isFake() || getAiConfig().mode === "ai";
}

export async function generateReading(req: ReadingRequest, opts: ReadingOptions): Promise<ReadingResult> {
  if (isFake()) {
    const text = fakeReading(req);
    await streamDemo(text, opts);
    return { text, mode: "ai", broken: false, fallback: false, model: "fake", notes: ["Проверочная трактовка (BOT_FAKE_AI)"] };
  }

  const cfg = getAiConfig();
  const notes: string[] = [];

  if (cfg.mode === "demo") {
    if (isDev()) notes.push(`Демо-режим: ${cfg.reason}`);
    const text = demoReading(req);
    await streamDemo(text, opts);
    return { text, mode: "demo", broken: false, fallback: false, notes };
  }

  const { chain } = cfg;
  for (const problem of cfg.problems) {
    notes.push(problem);
    console.warn(`[bot] ${problem}`);
  }

  const system = buildSystemPrompt();
  const user = buildUserPrompt(req);
  const log: ReadingLogEntry | null = opts.log ? newReadingLog(req, system) : null;

  for (const [index, model] of chain.entries()) {
    const next = chain[index + 1];
    let answer = "";
    /** трактовка дописана до конца: всё, что модель пришлёт после, — задвоение */
    let complete = false;
    /** начало ответа придерживаем, пока не убедимся, что формат соблюдён */
    let held: string | null = next ? "" : null;
    let brokenFormat = false;
    const firstHeading = new RegExp(
      `^#{1,4}[ \\t]+(?:\\*\\*)?(?:\\d+[.)][ \\t]*)?${SPREADS[req.spreadId].positions[0].title.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      )}`,
    );

    const attempt = new AbortController();
    const stopAttempt = () => attempt.abort();
    if (opts.signal.aborted) attempt.abort();
    else opts.signal.addEventListener("abort", stopAttempt, { once: true });

    const pass = (text: string) => {
      answer += text;
      if (log) log.answer += text;
      if (complete) return;
      opts.onDelta(text);
      if (looksComplete(answer)) complete = true;
    };

    const result = await attemptModel(
      model,
      system,
      user,
      attempt.signal,
      (text) => {
        if (brokenFormat) return;
        if (held === null) {
          pass(text);
          return;
        }
        held += text;
        const start = held.trimStart();
        if (!start) return;
        if (start.startsWith("#") && !start.includes("\n") && start.length < 160) return;
        if (!firstHeading.test(start)) {
          brokenFormat = true;
          attempt.abort();
          return;
        }
        const out = held;
        held = null;
        pass(out);
      },
      { withUsage: true },
    );

    opts.signal.removeEventListener("abort", stopAttempt);
    if (log) log.attempts.push(logAttempt(model, result));

    if (opts.signal.aborted) {
      return { text: answer, mode: "ai", broken: true, fallback: false, model: model.model, notes };
    }

    if (brokenFormat && next) {
      const why = "начала не с первой позиции расклада — ответ отброшен";
      const message = `${who(model)}: ${why}`;
      notes.push(message);
      console.warn(`[bot] ${message}`);
      continue;
    }
    if (held) pass(held);

    const deliveredAnyway = !result.ok && result.produced && looksComplete(answer);
    if (result.ok || deliveredAnyway) {
      if (log) {
        log.outcome = index > 0 ? "backup" : "ai";
        console.info(`[bot] ${who(model)}: ${describeStats(result.stats)}`);
      }
      if (index > 0) console.warn(`[bot] Ответила ${who(model)}`);
      if (log) void appendReadingLog(log);
      return { text: answer, mode: "ai", broken: false, fallback: false, model: model.model, notes };
    }

    const failure = `${who(model)}: ${result.why}`;
    notes.push(failure);
    console.warn(`[bot] ${failure}`);

    // Часть текста уже у человека — второй трактовки не приклеиваем.
    if (result.produced) {
      if (log) log.outcome = "interrupted";
      if (log) void appendReadingLog(log);
      return { text: answer, mode: "ai", broken: true, fallback: false, model: model.model, notes };
    }

    // Отказ отвечать по существу — не сбой: запасная модель не поможет.
    if (result.refused || !next) {
      if (log) log.outcome = "demo";
      if (log) void appendReadingLog(log);
      const text = demoReading(req);
      await streamDemo(text, opts);
      return { text, mode: "demo", broken: false, fallback: true, notes };
    }

    console.warn(`[bot] Следующая попытка — ${who(next)}`);
  }

  // Сюда не попадаем: последняя модель всегда либо отвечает, либо отдаёт демо-трактовку.
  const text = demoReading(req);
  await streamDemo(text, opts);
  return { text, mode: "demo", broken: false, fallback: true, notes };
}

/** Нужно ли писать расклады в журнал сравнения моделей. */
export const logReadings = (): boolean => process.env.BOT_LOG_READINGS === "1" || isDev();

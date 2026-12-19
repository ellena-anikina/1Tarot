// Оценка стоимости попытки по токенам. Пока известен только тариф Tokenator:
// списание идёт в «токенах пакета» — вход × множитель модели + выход × множитель модели,
// а рублёвая оценка зависит от цены купленного пакета. Это оценка, а не бухгалтерский расход:
// кэш, акции и изменения тарифа в ней не учитываются.

import type { AiReady } from "./config";
import type { Usage } from "./providers";

export interface AttemptCost {
  currency: "RUB";
  /** оценка стоимости попытки в рублях (до 4 знаков) */
  amount: number;
  /** списанные токены пакета Tokenator: input × множитель входа + output × множитель выхода */
  units?: number;
  /** по какому тарифу посчитано — чтобы старые записи не пересчитывались после смены цен */
  rate: string;
  /** всегда оценка: без учёта кэша, пиковых цен и возможных изменений тарифа */
  estimated: true;
}

interface ModelRate {
  input: number;
  output: number;
}

/** Множители Tokenator по ID модели из запроса (сверено со страницами моделей 19.12.2026). */
const TOKENATOR_MODELS: Record<string, ModelRate> = {
  "deepseek-v4.1-flash-1214": { input: 0.4, output: 0.8 },
  "deepseek-v4.1-flash": { input: 0.7, output: 1.4 },
};

/** Пакет владелицы: 100 млн токенов за 2350 ₽ → 23,5 ₽ за 1 млн токенов пакета (куплен 10.11.2026). */
const TOKENATOR_DEFAULT_RUB_PER_MILLION_UNITS = 23.5;

function tokenatorRubPerMillionUnits(): number {
  const raw = (process.env.TOKENATOR_RUB_PER_MILLION_UNITS ?? "").trim().replace(",", ".");
  if (!raw) return TOKENATOR_DEFAULT_RUB_PER_MILLION_UNITS;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : TOKENATOR_DEFAULT_RUB_PER_MILLION_UNITS;
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

function isTokenatorHost(host: string | undefined): boolean {
  return !!host && (host === "tokenator.top" || host.endsWith(".tokenator.top"));
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Оценка стоимости попытки по данным провайдера; undefined — тариф для модели/провайдера неизвестен. */
export function estimateAttemptCost(
  cfg: Pick<AiReady, "baseURL" | "model">,
  stats: { usage: Usage | null; servedModel?: string },
): AttemptCost | undefined {
  const usage = stats.usage;
  if (!usage) return undefined;
  if (!isTokenatorHost(hostOf(cfg.baseURL))) return undefined;
  const rate = TOKENATOR_MODELS[cfg.model] ?? (stats.servedModel ? TOKENATOR_MODELS[stats.servedModel] : undefined);
  if (!rate) return undefined;
  const units = usage.input * rate.input + usage.output * rate.output;
  const rubPerMillion = tokenatorRubPerMillionUnits();
  const amount = (units / 1_000_000) * rubPerMillion;
  return {
    currency: "RUB",
    amount: round(amount, 4),
    units: round(units, 1),
    rate: `tokenator:${rate.input}/${rate.output}@${rubPerMillion}RUB/M`,
    estimated: true,
  };
}

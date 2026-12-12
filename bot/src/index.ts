// Запуск бота: читает настройки, открывает хранилище и включает получение сообщений.
//   npm run bot          — собрать и запустить
//   start-bot.bat        — то же двойным щелчком на Windows
//
// Остановка — Ctrl+C: состояние дописывается на диск, чтобы ничего не потерять.

import { existsSync } from "node:fs";
import { getAiConfig } from "@/lib/ai/config";
import { SPREAD_LIST } from "@/data/spreads";
import { createBot } from "./app";
import { cardsLabel, price } from "./texts";
import { Journal } from "./journal";
import { Store } from "./state";
import { CARDS_DIR } from "./paths";
import { botToken, loadEnv } from "./env";

const COMMANDS = [
  { command: "new", description: "Новый расклад" },
  { command: "card", description: "Карта дня" },
  { command: "journal", description: "Мои расклады" },
  { command: "terms", description: "Условия и цены" },
  { command: "paysupport", description: "Помощь с оплатой" },
  { command: "help", description: "Как это работает" },
];

/** Карточка «Что умеет этот бот?» до нажатия «Запустить» (до 512 знаков). */
const BOT_DESCRIPTION = [
  "Расклады Таро для размышлений — с советом и вопросом в конце.",
  "Карта дня — бесплатно каждый день. Разбор ситуации (3 карты) и Кельтский крест (10 карт) — когда нужно увидеть картину целиком.",
  "Таро здесь — инструмент саморефлексии, а не предсказание судьбы: карты помогают услышать себя, а решения остаются за вами.",
].join("\n\n");

/** Короткая строка профиля бота и превью при пересылке ссылки (до 120 знаков). */
const BOT_SHORT_DESCRIPTION =
  "Расклады Таро для размышлений: бесплатная карта дня, разбор ситуации и дневник. nezhnoetaro.ru";

async function main(): Promise<void> {
  const loaded = loadEnv();
  const token = botToken();

  if (!token) {
    console.error(
      [
        "",
        "Не задан токен бота — без него Telegram не пустит бота в чат.",
        "",
        "1. Откройте @BotFather в Telegram и отправьте /newbot.",
        "2. Придумайте имя (например, «Нежное Таро») и юзернейм (например, nezhnoetaro_bot).",
        "3. Скопируйте токен вида 123456789:AA… и вставьте его в файл bot/.env:",
        "",
        "   TELEGRAM_BOT_TOKEN=123456789:AA…",
        "",
        "Подробно — в bot/README.md, раздел «Как создать бота».",
        "",
      ].join("\n"),
    );
    process.exitCode = 1;
    return;
  }

  if (!existsSync(CARDS_DIR)) {
    console.warn("[bot] Нет картинок карт в bot/assets/cards — выполните: npm run bot:cards");
  }

  const store = await Store.open();
  const journal = new Journal();
  const bot = createBot(token, { store, journal });

  const ai = getAiConfig();
  const prices = SPREAD_LIST.map((spread) => `${spread.title} — ${price(spread.id)}`).join(", ");

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n[bot] ${signal}: останавливаюсь…`);
    try {
      await bot.stop();
      await store.flush();
    } finally {
      console.log("[bot] Остановлен, состояние сохранено.");
      process.exit(0);
    }
  };
  process.once("SIGINT", () => void stop("Ctrl+C"));
  process.once("SIGTERM", () => void stop("SIGTERM"));

  await bot.api.setMyCommands(COMMANDS).catch((err) => {
    console.warn("[bot] Не удалось обновить список команд:", (err as Error).message);
  });
  await bot.api.setMyDescription(BOT_DESCRIPTION).catch((err) => {
    console.warn("[bot] Не удалось обновить описание бота:", (err as Error).message);
  });
  await bot.api.setMyShortDescription(BOT_SHORT_DESCRIPTION).catch((err) => {
    console.warn("[bot] Не удалось обновить профиль бота:", (err as Error).message);
  });
  await bot.api.setChatMenuButton({ menu_button: { type: "commands" } }).catch((err) => {
    console.warn("[bot] Не удалось настроить кнопку меню:", (err as Error).message);
  });

  await bot.start({
    onStart: (me) => {
      console.log("");
      console.log(`[bot] «${me.first_name}» @${me.username} запущен.`);
      console.log(`[bot] Настройки прочитаны из: ${loaded.join(", ") || "переменных окружения"}`);
      console.log(
        ai.mode === "ai"
          ? `[bot] Модель: ${ai.chain[0].label}, ${ai.chain[0].model}${ai.chain.length > 1 ? ` (запасных: ${ai.chain.length - 1})` : ""}`
          : `[bot] Демо-режим: ${ai.reason}. Трактовки будут по значениям карт.`,
      );
      console.log(`[bot] Цены: ${prices}.`);
      console.log(`[bot] Людей в хранилище: ${store.stats().users}. Остановка — Ctrl+C.`);
      console.log("");
    },
  });
}

/**
 * Понятная причина, почему бот не запустился: владелице не нужен стек вызовов от Telegram.
 * Самая частая беда — токен скопирован не полностью или бота удалили в @BotFather.
 */
function explainStartupError(err: unknown): string {
  const text = err instanceof Error ? `${err.message} ${String((err as { description?: string }).description ?? "")}` : String(err);
  if (/401|Unauthorized/i.test(text)) {
    return [
      "Telegram не принял токен бота.",
      "Проверьте строку TELEGRAM_BOT_TOKEN в файле bot/.env: она должна начинаться с цифр",
      "и содержать двоеточие, например 7123456789:AAH… — без пробелов до и после.",
      "Если бот удалён в @BotFather, создайте нового (/newbot) и вставьте новый токен.",
    ].join("\n");
  }
  if (/409|Conflict/i.test(text)) {
    return [
      "Этот бот уже запущен где-то ещё (Telegram отдаёт сообщения только одному процессу).",
      "Закройте второе окно с ботом или остановите его на сервере — и запустите снова.",
    ].join("\n");
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|fetch failed/i.test(text)) {
    return "Нет связи с Telegram. Проверьте интернет — и запустите снова.";
  }
  return err instanceof Error ? err.message : String(err);
}

void main().catch((err) => {
  console.error(`\n[bot] Не удалось запустить бота.\n${explainStartupError(err)}\n`);
  process.exit(1);
});

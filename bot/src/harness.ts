// Прогон бота без Telegram: вместо настоящего API — перехватчик, вместо токена — заглушка.
// Так проверяются все сценарии (меню, карты, оплата, возврат) на обычном компьютере,
// без бота в @BotFather и без трат на модель — в демо-режиме трактовки собираются из карт.
//
// Используется тестами (bot/tests) и командой npm run bot:sim.

import { Bot } from "grammy";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createBot } from "./app";
import { loadEnv } from "./env";
import { Journal } from "./journal";
import { Store } from "./state";
import type { BotInfo } from "./types";

const BOT_ID = 777000;
const BOT_USER = {
  id: BOT_ID,
  is_bot: true,
  first_name: "Нежное Таро",
  username: "nezhnoe_taro_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as unknown as BotInfo;

export interface Call {
  method: string;
  payload: Record<string, unknown>;
}

export interface Harness {
  bot: Bot;
  store: Store;
  journal: Journal;
  calls: Call[];
  updates: unknown[];
  /** Все тексты, которые бот отправил или показал правкой (последняя версия сообщения). */
  texts(): string[];
  lastText(): string;
  /** Человекочитаемая стенограмма: что бот сделал в ответ. */
  transcript(): string;
  /** id человека, от имени которого приходят обновления. */
  userId: number;
  send(update: unknown): Promise<void>;
  close(): Promise<void>;
}

let nextMessageId = 100;
let nextUpdateId = 1;
const nowSeconds = () => Math.floor(Date.now() / 1000);

const fromUser = (id: number) => ({ id, is_bot: false, first_name: "Тест", username: "test_user", language_code: "ru" });
const botFrom = { id: BOT_ID, is_bot: true, first_name: "Нежное Таро", username: "nezhnoe_taro_test_bot" };

function message(id: number, text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    message_id: nextMessageId++,
    date: nowSeconds(),
    chat: { id, type: "private", first_name: "Тест" },
    from: fromUser(id),
    ...(text ? { text } : {}),
    ...extra,
  };
}

const photoSize = () => ({
  file_id: `photo_${Math.random().toString(36).slice(2, 10)}`,
  file_unique_id: `u_${Math.random().toString(36).slice(2, 10)}`,
  width: 360,
  height: 600,
});

/** Что вернуть вместо ответа Telegram: формы повторяют настоящий API. */
function fakeResult(method: string, payload: Record<string, unknown>): unknown {
  const chatId = Number(payload.chat_id ?? 0);
  const base = {
    message_id: Number(payload.message_id ?? nextMessageId++),
    date: nowSeconds(),
    chat: { id: chatId, type: "private", first_name: "Тест" },
    from: botFrom,
  };

  switch (method) {
    case "getMe":
      return BOT_USER;
    case "sendMessage":
      return { ...base, message_id: nextMessageId++, text: payload.text };
    case "editMessageText":
      return { ...base, text: payload.text };
    case "sendPhoto":
      return { ...base, message_id: nextMessageId++, photo: [photoSize()], caption: payload.caption };
    case "sendMediaGroup":
      return (payload.media as { caption?: string }[]).map((item) => ({
        ...base,
        message_id: nextMessageId++,
        photo: [photoSize()],
        caption: item.caption,
      }));
    case "editMessageCaption":
      return { ...base, photo: [photoSize()], caption: payload.caption };
    case "sendInvoice":
      return {
        ...base,
        message_id: nextMessageId++,
        invoice: { title: payload.title, description: payload.description, currency: payload.currency },
      };
    default:
      return true;
  }
}

export interface HarnessOptions {
  /**
   * fake — проверочная трактовка без модели (быстро, кнопки и оплата как с настоящим ИИ);
   * demo — честный демо-режим: ключей нет, трактовки по значениям карт, платные расклады бесплатны;
   * live — настоящая модель по настройкам из bot/.env и .env.local (медленно, расходует токены).
   */
  ai?: "fake" | "demo" | "live";
  userId?: number;
  /** Подмена времени: нужно, чтобы проверить смену суток и бесплатный лимит. */
  now?: () => Date;
}

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const userId = options.userId ?? 4242;
  const dir = await mkdtemp(path.join(tmpdir(), "nezhnoe-bot-"));
  const store = await Store.open(path.join(dir, "state.json"));
  const journal = new Journal(path.join(dir, "journal"));

  const saved: Record<string, string | undefined> = {};
  if (options.ai === "live") {
    loadEnv();
  } else {
    for (const key of Object.keys(process.env)) {
      if (/^AI_/.test(key) || key === "BOT_FAKE_AI") {
        saved[key] = process.env[key];
        delete process.env[key];
      }
    }
    if (options.ai !== "demo") process.env.BOT_FAKE_AI = "1";
  }

  const bot = createBot("123456:test-token", {
    store,
    journal,
    botInfo: BOT_USER,
    ...(options.now ? { now: options.now } : {}),
  });
  const calls: Call[] = [];
  const updates: unknown[] = [];
  /** Последний текст каждого сообщения: правки перезаписывают предыдущую версию. */
  const messages = new Map<number, string>();
  const order: number[] = [];

  const record = (id: unknown, text: unknown) => {
    const messageId = Number(id);
    if (!Number.isInteger(messageId) || typeof text !== "string" || !text) return;
    if (!messages.has(messageId)) order.push(messageId);
    messages.set(messageId, text);
  };

  bot.api.config.use(((prev: unknown, method: string, payload: unknown) => {
    const call: Call = { method, payload: payload as Record<string, unknown> };
    calls.push(call);
    const result = fakeResult(method, call.payload);
    const p = call.payload;
    if (method === "sendMessage") record((result as { message_id: number }).message_id, p.text);
    if (method === "sendPhoto") record((result as { message_id: number }).message_id, p.caption);
    if (method === "editMessageText") record(p.message_id, p.text);
    if (method === "editMessageCaption") record(p.message_id, p.caption);
    return Promise.resolve({ ok: true, result });
  }) as never);

  const harness: Harness = {
    bot,
    store,
    journal,
    calls,
    updates,
    userId,
    async send(update: unknown) {
      updates.push(update);
      await bot.handleUpdate(update as never);
      await store.flush();
    },
    texts() {
      return order.map((id) => messages.get(id) ?? "").filter(Boolean);
    },
    lastText() {
      return harness.texts().slice(-1)[0] ?? "";
    },
    transcript() {
      return calls
        .filter((call) => !["sendChatAction", "getMe", "setMyCommands", "answerCallbackQuery"].includes(call.method))
        .map((call) => {
          const payload = call.payload;
          const text = typeof payload.text === "string" ? payload.text : "";
          const caption = typeof payload.caption === "string" ? payload.caption : "";
          switch (call.method) {
            case "sendMessage":
              return `\n[бот] ${text}`;
            case "editMessageText":
              return `\n[бот → правка] ${text}`;
            case "sendPhoto":
              return `\n[бот] [фото] ${caption}`;
            case "sendMediaGroup":
              return `\n[бот] [альбом: ${(payload.media as unknown[]).length}] ${(payload.media as { caption?: string }[])
                .map((m) => m.caption)
                .join(" | ")}`;
            case "editMessageCaption":
              return `\n[бот → подпись] ${caption}`;
            case "sendInvoice":
              return `\n[бот] [счёт] ${payload.title} — ${JSON.stringify(payload.prices)} ${payload.currency}`;
            case "answerPreCheckoutQuery":
              return `\n[бот] [проверка оплаты] ${payload.ok ? "разрешено" : `отказ: ${payload.error_message}`}`;
            case "refundStarPayment":
              return `\n[бот] [возврат] ${payload.telegram_payment_charge_id}`;
            default:
              return `\n[бот] ${call.method}`;
          }
        })
        .join("");
    },
    async close() {
      await store.flush();
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await rm(dir, { recursive: true, force: true });
    },
  };

  return harness;
}

/** Сборщики обновлений: как будто человек нажимает кнопки и пишет в чат. */
export const U = {
  command(userId: number, command: string, payload?: string) {
    const text = payload ? `/${command} ${payload}` : `/${command}`;
    return {
      update_id: nextUpdateId++,
      message: message(userId, text, {
        entities: [{ type: "bot_command", offset: 0, length: command.length + 1 }],
      }),
    };
  },

  text(userId: number, text: string) {
    return { update_id: nextUpdateId++, message: message(userId, text) };
  },

  callback(userId: number, data: string) {
    return {
      update_id: nextUpdateId++,
      callback_query: {
        id: `cb_${nextUpdateId++}`,
        from: fromUser(userId),
        chat_instance: "test",
        data,
        message: message(userId, "кнопка"),
      },
    };
  },

  preCheckout(userId: number, payload: string, amount: number) {
    return {
      update_id: nextUpdateId++,
      pre_checkout_query: {
        id: `pc_${nextUpdateId++}`,
        from: fromUser(userId),
        currency: "XTR",
        total_amount: amount,
        invoice_payload: payload,
      },
    };
  },

  paid(userId: number, payload: string, amount: number, chargeId = "charge_test_1") {
    return {
      update_id: nextUpdateId++,
      message: message(userId, "", {
        successful_payment: {
          currency: "XTR",
          total_amount: amount,
          invoice_payload: payload,
          telegram_payment_charge_id: chargeId,
          provider_payment_charge_id: "",
        },
      }),
    };
  },
};

// Для тестов: те же функции, что использует бот, — чтобы проверять разметку, цены и расклад напрямую.
export { splitMarkdown, toPlainText, toTelegramHtml } from "./html";
export { Store, moscowDay } from "./state";
export { cardCaption, drawCards } from "./deck";
export { FREE_READINGS_PER_DAY, STARS } from "./config";
export { CURRENCY, checkPreCheckout, invoiceDescription, invoiceTitle } from "./payments";
export { T } from "./texts";

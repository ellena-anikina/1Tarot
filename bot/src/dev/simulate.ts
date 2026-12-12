// Прогон полного сценария без Telegram: npm run bot:sim
// Показывает, что бот отвечает на каждом шаге — от /start до трактовки и возврата звёзд.
// По умолчанию трактовки собираются из значений карт (демо-режим); BOT_SIM_AI=live — настоящая модель.

import { createHarness, U } from "../harness";
import { STARS } from "../config";

async function main(): Promise<void> {
  const harness = await createHarness({ ai: process.env.BOT_SIM_AI === "live" ? "live" : "fake" });
  const { userId } = harness;

  const step = async (title: string, update: Parameters<typeof harness.send>[0]) => {
    const before = harness.calls.length;
    await harness.send(update);
    const body = harness.calls
      .slice(before)
      .map((call) => call.method)
      .join(", ");
    console.log(`\n════ ${title} ════\n(вызовы: ${body})`);
    console.log(harness.calls.slice(before).map((call) => describe(call)).join("\n"));
  };

  try {
    await step("Человек открыл бота", U.command(userId, "start"));
    await step("Нажал «Сделать расклад»", U.callback(userId, "new"));
    await step("Выбрал «Разбор ситуации»", U.callback(userId, "sp:three"));
    await step("Написал вопрос", U.text(userId, "Что мне важно понять о своей работе сейчас?"));
    await step("Перемешал колоду", U.callback(userId, "draw"));

    const invoice = harness.calls.find((call) => call.method === "sendInvoice");
    if (!invoice) throw new Error("Счёт не выставлен — проверьте шаг «Перемешал колоду»");
    const payload = invoice.payload.payload as string;
    const amount = (invoice.payload.prices as { amount: number }[])[0].amount;
    console.log(`\n(цена: ${amount} ⭐, заказ ${payload})`);

    await step("Нажал «Оплатить» (проверка Telegram)", U.preCheckout(userId, payload, amount));
    await step("Оплата прошла", U.paid(userId, payload, amount, "charge_sim_1"));
    await step("Открыл дневник", U.callback(userId, "journal"));

    const texts = harness.texts();
    const last = texts[texts.length - 1] ?? "";
    console.log(`\n════ Итого ════`);
    console.log(`Сообщений в чате: ${texts.length}`);
    console.log(`Цена «Разбора ситуации»: ${STARS.three} ⭐, последний текст: ${last.slice(0, 120)}…`);
  } finally {
    await harness.close();
  }
}

function describe(call: { method: string; payload: Record<string, unknown> }): string {
  const p = call.payload;
  const text = typeof p.text === "string" ? p.text : "";
  switch (call.method) {
    case "sendMessage":
      return `[отправлено]\n${text}`;
    case "editMessageText":
      return `[правка ${p.message_id}]\n${text}`;
    case "sendPhoto":
      return `[фото] ${p.caption ?? ""}`;
    case "sendMediaGroup":
      return `[альбом из ${(p.media as unknown[]).length}] ${(p.media as { caption?: string }[]).map((m) => m.caption).join("; ")}`;
    case "sendInvoice":
      return `[счёт] ${p.title} — ${(p.prices as { amount: number }[]).map((x) => `${x.amount} ⭐`).join(", ")}`;
    case "answerPreCheckoutQuery":
      return `[проверка оплаты] ${p.ok ? "разрешено" : `отказ: ${p.error_message}`}`;
    default:
      return `[${call.method}]`;
  }
}

void main().catch((err) => {
  console.error("Прогон не прошёл:", err);
  process.exit(1);
});

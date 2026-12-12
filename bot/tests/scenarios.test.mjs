// Сценарии бота целиком, без Telegram: человек идёт по шагам, бот отвечает — проверяем,
// что карты тянутся, бесплатная подсказка не повторяется, счёт выставляется за нужную сумму,
// оплата открывает трактовку, звёзды возвращаются, дневник работает.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createHarness, U, STARS, FREE_READINGS_PER_DAY, invoiceTitle, invoiceDescription, drawCards } = require(
  "../dist/harness.cjs",
);

const invoiceOf = (h) => {
  const call = [...h.calls].reverse().find((c) => c.method === "sendInvoice");
  if (!call) throw new Error("бот не выставил счёт");
  return { payload: call.payload.payload, amount: call.payload.prices[0].amount, call };
};

/** Короткая переписка: открыть бота, выбрать расклад, задать вопрос, вытянуть карты. */
async function ask(h, spreadId, question = "Что мне важно понять о своей работе сейчас?") {
  await h.send(U.command(h.userId, "start"));
  await h.send(U.callback(h.userId, "new"));
  await h.send(U.callback(h.userId, `sp:${spreadId}`));
  if (question) await h.send(U.text(h.userId, question));
  await h.send(U.callback(h.userId, "draw"));
}

test("бот здоровается с обложкой и предлагает бесплатную карту дня первой кнопкой", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "start"));
    const text = h.texts().join("\n");
    assert.match(text, /Нежное Таро/);
    assert.match(text, /инструмент|не предсказывают|саморефлексии/);
    assert.doesNotMatch(text, /\bИИ\b/, "про ИИ не пишем на первом экране");
    const welcome = h.calls.find((c) => c.method === "sendPhoto");
    assert.ok(welcome, "приветствие должно приходить с обложкой");
    const rows = welcome.payload.reply_markup.inline_keyboard;
    assert.match(rows[0][0].text, /Карта дня · бесплатно/);
    const buttons = JSON.stringify(welcome.payload.reply_markup);
    assert.match(buttons, /Сделать расклад/);
    assert.match(buttons, /Мои расклады/);
    assert.doesNotMatch(buttons, /"site"/);
  } finally {
    await h.close();
  }
});

test("после бесплатной карты дня предлагается разбор глубже на 3 карты без кнопки сайта", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));

    const after = h.calls.filter((c) => c.method === "sendMessage").pop();
    const buttons = JSON.stringify(after.payload.reply_markup);
    assert.match(buttons, /Разобрать глубже · 3 карты/);
    assert.match(buttons, /"up:three"/);
    assert.doesNotMatch(buttons, /"site"/);

    await h.send(U.callback(h.userId, "up:three"));
    await h.send(U.text(h.userId, "Что мне важно понять о наших отношениях?"));
    await h.send(U.callback(h.userId, "draw"));

    const invoice = invoiceOf(h);
    assert.equal(invoice.amount, STARS.three);
  } finally {
    await h.close();
  }
});

test("после разбора на 3 карты предлагается уточняющая карта без кнопки сайта", async () => {
  const h = await createHarness();
  try {
    // Сначала используем бесплатную карту дня, чтобы уточняющая карта стоила STARS.one.
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));

    await ask(h, "three");
    const threeInvoice = invoiceOf(h);
    await h.send(U.paid(h.userId, threeInvoice.payload, threeInvoice.amount, "charge_upsell"));

    const after = h.calls.filter((c) => c.method === "sendMessage").pop();
    const buttons = JSON.stringify(after.payload.reply_markup);
    assert.match(buttons, /Уточнить ответ · 1 карта/);
    assert.match(buttons, /"up:one"/);
    assert.doesNotMatch(buttons, /"site"/);

    await h.send(U.callback(h.userId, "up:one"));
    await h.send(U.text(h.userId, "Какой первый шаг сделать на этой неделе?"));
    await h.send(U.callback(h.userId, "draw"));

    const clarifyInvoice = invoiceOf(h);
    assert.equal(clarifyInvoice.amount, STARS.one);
  } finally {
    await h.close();
  }
});

test("бесплатная карта дня приходит без счёта и попадает в дневник", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));

    assert.equal(h.calls.filter((c) => c.method === "sendInvoice").length, 0, "счёт за бесплатную подсказку");
    assert.equal(h.calls.filter((c) => c.method === "sendMediaGroup").length + h.calls.filter((c) => c.method === "sendPhoto").length > 0, true);

    const text = h.texts().join("\n");
    assert.match(text, /Вопрос для размышления/);
    assert.match(text, /Трактовка готова/);

    const entries = await h.journal.list(h.userId);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].cards.length, 1);

    const user = h.store.user(h.userId);
    assert.equal(user.freeUsed, 1);
    assert.equal(h.store.freeLeft(user), FREE_READINGS_PER_DAY - 1);
  } finally {
    await h.close();
  }
});

test("вторая подсказка в тот же день уже за звёзды", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));

    const invoice = invoiceOf(h);
    assert.equal(invoice.amount, STARS.one);
    assert.match(h.texts().join("\n"), /Оплатить|Трактовка расклада/);
  } finally {
    await h.close();
  }
});

test("платный разбор: счёт, проверка оплаты, трактовка, дневник", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");

    const invoice = invoiceOf(h);
    assert.equal(invoice.amount, STARS.three);
    assert.equal(invoice.payload.length <= 128, true, "payload для Telegram — до 128 байт");
    assert.match(String(invoice.call.payload.photo_url), /^https:\/\/.+\/og\.png$/);
    assert.equal(invoice.call.payload.photo_width, 1200);
    assert.equal(invoice.call.payload.photo_height, 630);

    await h.send(U.preCheckout(h.userId, invoice.payload, invoice.amount));
    const check = h.calls.filter((c) => c.method === "answerPreCheckoutQuery").pop();
    assert.equal(check.payload.ok, true);

    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_three"));
    const text = h.texts().join("\n");
    assert.match(text, /Вопрос для размышления/);
    assert.match(text, /Трактовка готова/);
    assert.match(text, /<b>Совет<\/b>/);

    const order = h.store.order(invoice.payload);
    assert.equal(order.status, "paid");
    assert.equal(order.chargeId, "charge_three");

    const entries = await h.journal.list(h.userId);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].cards.length, 3);
    assert.equal(order.journalId, entries[0].id);
  } finally {
    await h.close();
  }
});

test("повторное уведомление об оплате не списывает расклад второй раз", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");
    const invoice = invoiceOf(h);
    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_dup"));
    const before = (await h.journal.list(h.userId)).length;
    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_dup"));
    const after = (await h.journal.list(h.userId)).length;
    assert.equal(after, before);
  } finally {
    await h.close();
  }
});

test("проверка оплаты отклоняет неверную сумму", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");
    const invoice = invoiceOf(h);
    await h.send(U.preCheckout(h.userId, invoice.payload, invoice.amount + 1));
    const check = h.calls.filter((c) => c.method === "answerPreCheckoutQuery").pop();
    assert.equal(check.payload.ok, false);
    assert.match(String(check.payload.error_message), /Сумма/);
  } finally {
    await h.close();
  }
});

test("звёзды возвращаются по кнопке, заказ помечается возвращённым", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");
    const invoice = invoiceOf(h);
    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_refund"));
    await h.send(U.callback(h.userId, `refund:${invoice.payload}`));

    const refund = h.calls.find((c) => c.method === "refundStarPayment");
    assert.ok(refund, "бот не вызвал возврат");
    assert.equal(refund.payload.telegram_payment_charge_id, "charge_refund");
    assert.equal(h.store.order(invoice.payload).status, "refunded");
    assert.match(h.texts().join("\n"), /вернулись/i);
  } finally {
    await h.close();
  }
});

test("чужой заказ не открыть и не вернуть", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");
    const invoice = invoiceOf(h);
    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_other"));
    await h.send(U.callback(999999, `refund:${invoice.payload}`));
    assert.equal(h.calls.filter((c) => c.method === "refundStarPayment").length, 0);
    assert.match(h.texts().join("\n"), /Не нашёл|не для вас|устарел/i);
  } finally {
    await h.close();
  }
});

test("дневник: список, открытие расклада и удаление", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));
    await h.send(U.callback(h.userId, "journal"));

    const list = h.calls.filter((c) => c.method === "sendMessage").pop();
    const buttons = JSON.stringify(list.payload.reply_markup);
    assert.match(buttons, /"j:/);

    const entry = (await h.journal.list(h.userId))[0];
    await h.send(U.callback(h.userId, `j:${entry.id}`));
    assert.match(h.texts().join("\n"), /Карта дня|Подсказка/);

    await h.send(U.callback(h.userId, `jd:${entry.id}`));
    assert.equal((await h.journal.list(h.userId)).length, 0);
  } finally {
    await h.close();
  }
});

test("«удалить мои данные» очищает дневник и вопрос в заказе", async () => {
  const h = await createHarness();
  try {
    await ask(h, "three");
    const invoice = invoiceOf(h);
    await h.send(U.paid(h.userId, invoice.payload, invoice.amount, "charge_forget"));
    assert.equal((await h.journal.list(h.userId)).length, 1);

    await h.send(U.command(h.userId, "forget"));
    await h.send(U.callback(h.userId, "forget:yes"));

    assert.equal((await h.journal.list(h.userId)).length, 0);
    assert.equal(h.store.order(invoice.payload).question, "");
    assert.equal(h.store.order(invoice.payload).status, "paid", "запись об оплате остаётся для учёта");
  } finally {
    await h.close();
  }
});

test("условия и поддержка содержат всё, что требует Telegram", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "terms"));
    await h.send(U.command(h.userId, "paysupport"));
    const text = h.texts().join("\n");
    assert.match(text, /оферт/i);
    assert.match(text, /ИНН \d{12}/);
    assert.match(text, /t\.me\/botsupport/);
    assert.match(text, /вернём звёзды|вернём/i);
    assert.match(text, /не заменяют/i);
  } finally {
    await h.close();
  }
});

test("бесплатное место возвращается, если трактовка не получилась", async () => {
  const h = await createHarness();
  try {
    const user = h.store.user(h.userId);
    assert.equal(h.store.takeFree(user), true);
    assert.equal(h.store.freeLeft(user), FREE_READINGS_PER_DAY - 1);
    h.store.returnFree(user);
    assert.equal(h.store.freeLeft(user), FREE_READINGS_PER_DAY);
  } finally {
    await h.close();
  }
});

test("следующий день — снова бесплатная подсказка", async () => {
  let day = new Date("2026-12-08T10:00:00+03:00");
  const h = await createHarness({ now: () => day });
  try {
    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));
    assert.equal(h.store.user(h.userId).freeUsed, 1);

    day = new Date("2026-12-09T00:30:00+03:00");
    assert.equal(h.store.freeLeft(h.store.user(h.userId), day), FREE_READINGS_PER_DAY);

    await h.send(U.command(h.userId, "card"));
    await h.send(U.callback(h.userId, "draw"));
    assert.equal(h.calls.filter((c) => c.method === "sendInvoice").length, 0, "на следующий день подсказка снова бесплатна");
  } finally {
    await h.close();
  }
});

test("опрос без вопроса: расклад идёт без вопроса, карты те же", async () => {
  const h = await createHarness();
  try {
    await h.send(U.command(h.userId, "start"));
    await h.send(U.callback(h.userId, "new"));
    await h.send(U.callback(h.userId, "sp:one"));
    await h.send(U.callback(h.userId, "tpn"));
    await h.send(U.callback(h.userId, "draw"));

    const entries = await h.journal.list(h.userId);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].question, "");
    assert.equal(entries[0].cards.length, 1);
  } finally {
    await h.close();
  }
});

test("карты в раскладе не повторяются, колода полная", () => {
  for (const size of [1, 3, 10]) {
    const spreadId = size === 1 ? "one" : size === 3 ? "three" : "celtic";
    const cards = drawCards(spreadId);
    assert.equal(cards.length, size);
    assert.equal(new Set(cards.map((c) => c.id)).size, size, "карты повторились");
    for (const card of cards) {
      assert.equal(Number.isInteger(card.id) && card.id >= 0 && card.id <= 77, true);
      assert.equal(typeof card.reversed, "boolean");
    }
  }
});

test("перевёрнутых карт примерно треть, как на сайте", () => {
  let reversed = 0;
  const total = 3000;
  for (let i = 0; i < total; i += 1) reversed += drawCards("three").filter((c) => c.reversed).length;
  const share = reversed / (total * 3);
  assert.ok(share > 0.25 && share < 0.35, `доля перевёрнутых ${share.toFixed(3)}`);
});

test("без подключённого ИИ платный расклад не продаётся, а трактовка приходит бесплатно", async () => {
  const h = await createHarness({ ai: "demo" });
  try {
    await ask(h, "three");
    assert.equal(h.calls.filter((c) => c.method === "sendInvoice").length, 0, "нельзя брать звёзды за базовую трактовку");
    const text = h.texts().join("\n");
    assert.match(text, /ИИ не подключён/);
    assert.match(text, /Вопрос для размышления/);
    assert.equal((await h.journal.list(h.userId)).length, 1);
  } finally {
    await h.close();
  }
});

test("счёт помещается в ограничения Telegram, цены заданы", () => {
  for (const spreadId of ["one", "three", "celtic"]) {
    assert.ok(STARS[spreadId] > 0);
    assert.equal(Number.isInteger(STARS[spreadId]), true);
    assert.ok(invoiceTitle(spreadId).length <= 32, `слишком длинный заголовок: ${invoiceTitle(spreadId)}`);
    assert.ok(invoiceDescription(spreadId).length <= 255);
  }
  assert.ok(STARS.one < STARS.three && STARS.three < STARS.celtic);
});

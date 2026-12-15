// Автотесты чистой части Robokassa: подписи, токены заказа и подтверждения, разбор уведомлений.
//
// Проверяются именно те формулы, которые Robokassa требует в документации, — с зафиксированными
// эталонными хешами. Если формула поменяется, тест упадёт до того, как на боевом сайте
// перестанут приниматься платежи.
//
// Запуск: npm test (node --test). Сеть и переменные окружения хостинга не нужны.

import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

// Секрет подписи токенов задаём до первого вызова: модуль читает окружение при каждом обращении.
process.env.PAYMENTS_SECRET = "test-secret-for-tokens";

import {
  buildPaymentUrl,
  buildReceipt,
  md5,
  money,
  newInvId,
  opStateSignature,
  packOrderToken,
  packReceiptToken,
  parseOpState,
  parseOrderToken,
  parseReceiptToken,
  paymentMethodOf,
  paymentSignature,
  readNotification,
  refundJwt,
  refundPayload,
  resultSignature,
  sameAmount,
  sameSignature,
  successSignature,
  type RobokassaOrder,
  type RobokassaReceipt,
} from "../../src/lib/payments/robokassa.ts";
import {
  createTestAccessToken,
  testAccessCodeMatches,
  testAccessRedirectUrl,
  validTestAccessToken,
} from "../../src/lib/payments/test-access.ts";

const order: RobokassaOrder = {
  v: 1,
  kind: "rk-order",
  id: "K7Q3-M9XP",
  inv: "179512345678901234",
  spread: "three",
  amount: 199,
  reading: "reading-fingerprint",
  payBefore: 1_800_000_000_000,
  acceptUntil: 1_800_600_000_000,
  test: 1,
};

const receipt: RobokassaReceipt = {
  v: 1,
  kind: "rk-receipt",
  id: "K7Q3-M9XP",
  inv: "179512345678901234",
  spread: "three",
  amount: 199,
  reading: "reading-fingerprint",
  paidAt: 1_800_000_100_000,
  exp: 1_802_600_000_000,
  method: "card",
  live: 1,
};

test("тестовый доступ: код активирует подписанный cookie на 7 дней", () => {
  process.env.TEST_ACCESS_CODE = "owner-test-code";
  const now = 1_800_000_000_000;
  const token = createTestAccessToken(now);

  assert.equal(testAccessCodeMatches("owner-test-code"), true);
  assert.equal(testAccessCodeMatches("wrong-code"), false);
  assert.equal(validTestAccessToken(token, now), true);
  assert.equal(validTestAccessToken(token, now + 7 * 24 * 60 * 60 * 1000), false);
  assert.equal(validTestAccessToken(`${token}x`, now), false);

  process.env.TEST_ACCESS_CODE = "changed-code";
  assert.equal(validTestAccessToken(token, now), false);
});

test("тестовый доступ: прод-ссылка ведёт на публичный домен, а разработка — на локальный", () => {
  assert.equal(testAccessRedirectUrl("http://localhost:3000/test-access?code=secret", false), "http://localhost:3000/");
  assert.equal(testAccessRedirectUrl("http://localhost:3000/test-access?code=secret", true), "https://nezhnoetaro.ru/");
});

test("money: сумма для Robokassa всегда с точкой и двумя знаками", () => {
  assert.equal(money(199), "199.00");
  assert.equal(money(99), "99.00");
  assert.equal(money(499.5), "499.50");
});

test("подпись создания без чека: MD5(login:OutSum:InvId:Пароль#1:Shp_order=…)", () => {
  const signature = paymentSignature({
    login: "demo",
    outSum: "199.00",
    invId: "123",
    password1: "pass1",
    shpOrder: "abc",
  });
  assert.equal(signature, "0a65e96c7bc38e944201c627bed09f36");
  assert.equal(signature, md5("demo:199.00:123:pass1:Shp_order=abc"));
});

test("подпись создания с чеком: в строку идёт JSON чека без URL-кодирования и без слова Receipt", () => {
  const raw = buildReceipt("Трактовка таро - Разбор ситуации", 199);
  const signature = paymentSignature({
    login: "demo",
    outSum: "199.00",
    invId: "123",
    password1: "pass1",
    receipt: raw,
    shpOrder: "abc",
  });
  assert.equal(signature, md5(`demo:199.00:123:${raw}:pass1:Shp_order=abc`));
  // Ошибка 29 в Robokassa: подписывать уже URL-кодированный JSON или вставлять слово Receipt.
  assert.notEqual(signature, md5(`demo:199.00:123:${encodeURIComponent(raw)}:pass1:Shp_order=abc`));
  assert.notEqual(signature, md5(`demo:199.00:123:Receipt:${raw}:pass1:Shp_order=abc`));
});

test("подпись Result URL: MD5(OutSum:InvId:Пароль#2:Shp_order=…)", () => {
  assert.equal(resultSignature("199.000000", "123", "pass2", "abc"), "5619a064ba4382fd5648825064cf7ff7");
  // Запасная формула, если Robokassa не вернула Shp_order.
  assert.equal(resultSignature("199.000000", "123", "pass2", null), "9bd744853f574ec2a4727cbedc2e41be");
});

test("подпись Success URL: MD5(OutSum:InvId:Пароль#1:Shp_order=…)", () => {
  assert.equal(successSignature("199.000000", "123", "pass1", "abc"), "430dbc24cbac583f5da7ec3cb8034d8f");
});

test("подпись OpStateExt: MD5(MerchantLogin:InvoiceID:Пароль#2)", () => {
  assert.equal(opStateSignature("demo", "123", "pass2"), "ee9d0db147d25e3109a812f77696ce0a");
});

test("сравнение подписей не зависит от регистра и не пропускает другую строку", () => {
  assert.equal(sameSignature("AABB", "aabb"), true);
  assert.equal(sameSignature("aabb", "aabc"), false);
  assert.equal(sameSignature("aabb", "aabbcc"), false);
});

test("сумма из уведомления сравнивается как число: тест — 2 знака, бой — 6", () => {
  assert.equal(sameAmount("199.000000", 199), true);
  assert.equal(sameAmount("199.00", 199), true);
  assert.equal(sameAmount("199,00", 199), true);
  assert.equal(sameAmount("198.99", 199), false);
  assert.equal(sameAmount("199.01", 199), false);
  assert.equal(sameAmount("", 199), false);
});

test("разбор уведомления: GET-параметры и обязательные поля", () => {
  const params = new URLSearchParams({
    OutSum: "199.000000",
    InvId: "179512345678901234",
    SignatureValue: "ABC",
    Shp_order: "deadbeef",
    PaymentMethod: "BankCard",
  });
  const notification = readNotification(params);
  assert.ok(notification);
  assert.equal(notification.outSum, "199.000000");
  assert.equal(notification.invId, "179512345678901234");
  assert.equal(notification.shpOrder, "deadbeef");
  assert.equal(notification.paymentMethod, "BankCard");

  assert.equal(readNotification(new URLSearchParams({ OutSum: "1", InvId: "2" })), null);
});

test("способ оплаты: BankCard — карта, остальное считаем СБП", () => {
  assert.equal(paymentMethodOf("BankCard"), "card");
  assert.equal(paymentMethodOf("SBP"), "sbp");
  assert.equal(paymentMethodOf(null), "sbp");
});

test("токен заказа: собирается и разбирается, поля не теряются", () => {
  const parsed = parseOrderToken(packOrderToken(order));
  assert.deepEqual(parsed, order);
});

test("токен заказа: подмена суммы или InvId, чужая подпись и обрезанный токен отклоняются", () => {
  const token = packOrderToken(order);
  const body = Buffer.from(token, "hex").toString("utf8");
  const [payload, mac] = body.split(".");
  const changed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  changed.amount = 1;
  const tampered = Buffer.from(
    `${Buffer.from(JSON.stringify(changed), "utf8").toString("base64url")}.${mac}`,
    "utf8",
  ).toString("hex");

  assert.equal(parseOrderToken(tampered), null);
  assert.equal(parseOrderToken(token.slice(0, -2)), null);
  assert.equal(parseOrderToken(token.slice(0, -1) + (token.endsWith("a") ? "b" : "a")), null);
  assert.equal(parseOrderToken("не-токен"), null);
  assert.equal(parseOrderToken(null), null);
});

test("токен заказа не принимается как подтверждение оплаты и наоборот", () => {
  assert.equal(parseReceiptToken(packOrderToken(order)), null);
  assert.equal(parseOrderToken(packReceiptToken(receipt)), null);
});

test("подтверждение оплаты: тестовый и боевой флаг сохраняются", () => {
  assert.equal(parseReceiptToken(packReceiptToken(receipt))?.live, 1);
  assert.equal(parseReceiptToken(packReceiptToken({ ...receipt, live: 0 }))?.live, 0);
  assert.equal(parseReceiptToken(packReceiptToken({ ...receipt, amount: 1 }))?.amount, 1);
});

test("OpStateExt: успешный ответ и ошибка разбираются", () => {
  const ok = parseOpState(`<?xml version="1.0" encoding="utf-8"?>
    <OperationStateResponse xmlns="http://merchant.roboxchange.com/WebService/">
      <Result><Code>0</Code></Result>
      <State><Code>100</Code></State>
      <Info><OpKey>0005F891-8CCD-434B-8455-816AFFFDBF37-0VOisWikFF</OpKey></Info>
    </OperationStateResponse>`);
  assert.deepEqual(ok, {
    resultCode: 0,
    stateCode: 100,
    opKey: "0005F891-8CCD-434B-8455-816AFFFDBF37-0VOisWikFF",
  });

  const failed = parseOpState('<OperationStateResponse><Result><Code>1</Code></Result></OperationStateResponse>');
  assert.deepEqual(failed, { resultCode: 1, stateCode: -1, opKey: null });

  assert.equal(parseOpState("<html>ошибка</html>"), null);
});

test("JWT возврата: HS256 паролем №3, в нагрузке OpKey и состав чека", () => {
  const payload = refundPayload("op-key-123", { description: "Трактовка таро - Разбор ситуации", amount: 199 });
  const jwt = refundJwt(payload, "pass3");
  const [header, body, signature] = jwt.split(".");
  assert.equal(header.length > 0 && body.length > 0 && signature.length > 0, true);

  const decodedHeader = JSON.parse(Buffer.from(header, "base64url").toString("utf8"));
  assert.deepEqual(decodedHeader, { alg: "HS256", typ: "JWT" });

  const expected = createHmac("sha256", "pass3").update(`${header}.${body}`).digest("base64url");
  assert.equal(signature, expected);

  const decodedPayload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  assert.equal(decodedPayload.OpKey, "op-key-123");
  assert.equal(decodedPayload.RefundSum, undefined, "при полном возврате RefundSum не передаётся");
  assert.equal(decodedPayload.InvoiceItems[0].Cost, 199);
  assert.equal(decodedPayload.InvoiceItems[0].Tax, "none");
  assert.equal(decodedPayload.InvoiceItems[0].PaymentObject, "service");
});

test("возврат без чека: InvoiceItems не передаётся", () => {
  assert.deepEqual(refundPayload("op-key", null), { OpKey: "op-key" });
});

test("состав чека: услуга, полная оплата, без налога", () => {
  const data = JSON.parse(buildReceipt("Трактовка таро - Разбор ситуации", 199));
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].quantity, 1);
  assert.equal(data.items[0].sum, 199);
  assert.equal(data.items[0].payment_method, "full_payment");
  assert.equal(data.items[0].payment_object, "service");
  assert.equal(data.items[0].tax, "none");
});

test("ссылка на оплату: тестовый флаг, подпись и отсутствие лишнего Receipt", () => {
  const url = new URL(
    buildPaymentUrl({
      login: "demo",
      amount: 199,
      invId: "123",
      description: "Трактовка таро - Разбор ситуации",
      password1: "pass1",
      shpOrder: "abc",
      test: true,
    }),
  );
  assert.equal(url.origin + url.pathname, "https://auth.robokassa.ru/Merchant/Index.aspx");
  assert.equal(url.searchParams.get("OutSum"), "199.00");
  assert.equal(url.searchParams.get("InvId"), "123");
  assert.equal(url.searchParams.get("IsTest"), "1");
  assert.equal(url.searchParams.get("Receipt"), null);
  assert.equal(url.searchParams.get("SignatureValue"), "0a65e96c7bc38e944201c627bed09f36");
  assert.equal(url.searchParams.get("Shp_order"), "abc");

  const live = new URL(
    buildPaymentUrl({
      login: "demo",
      amount: 199,
      invId: "123",
      description: "Трактовка",
      password1: "pass1",
      shpOrder: "abc",
      test: false,
    }),
  );
  assert.equal(live.searchParams.get("IsTest"), null);

  const rawReceipt = buildReceipt("Трактовка таро - Подсказка", 99);
  const withReceipt = new URL(
    buildPaymentUrl({
      login: "demo",
      amount: 99,
      invId: "123",
      description: "Трактовка таро - Подсказка",
      password1: "pass1",
      shpOrder: "abc",
      receipt: rawReceipt,
      test: false,
    }),
  );
  assert.equal(withReceipt.searchParams.get("Receipt"), rawReceipt);
  assert.equal(
    withReceipt.searchParams.get("SignatureValue"),
    md5(`demo:99.00:123:${rawReceipt}:pass1:Shp_order=abc`),
  );
});

test("InvId: только цифры, уникален, в пределах допустимого", () => {
  const a = newInvId(1_800_000_000_000);
  const b = newInvId(1_800_000_000_000);
  assert.match(a, /^\d+$/);
  assert.equal(a.length, 19);
  assert.notEqual(a, b);
  assert.equal(BigInt(a) <= 9223372036854775807n, true);
});

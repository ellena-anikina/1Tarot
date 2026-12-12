// Robokassa: подписи, токены заказа и подтверждения, разбор уведомлений.
//
// Здесь нет обращений к сети и к базе: только чистые функции и чтение настроек из переменных окружения.
// Так модуль можно покрыть автотестами (node --test) и не бояться, что он что-то отправит при проверке.
//
// Два номера заказа. Для посетителя остаётся прежний текстовый номер «K7Q3-M9XP». Robokassa требует
// числовой InvId, поэтому у каждой попытки оплаты он свой: миллисекунды времени + шесть случайных цифр.
//
// Привязка к раскладу. В Shp_order уходит подписанный токен: номер заказа, InvId, расклад, сумма,
// отпечаток вопроса и карт. Robokassa возвращает его обратно в уведомлении, поэтому подменить заказ
// или открыть одной оплатой другой расклад нельзя.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { SpreadId } from "@/data/spreads";

/** Страница оплаты. Одна и та же для теста и боя, режим задаёт IsTest. */
export const ROBOKASSA_PAY_URL = "https://auth.robokassa.ru/Merchant/Index.aspx";
/** Проверка состояния платежа. В тестовом режиме не работает. */
export const ROBOKASSA_OPSTATE_URL = "https://auth.robokassa.ru/Merchant/WebService/Service.asmx/OpStateExt";
/** Возврат денег. */
export const ROBOKASSA_REFUND_URL = "https://services.robokassa.ru/RefundService/Refund/Create";

/** Сколько действует ссылка на оплату. */
export const ORDER_TTL_MS = 60 * 60 * 1000;
/** Сколько принимаем уведомление: оно может прийти позже, чем закончилась ссылка. */
export const ACCEPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Сколько можно открыть оплаченную трактовку. */
export const RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// ---------- настройки ----------

export interface RobokassaConfig {
  login: string;
  /** тестовый режим: тестовые пароли и IsTest=1 */
  test: boolean;
  password1: string;
  password2: string;
  /** нужен только для возвратов */
  password3: string;
}

export type ConfigResult = { ok: true; value: RobokassaConfig } | { ok: false; error: string };

const env = (name: string): string => (process.env[name] ?? "").trim();

/** Флаг теста: по умолчанию включён. Боевые платежи — только явным ROBOKASSA_TEST=0. */
export function robokassaTest(): boolean {
  return env("ROBOKASSA_TEST") !== "0";
}

export function receiptEnabled(): boolean {
  return env("ROBOKASSA_RECEIPT") === "1";
}

export function refundReceiptEnabled(): boolean {
  return env("ROBOKASSA_REFUND_RECEIPT") === "1";
}

export function expirationEnabled(): boolean {
  return env("ROBOKASSA_EXPIRATION") === "1";
}

/** Настройки для платежей. Если чего-то не хватает — понятная причина, а не пустая строка в подписи. */
export function robokassaConfig(): ConfigResult {
  const login = env("ROBOKASSA_LOGIN");
  if (!login) return { ok: false, error: "Не задан ROBOKASSA_LOGIN." };

  const test = robokassaTest();
  const password1 = env(test ? "ROBOKASSA_TEST_PASSWORD1" : "ROBOKASSA_PASSWORD1");
  const password2 = env(test ? "ROBOKASSA_TEST_PASSWORD2" : "ROBOKASSA_PASSWORD2");
  const password3 = test ? "" : env("ROBOKASSA_PASSWORD3");

  if (!password1) return { ok: false, error: `Не задан пароль №1 (${test ? "тестовый" : "боевой"}).` };
  if (!password2) return { ok: false, error: `Не задан пароль №2 (${test ? "тестовый" : "боевой"}).` };
  if (!test && !password3) return { ok: false, error: "Не задан ROBOKASSA_PASSWORD3 — без него не работает возврат." };
  if (!test && !env("PAYMENTS_SECRET")) {
    return { ok: false, error: "Не задан PAYMENTS_SECRET — без него нельзя подписывать заказы." };
  }

  return { ok: true, value: { login, test, password1, password2, password3 } };
}

// ---------- Формулы подписи ----------

export function md5(value: string): string {
  return createHash("md5").update(value, "utf8").digest("hex");
}

/** Сравнение подписей без утечки по времени и без учёта регистра. */
export function sameSignature(given: string, expected: string): boolean {
  const a = Buffer.from(given.toLowerCase(), "utf8");
  const b = Buffer.from(expected.toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Сумма для Robokassa: точка и ровно два знака. */
export function money(amount: number): string {
  return amount.toFixed(2);
}

export interface PaymentSignatureInput {
  login: string;
  outSum: string;
  invId: string;
  password1: string;
  /** компактный JSON чека (до URL-кодирования): сервер Robokassa декодирует GET-параметр и подписывает JSON */
  receipt?: string | null;
  shpOrder: string;
}

/**
 * Подпись создания платежа.
 * Без чека:  MD5(login:OutSum:InvId:Пароль#1:Shp_order=…)
 * С чеком:  MD5(login:OutSum:InvId:<JSON чека>:Пароль#1:Shp_order=…)
 *
 * В подпись идёт исходная (не URL-кодированная) JSON-строка чека: при GET-переходе сервер Robokassa
 * один раз декодирует query-параметр Receipt и сверяет подпись с полученным JSON. Слово «Receipt»
 * в строку подписи не входит.
 */
export function paymentSignature(input: PaymentSignatureInput): string {
  const parts = [input.login, input.outSum, input.invId];
  if (input.receipt) parts.push(input.receipt);
  parts.push(input.password1, `Shp_order=${input.shpOrder}`);
  return md5(parts.join(":"));
}

/** Подпись Result URL: MD5(OutSum:InvId:Пароль#2:Shp_order=…) */
export function resultSignature(outSum: string, invId: string, password2: string, shpOrder: string | null): string {
  const base = `${outSum}:${invId}:${password2}`;
  return md5(shpOrder ? `${base}:Shp_order=${shpOrder}` : base);
}

/** Подпись Success URL: MD5(OutSum:InvId:Пароль#1:Shp_order=…) */
export function successSignature(outSum: string, invId: string, password1: string, shpOrder: string | null): string {
  const base = `${outSum}:${invId}:${password1}`;
  return md5(shpOrder ? `${base}:Shp_order=${shpOrder}` : base);
}

/** Подпись OpStateExt: MD5(MerchantLogin:InvoiceID:Пароль#2) */
export function opStateSignature(login: string, invId: string, password2: string): string {
  return md5(`${login}:${invId}:${password2}`);
}

export interface PaymentLinkInput {
  login: string;
  amount: number;
  invId: string;
  description: string;
  password1: string;
  shpOrder: string;
  test: boolean;
  /** компактный JSON чека (до URL-кодирования) или null */
  receipt?: string | null;
  /** московское время YYYY-MM-DDThh:mm */
  expiration?: string | null;
}

/** Ссылка на страницу оплаты. В подпись идёт JSON чека, а в GET-параметр Receipt — он же после encodeURIComponent. */
export function buildPaymentUrl(input: PaymentLinkInput): string {
  const outSum = money(input.amount);
  const signature = paymentSignature({
    login: input.login,
    outSum,
    invId: input.invId,
    password1: input.password1,
    receipt: input.receipt,
    shpOrder: input.shpOrder,
  });

  const parts = [
    `MerchantLogin=${encodeURIComponent(input.login)}`,
    `OutSum=${encodeURIComponent(outSum)}`,
    `InvId=${encodeURIComponent(input.invId)}`,
    `Description=${encodeURIComponent(input.description)}`,
    `Shp_order=${input.shpOrder}`,
  ];
  if (input.receipt) parts.push(`Receipt=${encodeURIComponent(input.receipt)}`);
  if (input.expiration) parts.push(`ExpirationDate=${encodeURIComponent(input.expiration)}`);
  if (input.test) parts.push("IsTest=1");
  parts.push(`SignatureValue=${signature}`);
  return `${ROBOKASSA_PAY_URL}?${parts.join("&")}`;
}

/** Состав чека для Robokassa — используется, только если ROBOKASSA_RECEIPT=1. */
export function buildReceipt(description: string, amount: number): string {
  return JSON.stringify({
    items: [
      {
        name: description.slice(0, 128),
        quantity: 1,
        sum: amount,
        payment_method: "full_payment",
        payment_object: "service",
        tax: "none",
      },
    ],
  });
}

// ---------- токены ----------

export interface RobokassaOrder {
  v: 1;
  kind: "rk-order";
  /** номер для посетителя: K7Q3-M9XP */
  id: string;
  /** числовой InvId строкой */
  inv: string;
  spread: SpreadId;
  amount: number;
  /** отпечаток вопроса, темы и карт */
  reading: string;
  /** до какого времени действует ссылка */
  payBefore: number;
  /** до какого времени принимаем уведомление */
  acceptUntil: number;
  /** 1 — тестовый платёж, 0 — боевой */
  test: 0 | 1;
}

export interface RobokassaReceipt {
  v: 1;
  kind: "rk-receipt";
  id: string;
  inv: string;
  spread: SpreadId;
  amount: number;
  reading: string;
  paidAt: number;
  exp: number;
  method: "card" | "sbp";
  /** 1 — боевой платёж, 0 — тестовый */
  live: 0 | 1;
}

const ORDER_PREFIX = "rk-order:";
const RECEIPT_PREFIX = "rk-receipt:";

function tokenSecret(): string {
  // В бою robokassaConfig() не пустит без PAYMENTS_SECRET; в тесте запасной секрет допустим.
  return process.env.PAYMENTS_SECRET || "tarot-test-payments";
}

function packToken(prefix: string, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const mac = createHmac("sha256", tokenSecret()).update(`${prefix}${body}`).digest("base64url");
  return `${body}.${mac}`;
}

function unpackToken<T extends { v?: unknown; kind?: unknown }>(prefix: string, token: unknown): T | null {
  if (typeof token !== "string" || token.length > 4000) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, mac] = parts;
  const expected = createHmac("sha256", tokenSecret()).update(`${prefix}${body}`).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return data && typeof data === "object" ? (data as T) : null;
  } catch {
    return null;
  }
}

/** Токен заказа в hex: только цифры и латинские буквы, поэтому безопасен в URL и в подписи Robokassa. */
export function packOrderToken(order: RobokassaOrder): string {
  return Buffer.from(packToken(ORDER_PREFIX, order), "utf8").toString("hex");
}

export function parseOrderToken(token: unknown): RobokassaOrder | null {
  if (typeof token !== "string" || !/^[0-9a-fA-F]+$/.test(token)) return null;
  const signed = Buffer.from(token, "hex").toString("utf8");
  const d = unpackToken<Partial<RobokassaOrder>>(ORDER_PREFIX, signed);
  if (!d || d.v !== 1 || d.kind !== "rk-order") return null;
  if (typeof d.id !== "string" || typeof d.inv !== "string" || !/^\d+$/.test(d.inv)) return null;
  if (typeof d.amount !== "number" || typeof d.reading !== "string") return null;
  if (typeof d.payBefore !== "number" || typeof d.acceptUntil !== "number") return null;
  if (d.test !== 0 && d.test !== 1) return null;
  if (typeof d.spread !== "string") return null;
  return d as RobokassaOrder;
}

export function packReceiptToken(receipt: RobokassaReceipt): string {
  return packToken(RECEIPT_PREFIX, receipt);
}

export function parseReceiptToken(token: unknown): RobokassaReceipt | null {
  const d = unpackToken<Partial<RobokassaReceipt>>(RECEIPT_PREFIX, token);
  if (!d || d.v !== 1 || d.kind !== "rk-receipt") return null;
  if (typeof d.id !== "string" || typeof d.inv !== "string" || !/^\d+$/.test(d.inv)) return null;
  if (typeof d.amount !== "number" || typeof d.reading !== "string") return null;
  if (typeof d.paidAt !== "number" || typeof d.exp !== "number") return null;
  if (d.method !== "card" && d.method !== "sbp") return null;
  if (d.live !== 0 && d.live !== 1) return null;
  if (typeof d.spread !== "string") return null;
  return d as RobokassaReceipt;
}

// ---------- уведомления ----------

export interface Notification {
  outSum: string;
  invId: string;
  signature: string;
  shpOrder: string | null;
  paymentMethod: string | null;
}

/** Разбирает параметры Result/Success URL. Возвращает null, если нет обязательных полей. */
export function readNotification(params: URLSearchParams): Notification | null {
  const outSum = params.get("OutSum");
  const invId = params.get("InvId");
  const signature = params.get("SignatureValue");
  if (!outSum || !invId || !signature) return null;
  return {
    outSum,
    invId,
    signature,
    shpOrder: params.get("Shp_order"),
    paymentMethod: params.get("PaymentMethod"),
  };
}

/** Способ оплаты из уведомления: BankCard — карта, остальное считаем СБП. */
export function paymentMethodOf(raw: string | null): "card" | "sbp" {
  const value = (raw ?? "").toLowerCase();
  return value.includes("card") ? "card" : "sbp";
}

/** Совпадает ли сумма из уведомления с суммой заказа (допуск меньше копейки). */
export function sameAmount(outSum: string, amount: number): boolean {
  const value = Number(outSum.replace(",", "."));
  return Number.isFinite(value) && Math.abs(value - amount) < 0.005;
}

// ---------- OpStateExt ----------

export interface OpState {
  /** код результата запроса: 0 — запрос выполнен */
  resultCode: number;
  /** код состояния платежа: 100 — деньги зачислены, 50 — зачисляются */
  stateCode: number;
  opKey: string | null;
}

/** Разбирает XML ответа OpStateExt. Ответ небольшой, поэтому обходимся без XML-библиотеки. */
export function parseOpState(xml: string): OpState | null {
  const result = /<Result>[\s\S]*?<Code>\s*(-?\d+)\s*<\/Code>/i.exec(xml);
  const state = /<State>[\s\S]*?<Code>\s*(-?\d+)\s*<\/Code>/i.exec(xml);
  if (!result) return null;
  const opKey = /<OpKey>([^<]+)<\/OpKey>/i.exec(xml);
  return {
    resultCode: Number(result[1]),
    stateCode: state ? Number(state[1]) : -1,
    opKey: opKey ? opKey[1].trim() : null,
  };
}

export function opStateUrl(login: string, invId: string, password2: string): string {
  const params = new URLSearchParams({
    MerchantLogin: login,
    InvoiceID: invId,
    Signature: opStateSignature(login, invId, password2),
  });
  return `${ROBOKASSA_OPSTATE_URL}?${params.toString()}`;
}

// ---------- возврат ----------

/** JWT HS256 для Refund API: заголовок и полезная нагрузка в base64url, подпись — паролем №3. */
export function refundJwt(payload: object, password3: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8").toString("base64url");
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const mac = createHmac("sha256", password3).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${mac}`;
}

export interface RefundItemInput {
  description: string;
  amount: number;
}

/** Тело запроса возврата. Без InvoiceItems возврат пройдёт без чека возврата. */
export function refundPayload(opKey: string, item: RefundItemInput | null): object {
  const payload: Record<string, unknown> = { OpKey: opKey };
  if (item) {
    payload.InvoiceItems = [
      {
        Name: item.description.slice(0, 128),
        Quantity: 1,
        Cost: item.amount,
        Tax: "none",
        PaymentMethod: "full_payment",
        PaymentObject: "service",
      },
    ];
  }
  return payload;
}

export function newInvId(now = Date.now()): string {
  const tail = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, "0");
  return `${now}${tail}`;
}

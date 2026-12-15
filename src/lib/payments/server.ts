// Оплата на сервере: режим, заказы и проверка оплаты.
//
// Три режима (PAYMENTS_MODE):
//   off      — всё бесплатно, оплата выключена;
//   mock     — тестовая страница /oplata, деньги не списываются;
//   robokassa — настоящая Robokassa; тестовая или боевая — по флагу ROBOKASSA_TEST.
//
// В mock заказ и подтверждение — строки, подписанные сервером (HMAC): базы данных не нужно, а подделать
// оплату, не зная секрета, нельзя. В robokassa заказ уходит в Robokassa числовым InvId, а обратно
// возвращается подписанный токен расклада. Подтверждение оплаты в обоих режимах привязано к конкретному
// раскладу — вопросу и выпавшим картам, поэтому одной оплатой нельзя открыть другой расклад.
//
// Деньги берутся только за пришедшую трактовку. На первом запуске Robokassa работает одностадийно:
// карта и СБП списывают деньги сразу, а если трактовка не получилась — посетитель возвращает их
// (releasePayment). Холдирование карт можно включить позже, отдельным этапом.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SPREADS, isSpreadId, type SpreadId } from "@/data/spreads";
import type { ReadingRequest } from "@/lib/reading-protocol";
import { FREE_PER_DAY, FREE_SPREAD, PRICES, formatRub, type PaymentsInfo } from "@/config/pricing";
import { PAY_METHODS, isPayMethod, type PayMethod } from "./methods";
import {
  ACCEPT_TTL_MS,
  ORDER_TTL_MS,
  RECEIPT_TTL_MS,
  ROBOKASSA_REFUND_URL,
  buildPaymentUrl,
  buildReceipt,
  expirationEnabled,
  money,
  newInvId,
  opStateUrl,
  packOrderToken,
  packReceiptToken,
  parseOpState,
  parseOrderToken,
  parseReceiptToken,
  paymentMethodOf,
  receiptEnabled,
  refundJwt,
  refundPayload,
  refundReceiptEnabled,
  resultSignature,
  robokassaConfig,
  robokassaTest,
  sameAmount,
  sameSignature,
  type OpState,
  type RobokassaOrder,
} from "./robokassa";
import { isRefunded, markRefunded, paidRecord, rememberPaid } from "./robokassa-state";
import { validTestAccessToken } from "./test-access";

export type PaymentsMode = "off" | "mock" | "robokassa";

let warned = false;

/**
 * PAYMENTS_MODE: off — всё бесплатно; mock (по умолчанию) — тестовая оплата без денег;
 * robokassa — настоящий платёжный сервис.
 * Неизвестное значение в разработке даёт mock, а на боевом сайте — off: опечатка не должна
 * незаметно включать тестовую оплату там, где принимаются настоящие деньги.
 */
export function paymentsMode(): PaymentsMode {
  const raw = (process.env.PAYMENTS_MODE ?? "").trim().toLowerCase();
  if (raw === "off") return "off";
  if (raw === "robokassa") return "robokassa";
  if (raw === "mock" || raw === "") return "mock";
  if (!warned) {
    warned = true;
    const fallback = process.env.NODE_ENV === "production" ? "off" : "mock";
    console.error(`[payment] PAYMENTS_MODE=${raw}: неизвестный режим. Включён ${fallback}.`);
  }
  return process.env.NODE_ENV === "production" ? "off" : "mock";
}

export function paymentsInfo(testAccess = false): PaymentsInfo {
  const mode = paymentsMode();
  return {
    enabled: mode !== "off",
    test: mode === "mock" || (mode === "robokassa" && robokassaTest()),
    testAccess,
  };
}

export function hasTestAccess(token: unknown): boolean {
  return validTestAccessToken(token);
}

/** Ошибка настройки оплаты: маршрут отвечает 503, а не молча принимает деньги в никуда. */
export class PaymentConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentConfigError";
  }
}

// ---------- подписанные строки (mock) ----------

/** Сколько ждём ответа Robokassa: без таймаута зависший запрос держит страницу оплаты. */
const NET_TIMEOUT_MS = 10_000;

function secret(): string {
  // Запасной секрет нужен только для разработки и тестовой оплаты.
  return process.env.PAYMENTS_SECRET || "tarot-test-payments";
}

/**
 * На боевом сайте секрет обязателен: запасной известен из кода, и с ним подтверждение оплаты
 * может подделать любой, кто прочитал репозиторий. Лучше отказать в оплате, чем принять «оплату» без денег.
 */
function secretMissing(): boolean {
  return process.env.NODE_ENV === "production" && !process.env.PAYMENTS_SECRET;
}

function sign(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function unsign(token: unknown): Record<string, unknown> | null {
  if (typeof token !== "string" || token.length > 2000) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, mac] = parts;
  const expected = createHmac("sha256", secret()).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ---------- заказы ----------

export interface Order {
  /** номер заказа, например «K7Q3-M9XP» */
  id: string;
  spreadId: SpreadId;
  /** сумма в рублях */
  amount: number;
}

interface Signed extends Order {
  kind: "order" | "receipt";
  /** отпечаток расклада: вопрос, тема и выпавшие карты */
  reading: string;
  exp: number;
  method?: PayMethod;
}

/** Отпечаток расклада: та же оплата не откроет расклад с другим вопросом или другими картами. */
function fingerprint(req: ReadingRequest): string {
  const data = JSON.stringify([req.spreadId, req.topicId, req.question, req.cards.map((c) => [c.id, c.reversed])]);
  return createHash("sha256").update(data).digest("base64url").slice(0, 22);
}

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // без 0/O и 1/I, чтобы номер легко продиктовать

function newOrderId(): string {
  const chars = [...randomBytes(8)].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

function parseSigned(token: unknown, kind: Signed["kind"]): Signed | null {
  const d = unsign(token);
  if (!d || d.kind !== kind) return null;
  if (typeof d.id !== "string" || !isSpreadId(d.spreadId) || typeof d.amount !== "number") return null;
  if (typeof d.reading !== "string" || typeof d.exp !== "number") return null;
  return {
    kind,
    id: d.id,
    spreadId: d.spreadId,
    amount: d.amount,
    reading: d.reading,
    exp: d.exp,
    method: isPayMethod(d.method) ? d.method : undefined,
  };
}

/** Бесплатная подсказка: оплата не нужна, лимит считает браузер, а сервер страхует по адресу. */
export function isFreeReading(spreadId: SpreadId): boolean {
  return paymentsMode() !== "off" && spreadId === FREE_SPREAD && FREE_PER_DAY > 0;
}

/** Нужна ли оплата, чтобы открыть трактовку этого расклада. */
export function requiresPayment(spreadId: SpreadId): boolean {
  if (paymentsMode() === "off" || isFreeReading(spreadId)) return false;
  return PRICES[spreadId] > 0;
}

export interface CreatedPayment {
  orderId: string;
  amount: number;
  /** куда отправить посетителя платить: страница Robokassa или тестовая /oplata */
  confirmationUrl: string;
  /** подписанный токен заказа: по нему браузер проверит оплату, если уведомление задержится */
  orderToken?: string;
}

/** Название услуги для Robokassa: без вопроса посетителя и без спецсимволов. */
function paymentDescription(spreadId: SpreadId): string {
  const title = SPREADS[spreadId].title;
  return `Трактовка таро - ${title}`.slice(0, 100);
}

/** Московское время для ExpirationDate: YYYY-MM-DDThh:mm. */
function moscowExpiration(at: number): string {
  return new Date(at + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

/** Создаёт платёж за трактовку этого расклада. Сумму берём из настроек, а не из запроса. */
export function createPayment(req: ReadingRequest): CreatedPayment {
  if (secretMissing()) throw new PaymentConfigError("Не задан PAYMENTS_SECRET — без него нельзя подписывать заказы.");

  const amount = PRICES[req.spreadId];

  if (paymentsMode() === "robokassa") {
    const cfg = robokassaConfig();
    if (!cfg.ok) throw new PaymentConfigError(cfg.error);

    const now = Date.now();
    const order: RobokassaOrder = {
      v: 1,
      kind: "rk-order",
      id: newOrderId(),
      inv: newInvId(now),
      spread: req.spreadId,
      amount,
      reading: fingerprint(req),
      payBefore: now + ORDER_TTL_MS,
      acceptUntil: now + ACCEPT_TTL_MS,
      test: cfg.value.test ? 1 : 0,
    };
    const orderToken = packOrderToken(order);
    const description = paymentDescription(req.spreadId);
    const confirmationUrl = buildPaymentUrl({
      login: cfg.value.login,
      amount,
      invId: order.inv,
      description,
      password1: cfg.value.password1,
      shpOrder: orderToken,
      test: cfg.value.test,
      receipt: receiptEnabled() ? buildReceipt(description, amount) : null,
      expiration: expirationEnabled() ? moscowExpiration(order.payBefore) : null,
    });
    return { orderId: order.id, amount, confirmationUrl, orderToken };
  }

  const order: Signed = {
    kind: "order",
    id: newOrderId(),
    spreadId: req.spreadId,
    amount,
    reading: fingerprint(req),
    exp: Date.now() + ORDER_TTL_MS,
  };
  return { orderId: order.id, amount, confirmationUrl: `/oplata?zakaz=${sign(order)}` };
}

/** Заказ по ссылке на тестовую страницу оплаты. */
export function readOrder(token: unknown): (Order & { expired: boolean }) | null {
  const order = parseSigned(token, "order");
  if (!order) return null;
  return { id: order.id, spreadId: order.spreadId, amount: order.amount, expired: order.exp < Date.now() };
}

/** Куда вернуть посетителя после оплаты: на стол расклада, где он продолжится. */
export function returnUrl(orderId: string, outcome: { proof: string } | { status: "canceled" | "failed" | "pending" }): string {
  const params = new URLSearchParams({ oplata: orderId });
  if ("proof" in outcome) params.set("proof", outcome.proof);
  else params.set("status", outcome.status);
  return `/?${params.toString()}`;
}

/** Тестовая оплата прошла: выдаём подтверждение, по которому сервер откроет трактовку. */
export function confirmMockPayment(token: unknown, method: PayMethod): { order: Order; proof: string } | null {
  const order = parseSigned(token, "order");
  if (!order || order.exp < Date.now()) return null;
  const receipt: Signed = { ...order, kind: "receipt", method, exp: Date.now() + RECEIPT_TTL_MS };
  const amount = formatRub(order.amount);
  // «Деньги получены» — в терминале сервера; у настоящего сервиса это будет его уведомление о платеже.
  console.info(
    `[payment] Тестовая оплата прошла: заказ ${order.id}, ${amount}, ${PAY_METHODS[method].label} («${SPREADS[order.spreadId].title}»)`,
  );
  return { order: { id: order.id, spreadId: order.spreadId, amount: order.amount }, proof: sign(receipt) };
}

// ---------- Robokassa: уведомления и проверка ----------

export interface RobokassaCheck {
  paid: boolean;
  /** pending — Robokassa ещё зачисляет деньги; failed — платежа нет или он не прошёл */
  state: "paid" | "pending" | "failed";
  method: PayMethod;
}

async function askOpState(invId: string): Promise<OpState | null> {
  const cfg = robokassaConfig();
  if (!cfg.ok) return null;
  try {
    const res = await fetch(opStateUrl(cfg.value.login, invId, cfg.value.password2), {
      cache: "no-store",
      signal: AbortSignal.timeout(NET_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[payment] Robokassa OpStateExt ответила ${res.status} для InvId ${invId}.`);
      return null;
    }
    return parseOpState(await res.text());
  } catch (err) {
    console.warn(`[payment] Robokassa OpStateExt недоступна для InvId ${invId}: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Подтверждён ли платёж. Сначала смотрим кэш Result URL; если его нет, в бою спрашиваем OpStateExt.
 * В тестовом режиме OpStateExt недоступен, поэтому без уведомления платёж не подтвердить.
 */
export async function checkRobokassaPayment(order: RobokassaOrder): Promise<RobokassaCheck> {
  const cached = paidRecord(order.inv);
  if (cached && Math.abs(cached.amount - order.amount) < 0.005) {
    return { paid: true, state: "paid", method: cached.method };
  }

  if (robokassaTest()) {
    return { paid: false, state: "pending", method: cached?.method ?? "sbp" };
  }

  const state = await askOpState(order.inv);
  if (state && state.resultCode === 0 && state.stateCode === 100) {
    return { paid: true, state: "paid", method: cached?.method ?? "sbp" };
  }
  if (state && state.resultCode === 0 && state.stateCode === 50) {
    return { paid: false, state: "pending", method: cached?.method ?? "sbp" };
  }
  return { paid: false, state: "failed", method: cached?.method ?? "sbp" };
}

/** Подтверждение оплаты для браузера: по нему сервер откроет именно этот расклад. */
export function robokassaProof(order: RobokassaOrder, method: PayMethod): string {
  return packReceiptToken({
    v: 1,
    kind: "rk-receipt",
    id: order.id,
    inv: order.inv,
    spread: order.spread,
    amount: order.amount,
    reading: order.reading,
    paidAt: Date.now(),
    exp: Date.now() + RECEIPT_TTL_MS,
    method,
    live: robokassaTest() ? 0 : 1,
  });
}

/** Проверка подписи Result URL. Возвращает текст ошибки или null. */
export function verifyResultNotification(
  notification: { outSum: string; invId: string; signature: string; shpOrder: string | null },
  order: RobokassaOrder,
  password2: string,
): string | null {
  if (order.inv !== notification.invId) return "InvId не совпадает с заказом.";
  if (!sameAmount(notification.outSum, order.amount)) return "Сумма не совпадает с заказом.";
  if (order.test !== (robokassaTest() ? 1 : 0)) return "Платёж из другого режима (тест/бой).";
  if (order.acceptUntil < Date.now()) return "Срок приёма уведомления истёк.";
  if (!notification.shpOrder) return "Уведомление без Shp_order.";

  const expectedWith = resultSignature(notification.outSum, notification.invId, password2, notification.shpOrder);
  if (sameSignature(notification.signature, expectedWith)) return null;

  // Robokassa может не включить Shp_order в подпись — принимаем запасную формулу с предупреждением.
  const expectedWithout = resultSignature(notification.outSum, notification.invId, password2, null);
  if (sameSignature(notification.signature, expectedWithout)) {
    console.warn("[payment] Robokassa прислала подпись без Shp_order — принята запасная формула.");
    return null;
  }
  return "Неверная подпись уведомления.";
}

/** Записывает подтверждённое уведомление в память. */
export function acceptResult(order: RobokassaOrder, paymentMethod: string | null): void {
  rememberPaid(order.inv, { amount: order.amount, method: paymentMethodOf(paymentMethod) });
  console.info(
    `[payment] Robokassa: платёж получен, заказ ${order.id}, ${formatRub(order.amount)}, ${PAY_METHODS[paymentMethodOf(paymentMethod)].label}`,
  );
}

// ---------- возврат ----------

export interface PaidOrder extends Order {
  method: PayMethod;
  /** сумма только заблокирована и спишется, когда трактовка будет готова (в Robokassa всегда false) */
  held: boolean;
}

/** Трактовка пришла — списываем заблокированную сумму. В Robokassa деньги уже списаны. */
export function capturePayment(order: PaidOrder): void {
  if (!order.held) return;
  console.info(`[payment] Трактовка готова, списано: заказ ${order.id}, ${formatRub(order.amount)}`);
}

async function refundRobokassa(order: RobokassaOrder): Promise<{ ok: true } | { ok: false; error: string }> {
  if (robokassaTest()) {
    console.info(`[payment] Тестовый возврат Robokassa: заказ ${order.id}, ${formatRub(order.amount)}`);
    return { ok: true };
  }

  const cfg = robokassaConfig();
  if (!cfg.ok) return { ok: false, error: cfg.error };

  const state = await askOpState(order.inv);
  if (!state || state.resultCode !== 0 || !state.opKey) {
    return { ok: false, error: "Robokassa не вернула ключ операции для возврата. Попробуйте позже." };
  }

  const payload = refundPayload(
    state.opKey,
    refundReceiptEnabled()
      ? { description: paymentDescription(order.spread), amount: order.amount }
      : null,
  );
  try {
    // Refund API ждёт в теле не объект, а JSON-строку с JWT: так же его вызывают официальные SDK Robokassa.
    const res = await fetch(ROBOKASSA_REFUND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(refundJwt(payload, cfg.value.password3)),
      cache: "no-store",
      signal: AbortSignal.timeout(NET_TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.message ?? `Robokassa отклонила возврат (${res.status}).` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Нет связи с Robokassa. Попробуйте позже или напишите нам." };
  }
}

/** Трактовка не получилась, и посетитель отказался от неё: возвращаем деньги. */
export async function releasePayment(proof: unknown): Promise<{ order: PaidOrder; result: "canceled" | "refunded" } | null> {
  if (paymentsMode() === "robokassa") {
    const receipt = parseReceiptToken(proof);
    if (!receipt || receipt.exp < Date.now()) return null;
    const order: PaidOrder = {
      id: receipt.id,
      spreadId: receipt.spread,
      amount: receipt.amount,
      method: receipt.method,
      held: false,
    };
    if (isRefunded(receipt.inv)) return { order, result: "refunded" };

    const refund = await refundRobokassa({
      v: 1,
      kind: "rk-order",
      id: receipt.id,
      inv: receipt.inv,
      spread: receipt.spread,
      amount: receipt.amount,
      reading: receipt.reading,
      payBefore: 0,
      acceptUntil: Date.now(),
      test: receipt.live === 1 ? 0 : 1,
    });
    if (!refund.ok) throw new Error(refund.error);

    markRefunded(receipt.inv);
    console.info(`[payment] Возврат: заказ ${order.id}, ${formatRub(order.amount)} — чек аннулируется в «Мой налог»`);
    return { order, result: "refunded" };
  }

  const receipt = parseSigned(proof, "receipt");
  if (!receipt || receipt.exp < Date.now()) return null;
  const method = receipt.method ?? "sbp";
  const held = PAY_METHODS[method].hold;
  const order: PaidOrder = { id: receipt.id, spreadId: receipt.spreadId, amount: receipt.amount, method, held };
  console.info(
    held
      ? `[payment] Блокировка снята: заказ ${order.id}, ${formatRub(order.amount)}`
      : `[payment] Возврат: заказ ${order.id}, ${formatRub(order.amount)}, ${PAY_METHODS[method].label} — аннулировать чек в «Мой налог»`,
  );
  return { order, result: held ? "canceled" : "refunded" };
}

// ---------- проверка перед трактовкой ----------

export type PaymentCheck =
  | { ok: true; paid: false; testAccess?: boolean }
  | { ok: true; paid: true; order: PaidOrder }
  | { ok: false; error: string };

/** Проверка перед трактовкой: платный расклад открывается только по подтверждению оплаты именно за него. */
export function checkPayment(req: ReadingRequest, proof: unknown, testAccess = false): PaymentCheck {
  const mode = paymentsMode();
  if (mode === "off" || testAccess) return { ok: true, paid: false, testAccess };
  const required = requiresPayment(req.spreadId);
  if (required && secretMissing()) {
    console.error("[payment] Не задан PAYMENTS_SECRET: платные трактовки закрыты, чтобы оплата не подтверждалась чужим ключом.");
    return { ok: false, error: "Оплата временно недоступна. Попробуйте позже или напишите нам." };
  }
  if (proof == null || proof === "") {
    return required ? { ok: false, error: "Этот расклад нужно оплатить." } : { ok: true, paid: false };
  }

  if (mode === "robokassa") {
    if (typeof proof !== "string") return { ok: false, error: "Не удалось подтвердить оплату. Попробуйте оплатить ещё раз." };
    const receipt = parseReceiptToken(proof);
    let error: string | null = null;
    if (!receipt) error = "Не удалось подтвердить оплату. Попробуйте оплатить ещё раз.";
    else if (receipt.exp < Date.now()) error = "Срок, когда можно открыть эту трактовку, истёк.";
    else if (receipt.live !== (robokassaTest() ? 0 : 1)) {
      error = "Это подтверждение оплаты из другого режима (тест или бой).";
    } else if (receipt.spread !== req.spreadId || receipt.reading !== fingerprint(req)) {
      error = "Оплата относится к другому раскладу.";
    } else if (isRefunded(receipt.inv)) {
      error = "Оплата по этому заказу возвращена.";
    }

    if (receipt && !error) {
      return {
        ok: true,
        paid: true,
        order: {
          id: receipt.id,
          spreadId: receipt.spread,
          amount: receipt.amount,
          method: receipt.method,
          held: false,
        },
      };
    }
    return required ? { ok: false, error: error ?? "Этот расклад нужно оплатить." } : { ok: true, paid: false };
  }

  const receipt = parseSigned(proof, "receipt");
  let error: string | null = null;
  if (!receipt) error = "Не удалось подтвердить оплату. Попробуйте оплатить ещё раз.";
  else if (receipt.exp < Date.now()) error = "Срок, когда можно открыть эту трактовку, истёк.";
  else if (receipt.spreadId !== req.spreadId || receipt.reading !== fingerprint(req)) {
    error = "Оплата относится к другому раскладу.";
  }

  if (receipt && !error) {
    const method = receipt.method ?? "sbp";
    return {
      ok: true,
      paid: true,
      order: { id: receipt.id, spreadId: receipt.spreadId, amount: receipt.amount, method, held: PAY_METHODS[method].hold },
    };
  }
  return required ? { ok: false, error: error ?? "Этот расклад нужно оплатить." } : { ok: true, paid: false };
}

// служебное: нужно маршрутам Result/Success
export { money, parseOrderToken, robokassaConfig, robokassaTest };

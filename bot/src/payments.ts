// Оплата звёздами Telegram (валюта XTR). Для цифровых товаров провайдер не нужен: provider_token
// пустой, деньги списываются звёздами со счёта человека. Возврат — методом refundStarPayment
// по telegram_payment_charge_id, который Telegram присылает вместе с successful_payment.
//
// Документация: https://core.telegram.org/bots/payments-stars

import { GrammyError, type Api } from "grammy";
import { SPREADS, type SpreadId } from "@/data/spreads";
import { INVOICE_PHOTO_HEIGHT, INVOICE_PHOTO_URL, INVOICE_PHOTO_WIDTH } from "./config";
import type { Order } from "./state";

export const CURRENCY = "XTR";

/** Заголовок счёта: Telegram допускает 1–32 знака. */
export function invoiceTitle(spreadId: SpreadId): string {
  const title = `Нежное Таро: ${SPREADS[spreadId].title}`;
  return title.slice(0, 32);
}

/** Описание счёта: 1–255 знаков. Объясняет, что именно покупают и что будет при сбое. */
export function invoiceDescription(spreadId: SpreadId): string {
  const text =
    `Трактовка расклада «${SPREADS[spreadId].title}» — ${SPREADS[spreadId].cardsLabel}. ` +
    "Цифровая услуга: текст придёт в этом чате сразу после оплаты. Не придёт — вернём звёзды.";
  return text.slice(0, 255);
}

/** Цена одной строкой — сумма в звёздах. */
export const invoicePrices = (order: Pick<Order, "spreadId" | "stars">) => [
  { label: SPREADS[order.spreadId].title, amount: order.stars },
];

/**
 * Выставляет счёт: это отдельное сообщение с кнопкой «Оплатить N ⭐».
 * Для звёзд provider_token не нужен вовсе — Telegram принимает оплату изнутри приложения.
 */
export async function sendReadingInvoice(
  api: Api,
  chatId: number,
  order: Order,
): Promise<{ message_id: number }> {
  const title = invoiceTitle(order.spreadId);
  const description = invoiceDescription(order.spreadId);
  const prices = invoicePrices(order);
  const base = {
    // Счёт на один чат: пересланная копия ведёт в бота, а не даёт заплатить за чужой расклад.
    start_parameter: order.id,
  };

  try {
    return await api.sendInvoice(chatId, title, description, order.id, CURRENCY, prices, {
      ...base,
      photo_url: INVOICE_PHOTO_URL,
      photo_width: INVOICE_PHOTO_WIDTH,
      photo_height: INVOICE_PHOTO_HEIGHT,
    });
  } catch (err) {
    if (!(err instanceof GrammyError)) throw err;
    console.warn(`[bot] Счёт с обложкой не отправился (${err.description}), отправляю без картинки`);
    return api.sendInvoice(chatId, title, description, order.id, CURRENCY, prices, base);
  }
}

export type PreCheckoutVerdict = { ok: true } | { ok: false; error: string };

/**
 * Проверка перед списанием: Telegram спрашивает разрешения за 10 секунд до оплаты.
 * Сверяем заказ, сумму и валюту — принять чужой платёж хуже, чем отказать.
 */
export function checkPreCheckout(
  order: Order | undefined,
  query: { invoice_payload: string; currency: string; total_amount: number },
): PreCheckoutVerdict {
  if (!order || order.id !== query.invoice_payload) {
    return { ok: false, error: "Расклад не найден. Начните заново: /start" };
  }
  if (order.status === "paid") {
    return { ok: false, error: "Этот расклад уже оплачен" };
  }
  if (order.status === "refunded") {
    return { ok: false, error: "Оплата этого расклада уже возвращена" };
  }
  if (query.currency !== CURRENCY) {
    return { ok: false, error: "Оплата принимается только звёздами Telegram" };
  }
  if (query.total_amount !== order.stars) {
    return { ok: false, error: "Сумма не совпадает с ценой расклада. Начните заново: /start" };
  }
  return { ok: true };
}

export type RefundResult = { ok: true } | { ok: false; error: string };

/** Возвращает звёзды за заказ. */
export async function refundOrder(
  api: Api,
  chatId: number,
  order: Order,
): Promise<RefundResult> {
  if (order.status === "refunded") return { ok: true };
  if (!order.chargeId) return { ok: false, error: "не найден номер платежа" };
  try {
    await api.refundStarPayment(chatId, order.chargeId);
    return { ok: true };
  } catch (err) {
    if (err instanceof GrammyError) {
      console.warn(`[bot] Возврат не прошёл: ${err.description}`);
      return { ok: false, error: err.description };
    }
    return { ok: false, error: (err as Error).message };
  }
}

// Память процесса о платежах Robokassa: подтверждённые уведомления и список возвратов.
//
// Базы данных нет, поэтому всё живёт в памяти и теряется при перезапуске. Для первого запуска это приемлемо:
// Result URL наполняет кэш, Success URL и «Проверить оплату» его читают, а в боевом режиме есть резервная
// проверка через OpStateExt. Список возвратов не даёт открыть трактовку повторно, пока сервер работает.
//
// Записи чистятся сами: подтверждение хранится час, возврат — 30 дней. Размер ограничен, чтобы память
// не росла бесконечно.

import type { PayMethod } from "./methods";

/** Час: столько живёт запись об уведомлении. */
const PAID_TTL_MS = 60 * 60 * 1000;
/** 30 дней: столько помним возврат. */
const REFUND_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RECORDS = 5000;

export interface PaidRecord {
  /** сумма из уведомления */
  amount: number;
  method: PayMethod;
  at: number;
}

interface RefundRecord {
  at: number;
}

const paid = new Map<string, PaidRecord>();
const refunded = new Map<string, RefundRecord>();

function cleanup(now: number): void {
  for (const [inv, record] of paid) {
    if (now - record.at > PAID_TTL_MS) paid.delete(inv);
  }
  for (const [inv, record] of refunded) {
    if (now - record.at > REFUND_TTL_MS) refunded.delete(inv);
  }
  // на случай очень большого потока: сначала убираем самые старые
  while (paid.size > MAX_RECORDS) {
    const oldest = paid.keys().next().value;
    if (oldest === undefined) break;
    paid.delete(oldest);
  }
  while (refunded.size > MAX_RECORDS) {
    const oldest = refunded.keys().next().value;
    if (oldest === undefined) break;
    refunded.delete(oldest);
  }
}

/** Запоминает подтверждённое уведомление. Повторное уведомление просто обновляет запись. */
export function rememberPaid(invId: string, record: Omit<PaidRecord, "at">): void {
  const now = Date.now();
  cleanup(now);
  paid.set(invId, { ...record, at: now });
}

export function paidRecord(invId: string): PaidRecord | null {
  const now = Date.now();
  cleanup(now);
  return paid.get(invId) ?? null;
}

/** Отмечает платёж возвращённым. */
export function markRefunded(invId: string): void {
  const now = Date.now();
  cleanup(now);
  refunded.set(invId, { at: now });
}

export function isRefunded(invId: string): boolean {
  const now = Date.now();
  cleanup(now);
  return refunded.has(invId);
}

/** Только для тестов: очистить память между проверками. */
export function resetStateForTests(): void {
  paid.clear();
  refunded.clear();
}

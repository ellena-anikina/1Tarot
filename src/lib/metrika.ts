// Цели Яндекс Метрики для воронки «визит → подсказка → оплата» (docs/marketing-plan.md).
// Одноимённые цели заводятся в Метрике: «Цели» → «JavaScript-событие».

import { YANDEX_METRIKA_ID } from "@/config/site";

/** Что сайт отправляет в Метрику как достигнутую цель. */
export type MetrikaGoal = "free_reading" | "paid_reading";

/**
 * Отправляет цель в Метрику. Без счётчика (локально) или пока tag.js не загрузился,
 * молча ничего не делает — ошибка аналитики не должна ломать расклад.
 */
export function reachGoal(goal: MetrikaGoal) {
  const id = Number(YANDEX_METRIKA_ID);
  if (!Number.isInteger(id) || id <= 0) return;
  const ym = (window as Window & { ym?: (id: number, command: string, goal: string) => void }).ym;
  ym?.(id, "reachGoal", goal);
}

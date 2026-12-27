// Цель Яндекс Метрики: посетитель получил трактовку. Все расклады бесплатны.
// Одноимённая цель заводится в Метрике: «Цели» → «JavaScript-событие».

import type { SpreadId } from "@/data/spreads";
import { YANDEX_METRIKA_ID } from "@/config/site";

/** Что сайт отправляет в Метрику как достигнутую цель. */
export type MetrikaGoal = "free_reading";

/**
 * Параметры события, которые уходят в Метрику вместе с целью: отчёт «Параметры событий»
 * разложит достижения по ним.
 */
export interface MetrikaParams {
  /** Какой расклад выбрали. */
  spread?: SpreadId;
}

/**
 * Отправляет цель в Метрику. Без счётчика (локально) или пока tag.js не загрузился,
 * молча ничего не делает — ошибка аналитики не должна ломать расклад.
 */
export function reachGoal(goal: MetrikaGoal, params?: MetrikaParams) {
  const id = Number(YANDEX_METRIKA_ID);
  if (!Number.isInteger(id) || id <= 0) return;
  const ym = (window as Window & { ym?: (id: number, ...args: unknown[]) => void }).ym;
  if (!ym) return;
  if (params) ym(id, "reachGoal", goal, params);
  else ym(id, "reachGoal", goal);
}

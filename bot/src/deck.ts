// Колода для бота. Перемешивание — тот же алгоритм, что на сайте (src/lib/deck.ts):
// криптостойкий генератор, тасование Фишера–Йетса и заданная вероятность перевёрнутой карты.

import path from "node:path";
import { shuffleDeck } from "@/lib/deck";
import { CARDS } from "@/data/cards";
import { SPREADS, type SpreadId } from "@/data/spreads";
import type { DrawnCard } from "@/data/types";
import { CARDS_DIR } from "./paths";

/** Сколько карт в раскладе. */
export const cardsInSpread = (spreadId: SpreadId): number => SPREADS[spreadId].positions.length;

/** Тянем карты без повторов: перемешиваем всю колоду и берём первые. */
export function drawCards(spreadId: SpreadId): DrawnCard[] {
  return shuffleDeck().slice(0, cardsInSpread(spreadId));
}

export const cardById = (id: number) => CARDS[id];

export const cardName = (id: number): string => CARDS[id].name;

/** Файл картинки карты (JPG — «Фото» в Telegram принимает только JPG и PNG). */
export const cardImage = (id: number): string => path.join(CARDS_DIR, `${CARDS[id].slug}.jpg`);

/** Ключ кеша file_id в Telegram: одна и та же картинка отправляется один раз. */
export const cardFileKey = (id: number): string => `card:${CARDS[id].slug}`;

/** «1 · Суть ситуации — Тройка Мечей (перевёрнутая)» — подпись под фото в альбоме. */
export function cardCaption(index: number, card: DrawnCard, spreadId: SpreadId): string {
  const position = SPREADS[spreadId].positions[index];
  const name = CARDS[card.id].name;
  return `${index + 1} · ${position.title} — ${name}${card.reversed ? " (перевёрнутая)" : ""}`;
}

/** «Тройка Мечей (перевёрнутая)» — для текста без позиции. */
export function cardTitle(card: DrawnCard): string {
  return `${CARDS[card.id].name}${card.reversed ? " (перевёрнутая)" : ""}`;
}

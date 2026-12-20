// Автотесты выбора карты в веере: карта под точкой определяется по её настоящей форме,
// а не по проекции на дугу, поэтому клик по краешку выбирает именно эту карту.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildFanCards,
  fanCardAtPoint,
  fanGeometry,
  type FanCard,
  type FanGeometry,
} from "../../src/lib/fan-geometry.ts";

const TOTAL = 78;
const EMPTY = new Set<number>();

/** Точка в координатах веера: смещение (lx, ly) в локальных осях карты с её поворотом. */
function pointOnCard(card: FanCard, geo: FanGeometry, lx: number, ly: number) {
  const rad = (card.deg * Math.PI) / 180;
  return {
    x: card.left + geo.cw / 2 + lx * Math.cos(rad) - ly * Math.sin(rad),
    y: card.top + geo.ch / 2 + lx * Math.sin(rad) + ly * Math.cos(rad),
  };
}

test("клик по видимому краешку карты выбирает именно её", () => {
  for (const width of [360, 1000]) {
    const geo = fanGeometry(width);
    const cards = buildFanCards(geo, TOTAL);
    for (const card of cards) {
      const p = pointOnCard(card, geo, -geo.cw / 2 + 0.5, 0);
      assert.equal(fanCardAtPoint(cards, geo, p.x, p.y, EMPTY), card.i, `ширина ${width}, карта ${card.i}`);
    }
  }
});

test("в перекрытии выбирается верхняя карта, а выбранные карты пропускаются", () => {
  const geo = fanGeometry(1000);
  const cards = buildFanCards(geo, TOTAL);
  const center = pointOnCard(cards[39], geo, 0, 0);
  // центр 40-й карты закрыт картами правее неё — сверху лежит 42-я (индекс 41)
  assert.equal(fanCardAtPoint(cards, geo, center.x, center.y, EMPTY), 41);

  const sliver = pointOnCard(cards[40], geo, -geo.cw / 2 + 0.5, 0);
  assert.equal(fanCardAtPoint(cards, geo, sliver.x, sliver.y, new Set([40])), 39);
});

test("форма карты учитывает поворот", () => {
  const geo: FanGeometry = { W: 120, cw: 10, ch: 20, R: 0, thetaMax: 0, lift: 0, height: 20 };
  const cards: FanCard[] = [
    { i: 0, deg: 0, left: 44, top: 0 },
    { i: 1, deg: 90, left: 30, top: 0 },
  ];
  // (43, 10) — в выступающей части повёрнутой на 90° карты 1, но вне её невращённого прямоугольника
  assert.equal(fanCardAtPoint(cards, geo, 43, 10, EMPTY), 1);
  // точка мимо всех карт — ближайшая свободная
  assert.equal(fanCardAtPoint(cards, geo, 100, 10, EMPTY), 0);
  assert.equal(fanCardAtPoint(cards, geo, 100, 10, new Set([0, 1])), null);
});

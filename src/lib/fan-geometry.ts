// Геометрия веера карт и определение карты под точкой.
// Карты в веере повёрнуты и перекрывают друг друга: выше лежит карта с большим индексом.
// Поэтому выбор идёт по настоящей форме карты (повёрнутому прямоугольнику), а не по проекции на дугу.

export interface FanGeometry {
  W: number;
  cw: number;
  ch: number;
  R: number;
  thetaMax: number;
  lift: number;
  height: number;
}

export interface FanCard {
  i: number;
  deg: number;
  left: number;
  top: number;
}

export function fanGeometry(width: number): FanGeometry {
  const W = Math.max(width, 280);
  const cw = Math.round(Math.min(72, Math.max(46, W * 0.074)));
  const ch = cw * 1.715;
  const R = W * (W < 640 ? 1 : 0.86);
  const half = W / 2 - cw / 2 - 8;
  const thetaMax = Math.asin(Math.min(0.97, half / R));
  const lift = Math.round(ch * 0.22) + 6;
  const sag = R * (1 - Math.cos(thetaMax));
  return { W, cw, ch, R, thetaMax, lift, height: Math.ceil(ch + sag + lift + 10) };
}

export function buildFanCards(geo: FanGeometry, total: number): FanCard[] {
  return Array.from({ length: total }, (_, i) => {
    const theta = total === 1 ? 0 : -geo.thetaMax + (2 * geo.thetaMax * i) / (total - 1);
    return {
      i,
      deg: (theta * 180) / Math.PI,
      left: geo.W / 2 + geo.R * Math.sin(theta) - geo.cw / 2,
      top: geo.lift + geo.R * (1 - Math.cos(theta)),
    };
  });
}

/** Расстояние от точки до карты в её собственных осях (0 — точка внутри карты). */
function distanceToCard(card: FanCard, geo: FanGeometry, x: number, y: number): number {
  const dx = x - (card.left + geo.cw / 2);
  const dy = y - (card.top + geo.ch / 2);
  const rad = (-card.deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const ox = Math.max(0, Math.abs(lx) - geo.cw / 2);
  const oy = Math.max(0, Math.abs(ly) - geo.ch / 2);
  return Math.hypot(ox, oy);
}

/**
 * Индекс свободной карты под точкой в координатах веера.
 * Сначала ищет сверху вниз (от больших индексов к меньшим) карту, в которую реально попала точка;
 * если точка мимо карт — возвращает ближайшую свободную, чтобы промах пальцем рядом с веером не был «мёртвым».
 */
export function fanCardAtPoint(
  cards: FanCard[],
  geo: FanGeometry,
  x: number,
  y: number,
  taken: ReadonlySet<number>
): number | null {
  let nearest: number | null = null;
  let nearestDist = Infinity;
  for (let k = cards.length - 1; k >= 0; k--) {
    const card = cards[k];
    if (taken.has(card.i)) continue;
    const dist = distanceToCard(card, geo, x, y);
    if (dist === 0) return card.i;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = card.i;
    }
  }
  return nearest;
}

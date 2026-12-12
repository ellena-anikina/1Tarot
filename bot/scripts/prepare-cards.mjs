// Готовит картинки карт для Telegram: бот отправляет фото в JPG, потому что «Фото» в Telegram
// принимает только JPG и PNG, а на сайте карты лежат в WebP.
//
//   npm run bot:cards
//
// Исходники — public/cards/640 (крупные сканы колоды). Результат — bot/assets/cards/<slug>.jpg
// и рубашка bot/assets/card-back.jpg. Запускать нужно только при замене сканов: готовые файлы
// лежат в репозитории, боту при работе sharp не нужен.

import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const SRC = path.join(ROOT, "public", "cards", "640");
const BACK_SRC = path.join(ROOT, "public", "card-back.svg");
const OUT = path.join(ROOT, "bot", "assets", "cards");
const WIDTH = 360;

const deck = JSON.parse(await readFile(path.join(ROOT, "src", "data", "deck.json"), "utf8"));
await mkdir(OUT, { recursive: true });

let done = 0;
let bytes = 0;
for (const card of deck) {
  const jpg = await sharp(path.join(SRC, `${card.slug}.webp`))
    .resize({ width: WIDTH, withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
  await sharp(jpg).toFile(path.join(OUT, `${card.slug}.jpg`));
  done += 1;
  bytes += jpg.length;
}

const back = await sharp(BACK_SRC, { density: 300 })
  .resize({ width: WIDTH })
  .flatten({ background: "#1d2433" })
  .jpeg({ quality: 82, mozjpeg: true })
  .toFile(path.join(ROOT, "bot", "assets", "card-back.jpg"));

console.log(`Готово: ${done} карт и рубашка → bot/assets/cards`);
console.log(`Средний размер карты: ${Math.round(bytes / done / 1024)} КБ, рубашка: ${Math.round(back.size / 1024)} КБ`);

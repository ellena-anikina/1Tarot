// Готовит оформление для Telegram-бота в едином стиле сайта («Светлая бумага»):
//   bot/assets/avatar.png          — 512×512, аватарка для /setuserpic в @BotFather
//   bot/assets/description-pic.png — 640×360, обложка «Что умеет этот бот?» для /setdescriptionpic
//   bot/assets/welcome.jpg         — 1200×675 (16:9), приветственная обложка для /start в чате
//
//   npm run bot:branding
//
// Использует sharp и сканы колоды из public/cards/640. Готовые файлы лежат в репозитории,
// боту при работе sharp не нужен.

import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const CARDS_SRC = path.join(ROOT, "public", "cards", "640");
const BACK_SRC = path.join(ROOT, "public", "card-back.svg");
const OUT = path.join(ROOT, "bot", "assets");

async function framedCard(slug, name, width) {
  const pad = Math.round(width * 0.046);
  const line = Math.max(1, Math.round(width * 0.01));
  const innerW = width - pad * 2 - line * 2;
  const artH = Math.round((innerW * 1054) / 640);
  const capH = Math.round(width * 0.13);
  const cardH = pad * 2 + line * 3 + artH + capH;
  const rx = Math.round(width * 0.046);
  const fontSize = (width * 0.056).toFixed(1);
  const letterSpacing = (width * 0.007).toFixed(1);

  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${cardH}">
    <rect width="${width}" height="${cardH}" rx="${rx}" fill="#efe6d2"/>
    <rect x="${pad}" y="${pad}" width="${width - pad * 2}" height="${cardH - pad * 2}" fill="#1b1712"/>
    <rect x="${pad + line}" y="${pad + line * 2 + artH}" width="${innerW}" height="${capH}" fill="#e3d9c5"/>
    <text x="${width / 2}" y="${pad + line * 2 + artH + capH * 0.67}" font-family="Georgia, 'Times New Roman', serif"
      font-size="${fontSize}" letter-spacing="${letterSpacing}" fill="#1b1712" text-anchor="middle">${name.toUpperCase()}</text>
  </svg>`);

  const art = await sharp(path.join(CARDS_SRC, `${slug}.webp`)).resize(innerW, artH).toBuffer();
  return sharp(frame)
    .composite([{ input: art, left: pad + line, top: pad + line }])
    .png()
    .toBuffer();
}

async function framedBack(width) {
  const height = Math.round((width * 10) / 6);
  const rx = Math.round(width * 0.046);
  const raw = await sharp(BACK_SRC, { density: 300 }).resize(width, height).png().toBuffer();
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="${width}" height="${height}" rx="${rx}" fill="#fff"/>
    </svg>`,
  );
  return sharp(raw)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

const tilt = async (buf, deg) =>
  sharp(buf).rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();

async function addShadow(buf, { pad = 28, dy = 12, blur = 12, alpha = 0.28 } = {}) {
  const meta = await sharp(buf).metadata();
  const mask = await sharp(buf).extractChannel("alpha").toBuffer();
  const black = await sharp({
    create: { width: meta.width, height: meta.height, channels: 3, background: "#1b1c2e" },
  })
    .joinChannel(mask)
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: meta.width + pad * 2,
      height: meta.height + pad * 2,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: await sharp(black).ensureAlpha(alpha).png().toBuffer(), left: pad, top: pad + dy }])
    .blur(blur)
    .composite([{ input: buf, left: pad, top: pad }])
    .png()
    .toBuffer();
}

/** 1. Аватарка бота 512×512 (круглая маска Telegram: светлая бумага + рубашка и «Звезда»). */
async function buildAvatar() {
  const size = 512;
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <defs>
      <radialGradient id="paper" cx="50%" cy="28%" r="75%">
        <stop offset="0" stop-color="#fcfbf8"/>
        <stop offset="0.62" stop-color="#f2efe7"/>
        <stop offset="1" stop-color="#e3ded2"/>
      </radialGradient>
    </defs>
    <rect width="${size}" height="${size}" fill="url(#paper)"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="224" fill="none" stroke="#c9951f" stroke-opacity="0.34" stroke-width="2.5"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="214" fill="none" stroke="#1b1c2e" stroke-opacity="0.08" stroke-width="1.2"/>
  </svg>`);

  const cardW = 190;
  const [backRaw, starRaw] = await Promise.all([framedBack(cardW), framedCard("zvezda", "Звезда", cardW)]);
  const [backCard, starCard] = await Promise.all([
    addShadow(await tilt(backRaw, -10), { pad: 28, dy: 12, blur: 13, alpha: 0.28 }),
    addShadow(await tilt(starRaw, 7), { pad: 28, dy: 14, blur: 14, alpha: 0.3 }),
  ]);

  const bm = await sharp(backCard).metadata();
  const sm = await sharp(starCard).metadata();

  const outPath = path.join(OUT, "avatar.png");
  await sharp(bg)
    .composite([
      { input: backCard, left: Math.round(size / 2 - bm.width * 0.68), top: Math.round((size - bm.height) / 2 + 4) },
      { input: starCard, left: Math.round(size / 2 - sm.width * 0.3), top: Math.round((size - sm.height) / 2 - 4) },
    ])
    .png({ compressionLevel: 9 })
    .toFile(outPath);

  console.log("Готово: bot/assets/avatar.png (512×512)");
}

/** 2. Горизонтальный баннер в стиле public/og.png (для welcome.jpg и description-pic.png). */
async function buildBanner({ width, height, outFile, format }) {
  const scale = width / 1200;
  const cardW = Math.round(196 * scale);
  const titleSize = Math.round(52 * scale);
  const subSize = Math.round(25 * scale);
  const titleY = Math.round(542 * scale);
  const lineY = Math.round(564 * scale);
  const subY = Math.round(608 * scale);
  const lineW = Math.round(58 * scale);
  const lineH = Math.max(1, Math.round(2.5 * scale));

  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <radialGradient id="g" cx="50%" cy="18%" r="85%">
        <stop offset="0" stop-color="#fbfaf7"/>
        <stop offset="0.55" stop-color="#f1f0ec"/>
        <stop offset="1" stop-color="#e5e3dc"/>
      </radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <text x="${width / 2}" y="${titleY}" font-family="Georgia, 'Times New Roman', serif" font-size="${titleSize}"
      fill="#1b1c2e" text-anchor="middle">Нежное Таро</text>
    <rect x="${Math.round(width / 2 - lineW / 2)}" y="${lineY}" width="${lineW}" height="${lineH}" fill="#c9951f"/>
    <text x="${width / 2}" y="${subY}" font-family="Georgia, 'Times New Roman', serif" font-size="${subSize}"
      fill="#4b4d63" text-anchor="middle">Расклады для размышлений · карта дня бесплатно</text>
  </svg>`);

  const shadowOpts = {
    pad: Math.round(28 * scale),
    dy: Math.round(12 * scale),
    blur: Math.max(4, Math.round(12 * scale)),
    alpha: 0.28,
  };

  const [moon, star, sun] = await Promise.all([
    framedCard("luna", "Луна", cardW),
    framedCard("zvezda", "Звезда", cardW),
    framedCard("solntse", "Солнце", cardW),
  ]);
  const [left, right, center] = await Promise.all([
    addShadow(await tilt(moon, -10), shadowOpts),
    addShadow(await tilt(sun, 10), shadowOpts),
    addShadow(star, shadowOpts),
  ]);

  const lm = await sharp(left).metadata();
  const cm = await sharp(center).metadata();

  const pipeline = sharp(bg).composite([
    {
      input: left,
      left: Math.round(width / 2 - cm.width / 2 - lm.width * 0.62),
      top: Math.round(62 * scale),
    },
    {
      input: right,
      left: Math.round(width / 2 + cm.width / 2 - lm.width * 0.38),
      top: Math.round(62 * scale),
    },
    {
      input: center,
      left: Math.round(width / 2 - cm.width / 2),
      top: Math.round(30 * scale),
    },
  ]);

  const outPath = path.join(OUT, outFile);
  if (format === "jpg") {
    await pipeline.jpeg({ quality: 86, mozjpeg: true }).toFile(outPath);
  } else {
    await pipeline.png({ compressionLevel: 9 }).toFile(outPath);
  }
  console.log(`Готово: bot/assets/${outFile} (${width}×${height})`);
}

await buildAvatar();
await buildBanner({ width: 640, height: 360, outFile: "description-pic.png", format: "png" });
await buildBanner({ width: 1200, height: 675, outFile: "welcome.jpg", format: "jpg" });

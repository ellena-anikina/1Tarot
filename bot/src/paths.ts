// Пути бота. Считаются от каталога, где лежит собранный файл (bot/dist), поэтому бота
// можно запускать из любого каталога: данные всегда окажутся рядом с bot/, а не в текущей папке.

import path from "node:path";

export const BOT_DIR = path.resolve(__dirname, "..");
export const REPO_ROOT = path.resolve(BOT_DIR, "..");
export const ASSETS_DIR = path.join(BOT_DIR, "assets");
export const CARDS_DIR = path.join(ASSETS_DIR, "cards");
export const CARD_BACK = path.join(ASSETS_DIR, "card-back.jpg");
export const WELCOME_IMAGE = path.join(ASSETS_DIR, "welcome.jpg");
export const DATA_DIR = path.join(BOT_DIR, "data");

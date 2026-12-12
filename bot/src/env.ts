// Настройки окружения. Бот читает те же ключи ИИ, что и сайт, поэтому отдельный файл нужен,
// только если бот должен работать на других моделях. Порядок: уже заданные переменные процесса →
// bot/.env → .env.local сайта → variables.env (выгрузка настроек для хостинга). Что задано раньше,
// то и главнее — как в Next.js.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BOT_DIR, REPO_ROOT } from "./paths";

const FILES = [
  path.join(BOT_DIR, ".env"),
  path.join(REPO_ROOT, ".env.local"),
  path.join(REPO_ROOT, "variables.env"),
];

/** Разбирает файл в формате KEY=VALUE: комментарии, кавычки и « #» после значения учитываются. */
function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  // Блокнот Windows может сохранить файл с меткой BOM — иначе первая строка «TELEGRAM_BOT_TOKEN» не прочитается.
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else {
      const hash = value.indexOf(" #");
      if (hash >= 0) value = value.slice(0, hash).trimEnd();
    }
    out[key] = value;
  }
  return out;
}

/** Подставляет настройки из файлов в процесс. Возвращает имена прочитанных файлов — для журнала запуска. */
export function loadEnv(): string[] {
  const loaded: string[] = [];
  for (const file of FILES) {
    if (!existsSync(file)) continue;
    let used = 0;
    let values: Record<string, string>;
    try {
      values = parseEnvFile(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    for (const [key, value] of Object.entries(values)) {
      if (value && !process.env[key]) {
        process.env[key] = value;
        used += 1;
      }
    }
    if (used) loaded.push(file);
  }
  return loaded;
}

/** Токен бота из @BotFather. */
export const botToken = (): string => (process.env.TELEGRAM_BOT_TOKEN ?? process.env.BOT_TOKEN ?? "").trim();

/** Юзернейм бота без «@» — для ссылок «поделиться» и подсказок. */
export const botUsername = (): string => (process.env.BOT_USERNAME ?? "").trim().replace(/^@/, "");

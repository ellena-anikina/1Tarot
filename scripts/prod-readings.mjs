// Просмотр технического журнала раскладов из S3 (production).
// Печатает JSON-строки в stdout — как logs/readings.jsonl, но только техданные без вопросов и ответов.
//
// Запуск:
//   npm run readings:prod                         — последние 50 записей
//   npm run readings:prod -- --limit 20           — последние 20
//   npm run readings:prod -- --date 2026-12-18    — за конкретный день
//   npm run readings:prod -- --since 2026-12-18   — начиная с даты
//   npm run readings:prod -- --outcome error,demo — только нужные итоги
//
// Ключи берутся из переменных окружения, а если их там нет — из variables.env и .env.local.
// Если публичный endpoint `s3.twcstorage.ru` не отвечает из локальной сети, скрипт
// повторяет чтение через внутренний endpoint панели Timeweb `https://panel.s3.twcstorage.ru`
// (им же пользуется веб-интерфейс хранилища).

import { existsSync, readFileSync } from "node:fs";
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

const FALLBACK_ENDPOINT = "https://panel.s3.twcstorage.ru";

const WANTED = [
  "READINGS_S3_ENDPOINT",
  "READINGS_S3_REGION",
  "READINGS_S3_BUCKET",
  "READINGS_S3_ACCESS_KEY",
  "READINGS_S3_SECRET_KEY",
];

function loadEnvFiles() {
  for (const file of ["variables.env", ".env.local"]) {
    if (!existsSync(file)) continue;
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
      if (!match || !WANTED.includes(match[1])) continue;
      if (process.env[match[1]]) continue;
      let value = match[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  }
}

function parseArgs(argv) {
  const opts = { limit: 50, date: null, since: null, outcomes: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (!next) throw new Error(`Не указано значение для ${arg}`);
      return next;
    };
    if (arg === "--limit") {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 0) throw new Error("--limit принимает целое число ≥ 0");
      opts.limit = n;
    } else if (arg === "--date") {
      const d = value();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("--date принимает дату ГГГГ-ММ-ДД");
      opts.date = d;
    } else if (arg === "--since") {
      const d = value();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("--since принимает дату ГГГГ-ММ-ДД");
      opts.since = d;
    } else if (arg === "--outcome") {
      opts.outcomes = new Set(value().split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`Неизвестный параметр: ${arg}`);
    }
  }
  return opts;
}

function usage() {
  console.log(`Просмотр технического журнала раскладов из S3.

  node scripts/prod-readings.mjs [--limit N] [--date ГГГГ-ММ-ДД] [--since ГГГГ-ММ-ДД] [--outcome a,b]

Записи печатаются по одной JSON-строке в stdout, от старых к новым.
--limit 0 — все найденные записи.`);
}

function config() {
  const endpoint = (process.env.READINGS_S3_ENDPOINT || "https://s3.twcstorage.ru").trim().replace(/\/+$/, "");
  const region = (process.env.READINGS_S3_REGION || "ru-1").trim();
  const bucket = (process.env.READINGS_S3_BUCKET || "").trim();
  const accessKeyId = (process.env.READINGS_S3_ACCESS_KEY || "").trim();
  const secretAccessKey = (process.env.READINGS_S3_SECRET_KEY || "").trim();
  const missing = [
    !bucket && "READINGS_S3_BUCKET",
    !accessKeyId && "READINGS_S3_ACCESS_KEY",
    !secretAccessKey && "READINGS_S3_SECRET_KEY",
  ].filter(Boolean);
  if (missing.length) throw new Error(`Не настроены переменные: ${missing.join(", ")}`);
  return { endpoint, region, bucket, accessKeyId, secretAccessKey };
}

function makeClient(cfg, endpoint) {
  return new S3Client({
    endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

function isConnectionError(err) {
  const code = err?.code || err?.name || err?.cause?.code || "";
  const message = err instanceof Error ? err.message : String(err);
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|timed? ?out/i.test(
    `${code} ${message}`,
  );
}

async function readEntries(client, cfg, opts) {
  const prefix = opts.date ? `readings/${opts.date}/` : "readings/";
  const keys = [];
  let token;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: cfg.bucket,
        Prefix: prefix,
        MaxKeys: 1000,
        ContinuationToken: token,
      }),
    );
    for (const item of page.Contents ?? []) {
      if (item.Key && item.Key.endsWith(".json")) keys.push(item.Key);
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  keys.sort();

  const candidates = opts.since
    ? keys.filter((key) => {
        const day = /^readings\/(\d{4}-\d{2}-\d{2})\//.exec(key)?.[1];
        return !!day && day >= opts.since;
      })
    : keys;

  const selected = [];
  for (let i = candidates.length - 1; i >= 0; i--) {
    if (opts.limit > 0 && selected.length >= opts.limit) break;
    const response = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: candidates[i] }));
    if (!response.Body) continue;
    const bytes = await response.Body.transformToByteArray();
    const entry = JSON.parse(Buffer.from(bytes).toString("utf8"));
    if (opts.outcomes && !opts.outcomes.has(entry.outcome)) continue;
    selected.push(entry);
  }
  selected.reverse();
  return selected;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return;
  }
  loadEnvFiles();
  const cfg = config();
  let client = makeClient(cfg, cfg.endpoint);
  let entries;
  try {
    entries = await readEntries(client, cfg, opts);
  } catch (err) {
    const endpointHost = new URL(cfg.endpoint).host;
    const canFallback =
      endpointHost !== new URL(FALLBACK_ENDPOINT).host && isConnectionError(err);
    if (!canFallback) throw err;
    client.destroy();
    console.error(
      `[readings:prod] ${cfg.endpoint} не отвечает (${err instanceof Error ? err.message : String(err)}), пробую ${FALLBACK_ENDPOINT}`,
    );
    client = makeClient(cfg, FALLBACK_ENDPOINT);
    entries = await readEntries(client, cfg, opts);
  } finally {
    client.destroy();
  }
  for (const entry of entries) console.log(JSON.stringify(entry));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

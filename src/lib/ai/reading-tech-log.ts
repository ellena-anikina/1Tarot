// Технический журнал раскладов на хостинге: по короткой записи на каждый расклад без вопроса,
// карт и текста ответа. Пишется в приватный S3 Timeweb (бакет READINGS_S3_BUCKET) только в production.
// Ошибка записи в S3 не ломает расклад — только предупреждение в лог сервера.

import { createHash, randomUUID } from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { ReadingRequest } from "@/lib/reading-protocol";
import type { AttemptCost } from "./cost";
import type { LoggedAttempt } from "./reading-log";

export interface TotalCost {
  currency: "RUB";
  /** сумма оценок по всем попыткам расклада */
  amount: number;
  estimated: true;
}

export type TechLogMode = "ai" | "demo" | "limited";
export type TechLogOutcome = "ai" | "backup" | "interrupted" | "demo" | "limited" | "aborted" | "error";

export interface TechLogEntry {
  /** версия формата записи */
  v: 1;
  /** случайный ID расклада */
  id: string;
  /** время приёма запроса, ISO UTC */
  at: string;
  /** ID расклада (spreadId), без вопроса и карт */
  spread: string;
  mode: TechLogMode;
  outcome: TechLogOutcome;
  paid: boolean;
  testAccess: boolean;
  /** сколько шло обслуживание от приёма запроса до конца потока, мс */
  durationMs: number;
  /** отпечаток системной инструкции — только в режиме ИИ */
  prompt?: string;
  attempts: LoggedAttempt[];
  /** суммарная оценка стоимости расклада по попыткам (если тариф известен) */
  cost?: TotalCost;
  /** непредвиденная ошибка сервера */
  error?: string;
}

export function newTechLog(
  req: Pick<ReadingRequest, "spreadId">,
  opts: { mode: TechLogMode; paid: boolean; testAccess: boolean; startedAt: number },
): TechLogEntry {
  return {
    v: 1,
    id: randomUUID(),
    at: new Date(opts.startedAt).toISOString(),
    spread: req.spreadId,
    mode: opts.mode,
    outcome: opts.mode === "ai" ? "aborted" : opts.mode,
    paid: opts.paid,
    testAccess: opts.testAccess,
    durationMs: 0,
    attempts: [],
  };
}

/** Короткий отпечаток инструкции для модели (вопрос и карты в него не входят). */
export function promptFingerprint(system: string): string {
  return createHash("sha256").update(system).digest("hex").slice(0, 8);
}

const MAX_ERROR = 500;

/** Обрезает длинный текст ошибки, чтобы запись не разрослась. */
export function clipError(text: string | undefined, max = MAX_ERROR): string | undefined {
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Ключ объекта в бакете: readings/ГГГГ-ММ-ДД/ЧЧ-ММ-СС-МССZ-<id>.json — сортируется по времени. */
export function techLogKey(entry: Pick<TechLogEntry, "at" | "id">): string {
  const [date, time = "00:00:00.000Z"] = entry.at.split("T");
  return `readings/${date}/${time.replace(/[:.]/g, "-")}-${entry.id}.json`;
}

interface TechLogConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

const env = (name: string) => (process.env[name] ?? "").trim();
let warnedMissing = false;
let client: S3Client | null = null;
let clientFingerprint = "";

function techLogConfig(): TechLogConfig | null {
  const endpoint = (env("READINGS_S3_ENDPOINT") || "https://s3.twcstorage.ru").replace(/\/+$/, "");
  const region = env("READINGS_S3_REGION") || "ru-1";
  const bucket = env("READINGS_S3_BUCKET");
  const accessKey = env("READINGS_S3_ACCESS_KEY");
  const secretKey = env("READINGS_S3_SECRET_KEY");
  const missing = [
    !bucket && "READINGS_S3_BUCKET",
    !accessKey && "READINGS_S3_ACCESS_KEY",
    !secretKey && "READINGS_S3_SECRET_KEY",
  ].filter(Boolean) as string[];
  if (missing.length > 0) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.warn(`[reading] Технический журнал в S3 не настроен: не заполнены ${missing.join(", ")}`);
    }
    return null;
  }
  return { endpoint, region, bucket, accessKey, secretKey };
}

function s3Client(cfg: TechLogConfig): S3Client {
  const fingerprint = `${cfg.endpoint}|${cfg.region}|${cfg.bucket}|${cfg.accessKey}`;
  if (client && clientFingerprint === fingerprint) return client;
  client?.destroy();
  client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
    // Timeweb S3 не любит лишние контрольные суммы у объектов (так же настроена их панель).
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  clientFingerprint = fingerprint;
  return client;
}

/** Суммарная оценка расклада по уже посчитанным попыткам (только если все они в одной валюте). */
export function totalAttemptCost(attempts: Array<{ cost?: AttemptCost }>): TotalCost | undefined {
  const costs = attempts.map((attempt) => attempt.cost).filter((cost): cost is AttemptCost => !!cost);
  if (costs.length === 0) return undefined;
  const currencies = new Set(costs.map((cost) => cost.currency));
  if (currencies.size !== 1) return undefined;
  const amount = costs.reduce((sum, cost) => sum + cost.amount, 0);
  return {
    currency: costs[0].currency,
    amount: Math.round(amount * 10000) / 10000,
    estimated: true,
  };
}

export function serializeTechLog(entry: TechLogEntry): TechLogEntry {
  const result: TechLogEntry = {
    ...entry,
    attempts: entry.attempts.map((attempt) => ({
      ...attempt,
      why: clipError(attempt.why),
      error: clipError(attempt.error),
    })),
    error: clipError(entry.error),
  };
  const cost = totalAttemptCost(entry.attempts);
  if (cost) result.cost = cost;
  else delete result.cost;
  return result;
}

function errorText(err: unknown): string {
  if (err instanceof Error) {
    const cause = err.cause instanceof Error ? ` ← ${err.cause.message}` : "";
    return clipError(`${err.message}${cause}`) ?? "ошибка";
  }
  return clipError(String(err)) ?? "ошибка";
}

/** Дописать техническую запись в S3. Работает только в production; локально журнал остаётся в logs/readings.jsonl. */
export async function appendTechLog(entry: TechLogEntry): Promise<void> {
  if (process.env.NODE_ENV !== "production") return;
  const cfg = techLogConfig();
  if (!cfg) return;
  try {
    await s3Client(cfg).send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: techLogKey(entry),
        Body: `${JSON.stringify(serializeTechLog(entry))}\n`,
        ContentType: "application/json; charset=utf-8",
      }),
      { abortSignal: AbortSignal.timeout(5000) },
    );
  } catch (err) {
    console.warn(`[reading] Не удалось записать технический журнал в S3 (${entry.id}): ${errorText(err)}`);
  }
}

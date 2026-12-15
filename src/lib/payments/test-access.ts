import { createHmac, timingSafeEqual } from "node:crypto";
import { SITE } from "../../config/site.ts";

export const TEST_ACCESS_COOKIE = "tarot_test_access";
export const TEST_ACCESS_TTL_SECONDS = 7 * 24 * 60 * 60;

interface TestAccessPayload {
  kind: "test-access";
  exp: number;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function accessCode(): string | null {
  const code = process.env.TEST_ACCESS_CODE?.trim();
  return code || null;
}

function signingSecret(): string | null {
  const secret = process.env.PAYMENTS_SECRET || (process.env.NODE_ENV === "production" ? "" : "tarot-test-payments");
  const code = accessCode();
  return secret && code ? createHmac("sha256", secret).update(code).digest("base64url") : null;
}

export function testAccessCodeMatches(code: unknown): boolean {
  const expected = accessCode();
  return typeof code === "string" && expected !== null && safeEqual(code, expected);
}

export function testAccessRedirectUrl(requestUrl: string, production = process.env.NODE_ENV === "production"): string {
  return production ? `${SITE.url}/` : new URL("/", requestUrl).toString();
}

export function createTestAccessToken(now = Date.now()): string | null {
  const key = signingSecret();
  if (!key) return null;
  const body = Buffer.from(
    JSON.stringify({ kind: "test-access", exp: now + TEST_ACCESS_TTL_SECONDS * 1000 } satisfies TestAccessPayload),
  ).toString("base64url");
  const mac = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function validTestAccessToken(token: unknown, now = Date.now()): boolean {
  const key = signingSecret();
  if (!key || typeof token !== "string" || token.length > 2000) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [body, mac] = parts;
  const expected = createHmac("sha256", key).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<TestAccessPayload>;
    return payload.kind === "test-access" && typeof payload.exp === "number" && payload.exp > now;
  } catch {
    return false;
  }
}

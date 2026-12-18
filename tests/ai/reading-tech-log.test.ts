// Автотесты технического журнала раскладов: формат записи, ключ объекта и отсутствие личных данных.

import assert from "node:assert/strict";
import { test } from "node:test";
import { clipError, newTechLog, promptFingerprint, techLogKey } from "../../src/lib/ai/reading-tech-log.ts";

test("техническая запись содержит только техданные", () => {
  const entry = newTechLog(
    { spreadId: "three" },
    { mode: "ai", paid: true, testAccess: false, startedAt: Date.UTC(2026, 11, 18, 17, 5, 23, 123) },
  );
  assert.deepEqual(Object.keys(entry).sort(), [
    "at",
    "attempts",
    "durationMs",
    "id",
    "mode",
    "outcome",
    "paid",
    "spread",
    "testAccess",
    "v",
  ]);
  assert.equal(entry.v, 1);
  assert.equal(entry.at, "2026-12-18T17:05:23.123Z");
  assert.equal(entry.spread, "three");
  assert.equal(entry.mode, "ai");
  assert.equal(entry.outcome, "aborted");
  assert.equal(entry.paid, true);
  assert.equal(entry.testAccess, false);
  assert.deepEqual(entry.attempts, []);
  assert.doesNotMatch(JSON.stringify(entry), /question|answer|cards/i);
});

test("итог по умолчанию для демо и лимита", () => {
  const opts = { paid: false, testAccess: false, startedAt: Date.now() };
  assert.equal(newTechLog({ spreadId: "one" }, { ...opts, mode: "demo" }).outcome, "demo");
  assert.equal(newTechLog({ spreadId: "one" }, { ...opts, mode: "limited" }).outcome, "limited");
});

test("ключ объекта раскладывается по дате и сортируется по времени", () => {
  const first = techLogKey({ at: "2026-12-18T17:05:23.123Z", id: "abc" });
  const second = techLogKey({ at: "2026-12-18T17:05:24.000Z", id: "abc" });
  assert.equal(first, "readings/2026-12-18/17-05-23-123Z-abc.json");
  assert.ok(first < second);
});

test("отпечаток инструкции стабильный и короткий", () => {
  const hash = promptFingerprint("системная инструкция");
  assert.match(hash, /^[0-9a-f]{8}$/);
  assert.equal(hash, promptFingerprint("системная инструкция"));
  assert.notEqual(hash, promptFingerprint("другая инструкция"));
});

test("длинные ошибки обрезаются", () => {
  assert.equal(clipError(undefined), undefined);
  assert.equal(clipError("короткая"), "короткая");
  const clipped = clipError("x".repeat(800));
  assert.equal(clipped?.length, 501);
  assert.ok(clipped?.endsWith("…"));
});

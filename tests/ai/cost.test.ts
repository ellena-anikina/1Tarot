// Автотесты оценки стоимости попыток: тариф Tokenator, множители моделей и сумма по раскладу.

import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateAttemptCost } from "../../src/lib/ai/cost.ts";
import { newTechLog, serializeTechLog, totalAttemptCost } from "../../src/lib/ai/reading-tech-log.ts";

const PRICE_ENV = "TOKENATOR_RUB_PER_MILLION_UNITS";
const tokenator = { baseURL: "https://api.tokenator.top/v1", model: "deepseek-v4.1-flash-1214" };
const usage = { input: 2113, output: 3197, reasoning: 2843 };

function withPrice(value: string | undefined, run: () => void) {
  const saved = process.env[PRICE_ENV];
  if (value === undefined) delete process.env[PRICE_ENV];
  else process.env[PRICE_ENV] = value;
  try {
    run();
  } finally {
    if (saved === undefined) delete process.env[PRICE_ENV];
    else process.env[PRICE_ENV] = saved;
  }
}

test("оценка Tokenator по множителям 1214 и цене пакета", () => {
  withPrice(undefined, () => {
    const cost = estimateAttemptCost(tokenator, { usage, servedModel: "deepseek-v4.1-flash-1214" });
    assert.deepEqual(cost, {
      currency: "RUB",
      amount: 0.08,
      units: 3402.8,
      rate: "tokenator:0.4/0.8@23.5RUB/M",
      estimated: true,
    });
  });
});

test("старый алиас deepseek-v4.1-flash считается по своим множителям", () => {
  withPrice("23.5", () => {
    const cost = estimateAttemptCost({ ...tokenator, model: "deepseek-v4.1-flash" }, { usage });
    assert.equal(cost?.units, 5954.9);
    assert.equal(cost?.amount, 0.1399);
    assert.equal(cost?.rate, "tokenator:0.7/1.4@23.5RUB/M");
  });
});

test("цену миллиона токенов пакета можно переопределить переменной окружения", () => {
  withPrice("40", () => {
    const cost = estimateAttemptCost(tokenator, { usage });
    assert.equal(cost?.amount, 0.1361);
    assert.equal(cost?.rate, "tokenator:0.4/0.8@40RUB/M");
  });
});

test("без usage, с другой моделью или другим провайдером оценки нет", () => {
  withPrice("23.5", () => {
    assert.equal(estimateAttemptCost(tokenator, { usage: null }), undefined);
    assert.equal(estimateAttemptCost({ ...tokenator, model: "unknown-model" }, { usage }), undefined);
    assert.equal(
      estimateAttemptCost({ baseURL: "https://api.deepseek.com/v1", model: "deepseek-v4.1-flash-1214" }, { usage }),
      undefined,
    );
  });
});

test("суммарная стоимость расклада складывает оценённые попытки", () => {
  withPrice("23.5", () => {
    const main = estimateAttemptCost(tokenator, { usage });
    const backup = estimateAttemptCost({ ...tokenator, model: "deepseek-v4.1-flash" }, { usage });
    assert.deepEqual(totalAttemptCost([{ cost: main }, { cost: backup }, {}]), {
      currency: "RUB",
      amount: 0.2199,
      estimated: true,
    });
    assert.equal(totalAttemptCost([{}, {}]), undefined);
  });
});

test("запись в S3 получает суммарную стоимость и не теряет стоимость попытки", () => {
  withPrice("23.5", () => {
    const entry = newTechLog(
      { spreadId: "one" },
      { mode: "ai", paid: false, testAccess: true, startedAt: Date.UTC(2026, 11, 19, 8, 0, 0) },
    );
    const cost = estimateAttemptCost(tokenator, { usage });
    entry.attempts.push({
      slot: "Основная модель",
      provider: "custom",
      host: "api.tokenator.top",
      model: "deepseek-v4.1-flash-1214",
      ok: true,
      firstThoughtMs: 2235,
      firstTextMs: 13050,
      totalMs: 14020,
      usage,
      servedModel: "deepseek-v4.1-flash-1214",
      effort: "medium",
      ...(cost ? { cost } : {}),
    });
    const serialized = serializeTechLog(entry);
    assert.deepEqual(serialized.cost, { currency: "RUB", amount: 0.08, estimated: true });
    assert.deepEqual(serialized.attempts[0].cost, cost);
    assert.equal(entry.cost, undefined);
  });
});

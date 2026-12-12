// Проверки разметки и нарезки сообщений: то, из-за чего Telegram чаще всего отклоняет отправку
// (незакрытые теги, слишком длинный текст, «сырые» символы).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { toTelegramHtml, toPlainText, splitMarkdown } = require("../dist/harness.cjs");

test("заголовок раздела становится жирным, Markdown исчезает", () => {
  assert.equal(toTelegramHtml("### Совет\n\nПопробуйте шаг."), "<b>Совет</b>\n\nПопробуйте шаг.");
});

test("жирный и курсив переводятся в теги Telegram", () => {
  assert.equal(toTelegramHtml("**важно** и *мягко*"), "<b>важно</b> и <i>мягко</i>");
});

test("опасные символы экранируются — разметка из текста не срабатывает", () => {
  const html = toTelegramHtml("Если <b> и & тут");
  assert.equal(html, "Если &lt;b&gt; и &amp; тут");
});

test("недописанный ответ не ломает разметку", () => {
  const html = toTelegramHtml("### Суть ситуации — Тройка Мечей\n\nНачало **жирного");
  assert.ok(html.startsWith("<b>Суть ситуации — Тройка Мечей</b>"));
  assert.ok(!html.includes("<b>жирного") || html.includes("</b>"));
  // единственные теги — закрытые пары
  assert.equal((html.match(/<b>/g) ?? []).length, (html.match(/<\/b>/g) ?? []).length);
});

test("список становится точками", () => {
  assert.equal(toTelegramHtml("- шаг\n* второй"), "• шаг\n• второй");
});

test("текст без разметки — для копирования", () => {
  assert.equal(toPlainText("### Совет\n\n**Важно**: *мягко*"), "Совет\n\nВажно: мягко");
});

test("длинная трактовка делится на сообщения не длиннее лимита", () => {
  const paragraph = "Предложение о человеке и его ситуации. ".repeat(10);
  const text = Array.from({ length: 40 }, (_, i) => `### Раздел ${i}\n\n${paragraph}`).join("\n\n");
  const chunks = splitMarkdown(text, 3600);
  assert.ok(chunks.length > 1, "текст должен разделиться");
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 3600, `кусок длиннее лимита: ${chunk.length}`);
    assert.ok(chunk.trim().length > 0);
  }
  // при склейке не теряется ни одного знака (пробелы на стыках могут отличаться)
  const squeeze = (s) => s.replace(/\s+/g, "");
  assert.equal(squeeze(chunks.join("")), squeeze(text));
});

test("заголовок не отделяется от своего текста", () => {
  const text = "### Совет\n\nОдин короткий шаг.\n\n### Вопрос для размышления\n\nЧто вы откладываете?";
  const chunks = splitMarkdown(text, 30);
  for (const chunk of chunks) {
    if (chunk.startsWith("### Совет")) assert.ok(chunk.includes("Один короткий шаг"));
  }
});

test("пустой текст не превращается в пустое сообщение", () => {
  assert.deepEqual(splitMarkdown("   \n\n  "), []);
});

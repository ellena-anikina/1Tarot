// Трактовка приходит в Markdown, а Telegram понимает только свой узкий набор разметки.
// Здесь Markdown переводится в HTML для Telegram и режется на сообщения: одно сообщение —
// не больше 4096 знаков, поэтому запас оставляем с запасом на экранирование.

export const MESSAGE_LIMIT = 4096;
/** Сколько знаков Markdown кладём в сообщение: после экранирования текст немного длиннее. */
export const CHUNK_LIMIT = 3600;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Markdown → HTML для Telegram. Сначала экранируем весь текст, потом расставляем теги:
 * так в сообщение не может попасть «чужая» разметка, а незакрытые звёздочки остаются как есть
 * и не ломают отправку. Функция терпима к недописанному тексту — им пользуются во время потока.
 */
export function toTelegramHtml(markdown: string): string {
  let out = escapeHtml(markdown.replace(/\r/g, ""));
  // заголовки разделов: «### Совет» → <b>Совет</b>
  out = out.replace(/^#{1,6}[ \t]+(.+)$/gm, "<b>$1</b>");
  // элементы списков: «- шаг», «* шаг», «• шаг» → «• шаг»
  out = out.replace(/^[ \t]*[•*+-][ \t]+/gm, "• ");
  // жирный и курсив — только парные маркеры; одиночная звёздочка остаётся текстом
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
  out = out.replace(/(^|[\s(«"'])\*([^*\n]+)\*/g, "$1<i>$2</i>");
  return out;
}

/** Тот же текст без разметки — для копирования и как запасной вариант, если Telegram не принял HTML. */
export function toPlainText(markdown: string): string {
  return markdown
    .replace(/\r/g, "")
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(«"'])\*([^*\n]+)\*/g, "$1$2")
    .replace(/^[ \t]*[•*+-][ \t]+/gm, "• ")
    .trim();
}

/** Режет длинный кусок по строкам, затем по предложениям, в крайнем случае — по словам. */
function splitLong(block: string, limit: number): string[] {
  const out: string[] = [];
  let rest = block;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    let cut = window.lastIndexOf("\n");
    if (cut < limit * 0.4) cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "));
    if (cut < limit * 0.4) cut = window.lastIndexOf(" ");
    if (cut <= 0) cut = limit;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Делит трактовку на сообщения по границам абзацев: заголовок и его текст остаются вместе.
 * Возвращает куски Markdown — в HTML их переводит вызывающая сторона.
 */
export function splitMarkdown(markdown: string, limit: number = CHUNK_LIMIT): string[] {
  const text = markdown.replace(/\r/g, "").trim();
  if (!text) return [];
  if (text.length <= limit) return [text];

  const blocks = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  for (const block of blocks) {
    if (block.length > limit) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(...splitLong(block, limit));
      continue;
    }
    if (!current) current = block;
    else if (current.length + 2 + block.length <= limit) current += `\n\n${block}`;
    else {
      chunks.push(current);
      current = block;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

/** Сколько знаков в трактовке без разметки — для подписи «N слов». */
export function wordCount(markdown: string): number {
  return (markdown.match(/[^\s]+/g) ?? []).length;
}

// Блог: статьи лежат в content/blog/*.md (Markdown с шапкой-frontmatter).
// Чтобы добавить статью, создайте новый .md-файл по образцу существующих — сайт подхватит его сам.

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { marked } from "marked";

export interface PostMeta {
  slug: string;
  title: string;
  description: string;
  /** дата публикации, ГГГГ-ММ-ДД */
  date: string;
  updated?: string;
  keywords: string[];
  readingMinutes: number;
}

/** Кнопка под статьёй: по умолчанию ведёт на расклад о ситуации. */
export interface PostCta {
  text: string;
  label: string;
  href: string;
}

export interface PostFaq {
  q: string;
  a: string;
}

export interface Post extends PostMeta {
  html: string;
  cta: PostCta;
  /** пары «вопрос — ответ» из раздела «## Частые вопросы» — для JSON-LD FAQPage */
  faq: PostFaq[];
}

const DIR = path.join(process.cwd(), "content", "blog");

const DEFAULT_CTA: PostCta = {
  text: "Попробуйте сами: задайте открытый вопрос и посмотрите, что подскажут карты. Сейчас все расклады бесплатны.",
  label: "Сделать расклад",
  href: "/rasklad-na-situaciyu",
};

function textField(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function parseCta(data: Record<string, unknown>): PostCta {
  const raw = data.cta;
  const cta = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const href = textField(cta.href, DEFAULT_CTA.href);
  return {
    text: textField(cta.text, DEFAULT_CTA.text),
    label: textField(cta.label, DEFAULT_CTA.label),
    href: /^(\/|https?:\/\/)/.test(href) ? href : DEFAULT_CTA.href,
  };
}

function plainText(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Достаёт пары «вопрос — ответ» из раздела «## Частые вопросы» (вопросы — подзаголовки ###). */
function extractFaq(content: string): PostFaq[] {
  const out: PostFaq[] = [];
  let inFaq = false;
  let current: { q: string; answer: string[] } | null = null;

  const push = () => {
    if (!current) return;
    const a = plainText(current.answer.join(" "));
    if (current.q && a) out.push({ q: current.q, a });
    current = null;
  };

  for (const line of content.split(/\r?\n/)) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      if (inFaq) {
        push();
        break;
      }
      const title = h2[1].toLowerCase().replace(/ё/g, "е");
      if (title === "частые вопросы" || title === "вопросы и ответы") inFaq = true;
      continue;
    }
    if (!inFaq) continue;
    if (/^---\s*$/.test(line)) {
      push();
      break;
    }
    const h3 = line.match(/^###\s+(.+?)\s*$/);
    if (h3) {
      push();
      current = { q: plainText(h3[1]), answer: [] };
      continue;
    }
    if (current && line.trim()) current.answer.push(line.trim());
  }
  push();
  return out;
}

function load(file: string): Post {
  const slug = file.replace(/\.md$/, "");
  const raw = fs.readFileSync(path.join(DIR, file), "utf8");
  const { data, content } = matter(raw);
  const words = content.split(/\s+/).filter(Boolean).length;
  return {
    slug,
    title: String(data.title ?? slug),
    description: String(data.description ?? ""),
    date: data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? ""),
    updated: data.updated instanceof Date ? data.updated.toISOString().slice(0, 10) : data.updated ? String(data.updated) : undefined,
    keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
    readingMinutes: Math.max(1, Math.round(words / 170)),
    html: marked.parse(content, { async: false }) as string,
    cta: parseCta(data as Record<string, unknown>),
    faq: extractFaq(content),
  };
}

let cache: Post[] | null = null;

function all(): Post[] {
  if (cache && process.env.NODE_ENV === "production") return cache;
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".md")) : [];
  cache = files.map(load).sort((a, b) => (a.date < b.date ? 1 : -1));
  return cache;
}

export function getAllPosts(): PostMeta[] {
  return all().map(({ html: _html, cta: _cta, faq: _faq, ...meta }) => meta);
}

export function getPost(slug: string): Post | null {
  return all().find((p) => p.slug === slug) ?? null;
}

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

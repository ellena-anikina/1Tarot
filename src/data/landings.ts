// Типы SEO-лендингов. Сам реестр страниц добавится в этот же файл в P1-05.
// Компонент SpreadLanding, метаданные и JSON-LD читают одни и те же данные — без дублей.

import { FEATURED_SPREAD } from "@/config/pricing";
import type { SpreadId } from "./spreads";
import { TOPIC_BY_ID, type TopicId } from "./topics";

export interface LandingSection {
  /** Якорь раздела на странице, например "kak-podvesti-itogi" */
  id: string;
  title: string;
  paragraphs?: string[];
  /** Список после абзацев: вопросы, позиции расклада, признаки */
  list?: { items: string[]; ordered?: boolean };
  /** Абзацы после списка */
  after?: string[];
}

export interface LandingLink {
  href: string;
  label: string;
  /** Короткая подпись под ссылкой: «статья», «карта» и т. п. */
  note?: string;
}

export interface LandingLinkGroup {
  title: string;
  items: LandingLink[];
}

export interface LandingFaqItem {
  q: string;
  a: string;
}

export interface LandingMeta {
  /** Title для поиска и вкладки — без названия сайта: его добавит шаблон layout */
  title: string;
  /** Description для поиска и соцсетей */
  description: string;
  keywords?: string[];
}

export interface LandingOffer {
  /** Название услуги в микроразметке; по умолчанию — расклад из spreads.ts */
  name?: string;
  /** Описание услуги в микроразметке; по умолчанию — обещание расклада */
  description?: string;
  /** Цена в рублях; по умолчанию — цена расклада из pricing.ts */
  price?: number;
}

export interface LandingData {
  /** Путь страницы без слэша: "rasklad-na-otnosheniya" */
  slug: string;
  /** Метаданные для поиска и соцсетей */
  meta: LandingMeta;
  /** H1 страницы */
  title: string;
  /** Лид под H1 */
  lead: string;
  /** Текст в хлебных крошках для текущей страницы; по умолчанию title */
  crumb?: string;
  topicId?: TopicId | null;
  spreadId?: SpreadId;
  question?: string;
  sections: LandingSection[];
  faq?: LandingFaqItem[];
  faqTitle?: string;
  /** Вопрос для размышления в конце текста */
  reflection?: string;
  links?: LandingLinkGroup[];
  linksTitle?: string;
  cta?: { text?: string; label?: string };
  /** Что показать в Product/Offer, если расклад по умолчанию не подходит */
  offer?: LandingOffer;
}

/** Расклад лендинга: явный, из темы или тот, что выбран на сайте по умолчанию. */
export function landingSpreadId(landing: Pick<LandingData, "spreadId" | "topicId">): SpreadId {
  return landing.spreadId ?? (landing.topicId ? TOPIC_BY_ID[landing.topicId].spread : undefined) ?? FEATURED_SPREAD;
}

/**
 * Реестр готовых лендингов. Страницы добавляются сюда по одной (P1-06…P1-11);
 * отсюда же берут адреса маршрут /[slug] и sitemap.xml.
 */
export const LANDINGS: LandingData[] = [];

/** Лендинг по slug; undefined — такой страницы нет. */
export function getLanding(slug: string): LandingData | undefined {
  return LANDINGS.find((landing) => landing.slug === slug);
}

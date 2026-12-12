// Настройки бота: цены в звёздах, бесплатный лимит, ссылки. Меняются здесь — и только здесь.
//
// Почему звёзды. Telegram требует, чтобы цифровые товары и услуги внутри мессенджера продавались
// только за Telegram Stars (валюта XTR), а не за рубли картой: иначе бота не покажут в мобильных
// приложениях. Цены на сайте (src/config/pricing.ts) остаются в рублях и к боту не относятся.
//
// Сколько это в деньгах. Покупатель берёт звёзды в приложении примерно по 2 ₽ за звезду
// (цена зависит от способа покупки и страны). Исполнителю Telegram начисляет за звезду около
// $0.013 — то есть примерно вдвое меньше, чем платит человек. Звёзды копятся на балансе бота,
// вывести их можно через Fragment не раньше чем через 21 день и не меньше 1000 звёзд.
// Поэтому 100 ⭐ — это не 100 ₽ дохода: считайте примерно половину. Цифры в STARS можно менять.

import type { SpreadId } from "@/data/spreads";
import { FEATURED_SPREAD, FREE_PER_DAY, FREE_SPREAD } from "@/config/pricing";

/** Цена трактовки в звёздах Telegram. Целое число. */
export const STARS: Record<SpreadId, number> = {
  /** одна карта сверх бесплатной */
  one: 50,
  three: 100,
  celtic: 250,
};

/** Расклад, который раз в день достаётся бесплатно (как на сайте), и сколько раз в день. */
export const FREE_SPREAD_ID: SpreadId = FREE_SPREAD;
export const FREE_READINGS_PER_DAY = FREE_PER_DAY;

/** Расклад по умолчанию, если вопрос написали раньше, чем выбрали расклад. */
export const FEATURED_SPREAD_ID: SpreadId = FEATURED_SPREAD;

/** Цена трактовки: 0 — бесплатно сейчас. */
export const starsFor = (spreadId: SpreadId): number => STARS[spreadId];

/** Сколько раскладов в час можно получить от одного человека — защита бюджета на ИИ. */
export { readingsPerHour } from "@/lib/ai/rate-limit";

/** Адрес сайта: из него собираются ссылки на оферту и политику. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://nezhnoetaro.ru").replace(/\/$/, "");
export const OFFER_URL = `${SITE_URL}/oferta`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const CARDS_URL = `${SITE_URL}/karty`;

/** Обложка карточки оплаты: только публичный HTTPS-адрес, который Telegram сможет скачать. */
export const INVOICE_PHOTO_URL = /^https:\/\/(?!localhost\b)/i.test(SITE_URL)
  ? `${SITE_URL}/og.png`
  : "https://nezhnoetaro.ru/og.png";
export const INVOICE_PHOTO_WIDTH = 1200;
export const INVOICE_PHOTO_HEIGHT = 630;

/** Почта исполнителя — та же, что в оферте сайта. */
export const SUPPORT_EMAIL = "nezhnoe-taro@yandex.ru";

/** Куда писать по вопросам оплаты: почта или телеграм-контакт из SUPPORT_CONTACT. */
export const SUPPORT_CONTACT = (process.env.SUPPORT_CONTACT ?? "").trim() || SUPPORT_EMAIL;

/** Кто может смотреть /stats и возвращать звёзды: id через запятую. */
export const OWNER_IDS = (process.env.OWNER_TELEGRAM_ID ?? "")
  .split(",")
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isInteger(n) && n > 0);

/** Сколько последних раскладов хранить в дневнике одного человека. */
export const JOURNAL_LIMIT = 50;

/** Сколько последних раскладов показывать по команде /journal. */
export const JOURNAL_PAGE = 10;

/** Максимальная длина вопроса — как на сайте. */
export { QUESTION_MAX_LENGTH } from "@/lib/reading-protocol";

// Главные настройки сайта. Название и описание меняются здесь — и только здесь.

export const SITE = {
  /** Название сайта (решено 18.11.2026). */
  name: "Нежное Таро",
  /** Короткая подпись к названию (вкладка браузера, поисковая выдача). */
  tagline: "расклады для размышлений",
  /** Описание сайта для поисковиков и соцсетей. */
  description:
    "Задайте свой вопрос и выберите расклад Таро на 1, 3 или 10 карт. Все расклады и трактовки бесплатны. Регистрация не нужна.",
  /**
   * Адрес сайта: из него собираются канонические ссылки, sitemap.xml и robots.txt.
   * Переменная NEXT_PUBLIC_SITE_URL его перекрывает (локально в .env.local — http://localhost:3000).
   */
  url: (process.env.NEXT_PUBLIC_SITE_URL || "https://nezhnoetaro.ru").replace(/\/$/, ""),
  telegramChannel: "https://t.me/nezhnoe_taro",
  locale: "ru_RU",
  /**
   * Дата последнего содержательного обновления главной и раздела карт (ГГГГ-ММ-ДД) — попадает в lastmod
   * sitemap.xml. Менять, когда обновили тексты или расклады на этих страницах.
   */
  contentUpdated: "2026-12-29",
};

/**
 * Вероятность, что карта выпадет перевёрнутой.
 * 0 — перевёрнутых карт не бывает, 0.5 — как при честном перемешивании колоды.
 */
export const REVERSED_PROBABILITY = 0.3;

/**
 * Номер счётчика Яндекс Метрики (переменная NEXT_PUBLIC_YANDEX_METRIKA_ID, например 12345678).
 * Пусто — аналитика не подключается: так локальная разработка не засоряет статистику сайта.
 * Значение вшивается в код при сборке, поэтому после его смены нужен новый `npm run build`.
 */
export const YANDEX_METRIKA_ID = (process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID || "").trim();

/**
 * Вебвизор — видеозапись сессий. По умолчанию выключен: он записывает и текст, набранный в полях,
 * а в вопрос к раскладу посетители пишут личное. Включается переменной NEXT_PUBLIC_YANDEX_METRIKA_WEBVISOR=1.
 */
export const YANDEX_METRIKA_WEBVISOR = process.env.NEXT_PUBLIC_YANDEX_METRIKA_WEBVISOR === "1";

/**
 * Коды подтверждения владения сайтом для поисковых систем — мета-теги на всех страницах.
 * Код Яндекс.Вебмастера: «Добавить сайт» → «Мета-тег» (например, 5f1a…); Google Search Console:
 * «HTML-тег». Пусто — тег не выводится. Значения публичные, поэтому NEXT_PUBLIC_ и вшиваются при сборке.
 */
export const YANDEX_VERIFICATION = (process.env.NEXT_PUBLIC_YANDEX_VERIFICATION || "").trim();
export const GOOGLE_VERIFICATION = (process.env.NEXT_PUBLIC_GOOGLE_VERIFICATION || "").trim();

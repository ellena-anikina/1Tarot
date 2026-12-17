import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";

// Сайт открыт для индексации (решено 14.12.2026): закрыты только служебные адреса.
// Дневник хранится в браузере посетителя, /api — ответы сервера, /oplata — временная тестовая оплата.
// Оферта и политика конфиденциальности открыты для поиска (решено 17.12.2026) и включены в sitemap.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/dnevnik", "/oplata", "/test-access"] }],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}

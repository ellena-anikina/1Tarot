import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";

// Сайт открыт для индексации (решено 14.12.2026): закрыты только служебные адреса.
// Дневник хранится в браузере посетителя, /api — ответы сервера, /oplata — временная тестовая оплата.
// Оферта и политика конфиденциальности не закрыты здесь: они отдают <meta name="robots" content="noindex">,
// чтобы поисковик видел их и ходил по ссылкам с них.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/dnevnik", "/oplata", "/test-access"] }],
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}

// SEO-обвязка лендингов: метаданные и структурированные данные schema.org.
// Все ссылки берутся из тех же данных, что видит посетитель, — без расхождений.

import type { Metadata } from "next";
import { SITE } from "@/config/site";
import { landingSpreadId, type LandingData } from "@/data/landings";
import { SPREADS } from "@/data/spreads";
import { pageSeo } from "./seo";

/** Метаданные лендинга: title, description, canonical, OG и keywords — через общий pageSeo(). */
export function landingMetadata(landing: LandingData): Metadata {
  return pageSeo({
    title: landing.meta.title,
    description: landing.meta.description,
    path: `/${landing.slug}`,
    keywords: landing.meta.keywords,
  });
}

/** JSON-LD лендинга: хлебные крошки, вопросы-ответы и бесплатное веб-приложение. */
export function landingJsonLd(landing: LandingData): Record<string, unknown> {
  const url = `${SITE.url}/${landing.slug}`;
  const spreadId = landingSpreadId(landing);
  const spread = SPREADS[spreadId];

  const graph: Record<string, unknown>[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Главная", item: `${SITE.url}/` },
        { "@type": "ListItem", position: 2, name: landing.crumb ?? landing.title, item: url },
      ],
    },
    {
      "@type": "WebApplication",
      name: `${landing.title} — расклад таро`,
      description: spread.promise,
      applicationCategory: "LifestyleApplication",
      operatingSystem: "Any",
      url,
      isAccessibleForFree: true,
      provider: { "@type": "Organization", name: SITE.name, url: SITE.url },
    },
  ];

  if (landing.faq?.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: landing.faq.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    });
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

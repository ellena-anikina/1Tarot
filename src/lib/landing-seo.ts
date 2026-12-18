// SEO-обвязка лендингов: метаданные и структурированные данные schema.org.
// Все ссылки и цены берутся из тех же данных, что видит посетитель, — без расхождений.

import type { Metadata } from "next";
import { PRICES } from "@/config/pricing";
import { SITE } from "@/config/site";
import { landingSpreadId, type LandingData } from "@/data/landings";
import { SPREADS } from "@/data/spreads";
import { DEFAULT_OG_IMAGE, pageSeo } from "./seo";

/** Метаданные лендинга: title, description, canonical, OG и keywords — через общий pageSeo(). */
export function landingMetadata(landing: LandingData): Metadata {
  return pageSeo({
    title: landing.meta.title,
    description: landing.meta.description,
    path: `/${landing.slug}`,
    keywords: landing.meta.keywords,
  });
}

/**
 * JSON-LD лендинга: хлебные крошки, вопросы-ответы и услуга с ценой в рублях.
 * Product/Offer закрывает отложенный пункт P4: поисковики видят цену расклада.
 */
export function landingJsonLd(landing: LandingData): Record<string, unknown> {
  const url = `${SITE.url}/${landing.slug}`;
  const spreadId = landingSpreadId(landing);
  const spread = SPREADS[spreadId];
  const price = landing.offer?.price ?? PRICES[spreadId];

  const graph: Record<string, unknown>[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Главная", item: `${SITE.url}/` },
        { "@type": "ListItem", position: 2, name: landing.crumb ?? landing.title, item: url },
      ],
    },
    {
      "@type": "Product",
      name: landing.offer?.name ?? `${spread.title} — расклад таро`,
      description: landing.offer?.description ?? spread.promise,
      image: `${SITE.url}${DEFAULT_OG_IMAGE.url}`,
      brand: { "@type": "Brand", name: SITE.name },
      url,
      offers: {
        "@type": "Offer",
        url,
        price: String(price),
        priceCurrency: "RUB",
        availability: "https://schema.org/InStock",
        seller: { "@type": "Organization", name: SITE.name, url: SITE.url },
      },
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

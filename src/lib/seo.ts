// Метаданные страниц для поиска и соцсетей — в одном месте.
//
// Next.js не наследует openGraph от layout: страница, которая задаёт openGraph, заменяет его целиком
// (см. node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md).
// Поэтому собираем openGraph и twitter здесь полностью: title, description, канонический адрес и превью.

import type { Metadata } from "next";
import { SITE } from "@/config/site";

export interface OgImage {
  url: string;
  width: number;
  height: number;
  alt: string;
}

/** Превью ссылки по умолчанию — public/og.png (пересобрать: `node scripts/make-og.mjs`). */
export const DEFAULT_OG_IMAGE: OgImage = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: `${SITE.name} — ${SITE.tagline}`,
};

interface PageSeo {
  title: string;
  description: string;
  /** Путь без домена — из него собирается каноническая ссылка, например "/karty/mag". */
  path: string;
  type?: "website" | "article";
  image?: OgImage;
  /** Для статей: даты публикации и обновления в формате ГГГГ-ММ-ДД. */
  publishedTime?: string;
  modifiedTime?: string;
  keywords?: string[];
}

export function pageSeo({
  title,
  description,
  path,
  type = "website",
  image = DEFAULT_OG_IMAGE,
  publishedTime,
  modifiedTime,
  keywords,
}: PageSeo): Metadata {
  const openGraph = {
    type,
    siteName: SITE.name,
    locale: SITE.locale,
    url: path,
    title,
    description,
    images: [image],
    ...(publishedTime ? { publishedTime } : {}),
    ...(modifiedTime ? { modifiedTime } : {}),
  } as Metadata["openGraph"];

  return {
    title,
    description,
    ...(keywords?.length ? { keywords } : {}),
    alternates: { canonical: path },
    openGraph,
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

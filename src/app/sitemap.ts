import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";
import { OFFER_DATE } from "@/config/seller";
import { CARDS } from "@/data/cards";
import { LANDINGS } from "@/data/landings";
import { cardImage } from "@/data/types";
import { getAllPosts } from "@/lib/blog";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE.url;
  const posts = getAllPosts();
  const latestPost = posts[0] ? new Date(posts[0].updated ?? posts[0].date) : new Date();
  // Главная и /karty меняются не только со статьями (цены, тексты, расклады) — берём самую свежую из дат.
  const contentUpdated = new Date(SITE.contentUpdated);
  const pagesUpdated = contentUpdated > latestPost ? contentUpdated : latestPost;

  return [
    { url: base, lastModified: pagesUpdated, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/karty`, lastModified: pagesUpdated, changeFrequency: "monthly", priority: 0.8 },
    // SEO-лендинги: URL появляется здесь, как только страница добавлена в реестр LANDINGS.
    ...LANDINGS.map((landing) => ({
      url: `${base}/${landing.slug}`,
      lastModified: contentUpdated,
      changeFrequency: "monthly" as const,
      priority: 0.9,
    })),
    ...CARDS.map((c) => ({
      url: `${base}/karty/${c.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.7,
      // Картинки карт — отдельная выдача по изображениям (Google и Яндекс).
      images: [`${base}${cardImage(c.slug, 640)}`],
    })),
    { url: `${base}/blog`, lastModified: latestPost, changeFrequency: "weekly", priority: 0.7 },
    ...posts.map((p) => ({
      url: `${base}/blog/${p.slug}`,
      lastModified: new Date(p.updated ?? p.date),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    // Публичные юридические документы открыты для поиска (решено 17.12.2026).
    { url: `${base}/oferta`, lastModified: new Date(OFFER_DATE), changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/privacy`, lastModified: new Date("2026-12-13"), changeFrequency: "yearly", priority: 0.3 },
  ];
}

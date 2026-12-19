// Страницы SEO-лендингов: тонкая обёртка над реестром LANDINGS.
// Новый лендинг появляется по адресу /<slug> и в sitemap.xml сразу после добавления в реестр.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SpreadLanding } from "@/components/landing/SpreadLanding";
import { getLanding } from "@/data/landings";
import { landingMetadata } from "@/lib/landing-seo";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const landing = getLanding(slug);
  if (!landing) return {};
  return landingMetadata(landing);
}

export default async function LandingPage({ params }: Params) {
  const { slug } = await params;
  const landing = getLanding(slug);
  if (!landing) notFound();
  return <SpreadLanding landing={landing} />;
}

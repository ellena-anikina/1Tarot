// Страницы SEO-лендингов: тонкая обёртка над реестром LANDINGS.
// Новый лендинг появляется по адресу /<slug> и в sitemap.xml сразу после добавления в реестр.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SpreadLanding } from "@/components/landing/SpreadLanding";
import { getLanding } from "@/data/landings";
import { landingMetadata } from "@/lib/landing-seo";

type Params = { params: Promise<{ slug: string }> };
type LandingPageProps = Params & { searchParams: Promise<{ preset?: string | string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const landing = getLanding(slug);
  if (!landing) return {};
  return landingMetadata(landing);
}

export default async function LandingPage({ params, searchParams }: LandingPageProps) {
  const { slug } = await params;
  const landing = getLanding(slug);
  if (!landing) notFound();

  const { preset } = await searchParams;
  const selected = landing.questionPresets?.find(({ id }) => id === preset);
  return (
    <SpreadLanding
      key={selected?.id}
      landing={selected ? { ...landing, question: selected.question } : landing}
    />
  );
}

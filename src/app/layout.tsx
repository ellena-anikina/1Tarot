import type { Metadata, Viewport } from "next";
import { Old_Standard_TT, Onest } from "next/font/google";
import {
  GOOGLE_VERIFICATION,
  SITE,
  YANDEX_METRIKA_ID,
  YANDEX_METRIKA_WEBVISOR,
  YANDEX_VERIFICATION,
} from "@/config/site";
import { DEFAULT_OG_IMAGE } from "@/lib/seo";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { YandexMetrika } from "@/components/YandexMetrika";
import "./globals.css";

const display = Old_Standard_TT({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-old-standard",
  display: "swap",
});

const text = Onest({
  subsets: ["latin", "cyrillic"],
  variable: "--font-onest",
  display: "swap",
});

/** Коды подтверждения владения сайтом: пустые строки в теги не превращаются. */
const verification: Metadata["verification"] = {
  ...(YANDEX_VERIFICATION ? { yandex: YANDEX_VERIFICATION } : {}),
  ...(GOOGLE_VERIFICATION ? { google: GOOGLE_VERIFICATION } : {}),
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} — онлайн-расклад с вдумчивой трактовкой`,
    template: `%s — ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  keywords: [
    "таро",
    "расклад таро онлайн",
    "значение карт таро",
    "таро Райдера–Уэйта",
    "карта дня",
    "таро для самопознания",
  ],
  authors: [{ name: SITE.name, url: SITE.url }],
  creator: SITE.name,
  publisher: SITE.name,
  alternates: { canonical: "/" },
  // Сайт открыт для поиска. GoogleBot просим не обрезать превью картинок — на сайте 78 карт.
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  verification,
  openGraph: {
    type: "website",
    locale: SITE.locale,
    siteName: SITE.name,
    url: "/",
    title: `${SITE.name} — ${SITE.tagline}`,
    description: SITE.description,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name} — ${SITE.tagline}`,
    description: SITE.description,
    images: [DEFAULT_OG_IMAGE.url],
  },
};

export const viewport: Viewport = {
  themeColor: "#efeeea",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${display.variable} ${text.variable}`}>
      <body>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <YandexMetrika counterId={YANDEX_METRIKA_ID} webvisor={YANDEX_METRIKA_WEBVISOR} />
      </body>
    </html>
  );
}

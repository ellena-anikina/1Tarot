import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDate, getAllPosts, getPost } from "@/lib/blog";
import { JsonLd } from "@/components/JsonLd";
import { SITE } from "@/config/site";
import { pageSeo } from "@/lib/seo";
import styles from "../blog.module.css";

type Params = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  return pageSeo({
    title: post.title,
    description: post.description,
    path: `/blog/${slug}`,
    type: "article",
    keywords: post.keywords,
    publishedTime: post.date,
    modifiedTime: post.updated ?? post.date,
  });
}

export default async function PostPage({ params }: Params) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();
  const others = getAllPosts()
    .filter((p) => p.slug !== slug)
    .slice(0, 3);
  const url = `${SITE.url}/blog/${slug}`;

  return (
    <article className={`page ${styles.wrap}`}>
      <nav className={styles.crumbs} aria-label="Навигационная цепочка">
        <Link href="/blog">Блог</Link>
      </nav>

      <header className={styles.postHead}>
        <h1>{post.title}</h1>
        <p className={styles.meta}>
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          {post.updated && post.updated !== post.date && (
            <>
              , обновлено <time dateTime={post.updated}>{formatDate(post.updated)}</time>
            </>
          )}
          , {post.readingMinutes} мин чтения
        </p>
      </header>

      <div className={`prose ${styles.body}`} dangerouslySetInnerHTML={{ __html: post.html }} />

      <aside className={styles.cta}>
        <p>{post.cta.text}</p>
        <p>Все расклады бесплатны. Регистрация не нужна.</p>
        <Link href={post.cta.href} className="btn btn-primary">
          {post.cta.label}
        </Link>
      </aside>

      {others.length > 0 && (
        <nav className={styles.more} aria-labelledby="more-title">
          <h2 id="more-title">Читать дальше</h2>
          <ul>
            {others.map((p) => (
              <li key={p.slug}>
                <Link href={`/blog/${p.slug}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "BlogPosting",
              headline: post.title,
              description: post.description,
              datePublished: post.date,
              dateModified: post.updated ?? post.date,
              inLanguage: "ru",
              keywords: post.keywords.join(", "),
              mainEntityOfPage: url,
              author: { "@type": "Organization", name: SITE.name },
              publisher: { "@type": "Organization", name: SITE.name },
            },
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: "Блог", item: `${SITE.url}/blog` },
                { "@type": "ListItem", position: 2, name: post.title, item: url },
              ],
            },
            ...(post.faq.length > 0
              ? [
                  {
                    "@type": "FAQPage",
                    mainEntity: post.faq.map((item) => ({
                      "@type": "Question",
                      name: item.q,
                      acceptedAnswer: { "@type": "Answer", text: item.a },
                    })),
                  },
                ]
              : []),
          ],
        }}
      />
    </article>
  );
}

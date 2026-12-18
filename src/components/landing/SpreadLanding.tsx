// Каркас SEO-лендинга под запрос «сделать расклад»:
// шапка с H1 и лидом, встроенный стол ReadingTable с предвыбором, текст, вопрос для размышления,
// FAQ, ссылки «Почитать ещё» и CTA. Страницы-лендинги — тонкие обёртки с данными LandingData.

import { cookies } from "next/headers";
import Link from "next/link";
import { LITE_DECK } from "@/data/cards";
import { landingSpreadId, type LandingData } from "@/data/landings";
import { hasTestAccess, paymentsInfo } from "@/lib/payments/server";
import { TEST_ACCESS_COOKIE } from "@/lib/payments/test-access";
import { landingJsonLd } from "@/lib/landing-seo";
import { JsonLd } from "@/components/JsonLd";
import { ReadingTable } from "@/components/reading/ReadingTable";
import styles from "./landing.module.css";

const DEFAULT_CTA_TEXT = "Попробуйте сами: задайте открытый вопрос и посмотрите, что подскажут карты.";
const DEFAULT_CTA_LABEL = "Сделать расклад";

export async function SpreadLanding({ landing }: { landing: LandingData }) {
  const testAccess = hasTestAccess((await cookies()).get(TEST_ACCESS_COOKIE)?.value);
  const payments = paymentsInfo(testAccess);
  const faqTitle = landing.faqTitle ?? "Частые вопросы";
  const linksTitle = landing.linksTitle ?? "Почитать ещё";
  // Расклад из данных, из темы или общий по умолчанию — тот же, что попадёт в JSON-LD
  const initialSpreadId = landingSpreadId(landing);

  return (
    <>
      <ReadingTable
        deck={LITE_DECK}
        payments={payments}
        initialTopicId={landing.topicId}
        initialSpreadId={initialSpreadId}
        initialQuestion={landing.question}
        embedded
        id="rasklad"
      >
        <header className={styles.hero}>
          <nav className={styles.crumbs} aria-label="Навигационная цепочка">
            <Link href="/">Главная</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{landing.crumb ?? landing.title}</span>
          </nav>
          <h1>{landing.title}</h1>
          <p className={styles.lead}>{landing.lead}</p>
        </header>
      </ReadingTable>

      <div className={`page ${styles.wrap}`}>
        <div className={styles.column}>
          {landing.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className={`prose ${styles.section}`}
              aria-labelledby={`${section.id}-title`}
            >
              <h2 id={`${section.id}-title`}>{section.title}</h2>
              {section.paragraphs?.map((p, i) => <p key={i}>{p}</p>)}
              {section.list &&
                (section.list.ordered ? (
                  <ol>
                    {section.list.items.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ol>
                ) : (
                  <ul>
                    {section.list.items.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                ))}
              {section.after?.map((p, i) => <p key={i}>{p}</p>)}
            </section>
          ))}

          {landing.reflection && (
            <aside className={styles.reflection} aria-label="Вопрос для размышления">
              <p className={styles.reflectionLabel}>Вопрос для размышления</p>
              <p className={styles.reflectionText}>{landing.reflection}</p>
            </aside>
          )}

          {landing.faq && landing.faq.length > 0 && (
            <section className={styles.faq} aria-labelledby="faq-title">
              <h2 id="faq-title">{faqTitle}</h2>
              {landing.faq.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </section>
          )}

          {landing.links && landing.links.length > 0 && (
            <nav className={styles.more} aria-labelledby="more-title">
              <h2 id="more-title">{linksTitle}</h2>
              {landing.links.map((group) => (
                <div key={group.title} className={styles.group}>
                  <h3>{group.title}</h3>
                  <ul className={styles.links}>
                    {group.items.map((item) => (
                      <li key={item.href}>
                        <Link href={item.href} className={styles.link}>
                          <span className={styles.linkTitle}>{item.label}</span>
                          {item.note && <span className={styles.linkNote}>{item.note}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          )}

          <aside className={styles.cta}>
            <p>{landing.cta?.text ?? DEFAULT_CTA_TEXT}</p>
            <a href="#rasklad" className="btn btn-primary">
              {landing.cta?.label ?? DEFAULT_CTA_LABEL}
            </a>
          </aside>
        </div>
      </div>

      <JsonLd data={landingJsonLd(landing)} />
    </>
  );
}

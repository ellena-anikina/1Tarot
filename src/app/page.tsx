import Link from "next/link";
import { ReadingTable } from "@/components/reading/ReadingTable";
import { JsonLd } from "@/components/JsonLd";
import { CARDS, LITE_DECK } from "@/data/cards";
import { LANDINGS } from "@/data/landings";
import { getAllPosts, formatDate } from "@/lib/blog";
import { SITE } from "@/config/site";
import { SELLER } from "@/config/seller";
import { isSpreadId } from "@/data/spreads";
import { TOPIC_BY_ID, isTopicId } from "@/data/topics";
import styles from "./home.module.css";

const FAQ = [
  {
    q: "Это гадание?",
    a: "Нет. Здесь Таро — инструмент саморефлексии: образы карт помогают взглянуть на ситуацию с новой стороны и заметить чувства и варианты, которые вы упускали. Будущее не предопределено, решения остаются за вами.",
  },
  {
    q: "Сколько стоят расклады?",
    a: "Сейчас все расклады на сайте бесплатны — «Подсказка», «Разбор ситуации» и «Глубокий разбор». Регистрация тоже не нужна.",
  },
  {
    q: "Как сформулировать вопрос?",
    a: "Лучше всего работают открытые вопросы о вас и ваших действиях: «Что мне важно понять о…», «Как мне…», «Что поможет…». Вопросы «да или нет» и попытки узнать мысли другого человека дают меньше пользы.",
  },
  {
    q: "Перевёрнутая карта — это плохо?",
    a: "Нет. Перевёрнутая карта показывает, что её энергия ослаблена, заблокирована или обращена внутрь. Это подсказка, куда посмотреть внимательнее, а не дурной знак.",
  },
  {
    q: "Кто составляет трактовку?",
    a: "Трактовку пишет искусственный интеллект, опираясь на классические значения колоды Райдера–Уэйта, позиции расклада и ваш вопрос. Если ИИ недоступен, вы увидите базовую трактовку по значениям карт.",
  },
  {
    q: "Где хранятся мои расклады?",
    a: "Дневник раскладов хранится только в вашем браузере, на этом устройстве. Чтобы составить трактовку, вопрос и карты отправляются на сервер сайта и сервису ИИ; они нигде не публикуются.",
  },
];

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const majors = CARDS.filter((c) => c.arcana === "major");
  const posts = getAllPosts().slice(0, 3);

  // Ссылки из статей могут открыть расклад с готовой темой и раскладом: /?topic=relationships&spread=three.
  // Неизвестные значения молча игнорируются — страница работает как обычно.
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const topicParam = one(params.topic);
  const initialTopicId = isTopicId(topicParam) ? topicParam : null;
  const spreadParam = one(params.spread);
  const initialSpreadId = isSpreadId(spreadParam)
    ? spreadParam
    : initialTopicId
      ? TOPIC_BY_ID[initialTopicId].spread
      : undefined;

  return (
    <>
      <ReadingTable
        deck={LITE_DECK}
        initialTopicId={initialTopicId}
        initialSpreadId={initialSpreadId}
      />

      <div className={`page ${styles.below}`}>
        <section className={styles.mirror} aria-labelledby="mirror-title">
          <h2 id="mirror-title">Таро как зеркало, а не приговор</h2>
          <p>
            Карты не знают вашего будущего — и не должны. Их сила в образах: Отшельник с фонарём, Звезда над водой,
            Башня, в которую бьёт молния. Положенные рядом с вашим вопросом, они помогают увидеть ситуацию под новым
            углом, назвать то, что вы чувствуете, и выбрать следующий шаг.
          </p>
          <p>
            Поэтому каждая трактовка заканчивается вопросом для размышления. Запишите ответ в дневник — через неделю
            будет интересно перечитать. <Link href="/blog/taro-kak-instrument-samopoznaniya">Подробнее о подходе</Link>
          </p>
        </section>

        <section className={styles.index} aria-labelledby="index-title">
          <h2 id="index-title">Старшие арканы</h2>
          <p className={styles.indexList}>
            {majors.map((c, i) => (
              <span key={c.slug}>
                <Link href={`/karty/${c.slug}`}>{c.name}</Link>
                {i < majors.length - 1 ? ", " : ""}
              </span>
            ))}
          </p>
          <p className={styles.indexMore}>
            <Link href="/karty">Все 78 карт и их значения</Link>
          </p>
        </section>

        <section className={styles.landings} aria-labelledby="landings-title">
          <h2 id="landings-title">Расклады по темам</h2>
          <p className={styles.landingsIntro}>
            Если хочется сразу перейти к своей теме — у каждого расклада есть отдельная страница с подсказками,
            примерами и уже выбранным раскладом.
          </p>
          <ul className={styles.landingsGrid}>
            {LANDINGS.map((landing) => (
              <li key={landing.slug}>
                <Link href={`/${landing.slug}`} className={styles.landingLink}>
                  <span className={styles.landingTitle}>{landing.title}</span>
                  {landing.short && <span className={styles.landingNote}>{landing.short}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {posts.length > 0 && (
          <section className={styles.posts} aria-labelledby="posts-title">
            <h2 id="posts-title">Из блога</h2>
            <ul>
              {posts.map((p) => (
                <li key={p.slug}>
                  <Link href={`/blog/${p.slug}`} className={styles.postTitle}>
                    {p.title}
                  </Link>
                  <p>{p.description}</p>
                  <p className={styles.postMeta}>
                    <time dateTime={p.date}>{formatDate(p.date)}</time>, {p.readingMinutes} мин чтения
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={styles.faq} aria-labelledby="faq-title">
          <h2 id="faq-title">Частые вопросы</h2>
          {FAQ.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </section>
      </div>

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebSite",
              "@id": `${SITE.url}/#website`,
              name: SITE.name,
              url: SITE.url,
              inLanguage: "ru",
              description: SITE.description,
              publisher: { "@id": `${SITE.url}/#organization` },
            },
            {
              // Организация-владелец сайта: по ней поисковики собирают сведения о бренде.
              "@type": "Organization",
              "@id": `${SITE.url}/#organization`,
              name: SITE.name,
              url: SITE.url,
              logo: `${SITE.url}/icon.svg`,
              email: SELLER.email,
            },
            {
              "@type": "WebApplication",
              "@id": `${SITE.url}/#webapp`,
              name: SITE.name,
              url: SITE.url,
              applicationCategory: "LifestyleApplication",
              operatingSystem: "Any",
              isAccessibleForFree: true,
              description: SITE.description,
              provider: { "@id": `${SITE.url}/#organization` },
            },
            {
              "@type": "FAQPage",
              mainEntity: FAQ.map((item) => ({
                "@type": "Question",
                name: item.q,
                acceptedAnswer: { "@type": "Answer", text: item.a },
              })),
            },
          ],
        }}
      />
    </>
  );
}

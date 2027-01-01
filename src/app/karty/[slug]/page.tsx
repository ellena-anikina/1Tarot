import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CARDS, cardBySlug } from "@/data/cards";
import { PRACTICE_PRESET, PROGRESS_PRESET } from "@/data/landings";
import { SUITS, cardImage } from "@/data/types";
import { StaticCard } from "@/components/TarotCard";
import { JsonLd } from "@/components/JsonLd";
import { SITE } from "@/config/site";
import { pageSeo } from "@/lib/seo";
import styles from "./card.module.css";

type Params = { params: Promise<{ slug: string }> };

/** Карты, для которых есть отдельная статья о перевёрнутом положении. */
const CARD_GUIDES: Record<string, { href: string; label: string }> = {
  shut: { href: "/blog/perevernutye-karty-taro", label: "Перевёрнутые карты Таро: значение и как их читать" },
  sila: { href: "/blog/perevernutye-karty-taro", label: "Перевёрнутые карты Таро: значение и как их читать" },
  "pazh-kubkov": { href: "/blog/perevernutye-karty-taro", label: "Перевёрнутые карты Таро: значение и как их читать" },
};

const SITUATION_PATH = "/rasklad-na-situaciyu";

const READINGS = {
  day: { section: "upright", href: "/karta-dnya", label: "бесплатном раскладе «Карта дня»" },
  relationships: { section: "love", href: "/rasklad-na-otnosheniya", label: "бесплатном раскладе на отношения" },
  work: { section: "work", href: "/rasklad-na-rabotu", label: "бесплатном раскладе на работу и деньги" },
  situation: { section: "upright", href: SITUATION_PATH, label: "бесплатном раскладе на ситуацию" },
} as const;

const DAY_MEANINGS: Record<string, { upright: string; reversed: string }> = {
  "koroleva-zhezlov": {
    upright:
      "Королева Жезлов советует проявить инициативу. Вы с подругой уже месяц собираетесь встретиться? Попробуйте сегодня заменить привычное «Надо бы увидеться» на «Как насчёт завтрака в субботу?»",
    reversed:
      "карта напоминает, как легко принять паузу за отказ. Подруга прочитала сообщение и пока молчит. Что вы знаете наверняка, а что уже успели додумать?",
  },
};

type CardExample = {
  reading: keyof typeof READINGS;
  text: string;
  comparison?: {
    heading?: { id: string; title: string };
    upright: string;
    reversed: string;
    preset: { id: string; question: string };
  };
};

const EXAMPLES: Record<string, CardExample> = {
  shut: {
    reading: "day",
    text: "Если вы давно думаете о смене профессии, начните с вопроса «Как я могу попробовать себя в новом деле уже сегодня?»",
  },
  sila: {
    reading: "day",
    text: "На обидное сообщение так и тянет ответить колкостью. Возьмите паузу и обдумайте вопрос «Как мне спокойно сказать о том, что меня задело?»",
  },
  "pazh-kubkov": {
    reading: "relationships",
    text: "Сообщение «Я скучаю» уже набрано, но отправить его неловко. Для расклада подойдёт вопрос «Как мне рассказать о своих чувствах, не требуя немедленного ответа?»",
  },
  "chetverka-zhezlov": {
    reading: "relationships",
    text: "Вы собираетесь съехаться и уже выбираете мебель. Вопрос «О чём нам договориться до переезда, чтобы обоим было уютно дома?» поможет обсудить и повседневные привычки.",
  },
  "dvoyka-pentakley": {
    reading: "work",
    text: "В календаре две срочные задачи на одно утро. Разобраться с приоритетами поможет вопрос «Что мне важно сделать в первую очередь, а какой срок можно пересмотреть?»",
  },
  "pazh-pentakley": {
    reading: "work",
    text: "Вы учитесь фотографировать. В кофейне у дома вас просят снять десерты для меню.",
    comparison: {
      upright: "Вы предлагаете для пробы снять один эклер. Глазурь бликует. Вы чуть поворачиваете тарелку и делаете ещё один кадр.",
      reversed: "Вы откладываете ответ и выбираете уже четвёртый курс по фотографии. Камера пока лежит в шкафу.",
      preset: PRACTICE_PRESET,
    },
  },
  "rytsar-pentakley": {
    reading: "situation",
    text: "Вы решили переехать ещё полгода назад, но пока живёте в той же квартире. Что изменилось за это время?",
    comparison: {
      heading: { id: "progress", title: "Как отличить медленный прогресс от застоя?" },
      upright: "Месяц назад накоплений хватало только на залог. Теперь хватает и на первый месяц аренды. В субботу вы идёте смотреть квартиру.",
      reversed: "Нужная сумма уже на счёте. Вы в пятый раз пересчитываете расходы на переезд. А хозяйке квартиры с той самой солнечной кухней так и не позвонили.",
      preset: PROGRESS_PRESET,
    },
  },
  "devyatka-zhezlov": {
    reading: "work",
    text: "Отчёт почти готов, но от усталости вы читаете одну строку по три раза. Для расклада подойдёт вопрос «Какую часть проверки я могу доверить коллеге?»",
  },
  "devyatka-mechey": {
    reading: "situation",
    text: "Руководитель написал «Завтра поговорим», а вы уже мысленно ищете новую работу. Вернуться к фактам поможет вопрос «Что я точно знаю о предстоящем разговоре, а что додумываю?»",
  },
};

export const dynamicParams = false;

export function generateStaticParams() {
  return CARDS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const card = cardBySlug(slug);
  if (!card) return {};
  const title = `${card.name} — значение карты Таро`;
  const description = `${card.name}: ${card.keywords.join(", ")}. Значение в прямом и перевёрнутом положении, в любви, в работе и совет карты.`;
  return pageSeo({
    title,
    description,
    path: `/karty/${slug}`,
    type: "article",
    keywords: [card.name, ...card.keywords],
    image: { url: cardImage(slug, 640), width: 640, height: 1054, alt: `Карта Таро «${card.name}»` },
  });
}

export default async function CardPage({ params }: Params) {
  const { slug } = await params;
  const card = cardBySlug(slug);
  if (!card) notFound();

  const prev = CARDS[(card.id + CARDS.length - 1) % CARDS.length];
  const next = CARDS[(card.id + 1) % CARDS.length];
  const group = card.suit
    ? `Младший аркан, масть ${SUITS[card.suit].name}, стихия ${SUITS[card.suit].element}`
    : `Старший аркан ${card.numeral}`;
  const guide = CARD_GUIDES[card.slug];
  const dayMeaning = DAY_MEANINGS[card.slug];
  const example = EXAMPLES[card.slug];
  const comparison = example?.comparison;
  const reading = example && READINGS[example.reading];
  const inlineSection = comparison?.heading ? undefined : reading?.section;
  const exampleText = reading && (
    <>
      <p>{example.text}</p>
      {comparison ? (
        <>
          <p>
            <strong>Прямое положение.</strong> {comparison.upright}
          </p>
          <p>
            <strong>Перевёрнутое положение.</strong> {comparison.reversed}
          </p>
          <blockquote>{comparison.preset.question}</blockquote>
          <p>
            <Link href={`${reading.href}?preset=${comparison.preset.id}`}>Вытянуть три карты бесплатно</Link>
          </p>
        </>
      ) : (
        <p>
          В <Link href={reading.href}>{reading.label}</Link> вы сможете задать свой вопрос и вытянуть{" "}
          {example.reading === "day" ? "новую карту" : "три новые карты"}.
        </p>
      )}
    </>
  );
  const url = `${SITE.url}/karty/${card.slug}`;
  const thematic =
    card.suit === "cups"
      ? { href: READINGS.relationships.href, label: "Расклад на отношения" }
      : card.suit === "pentacles"
        ? { href: READINGS.work.href, label: "Расклад на работу и деньги" }
        : card.arcana === "major"
          ? { href: "/?topic=decision&spread=three", label: "Разобрать свой выбор" }
          : null;

  return (
    <article className={`page ${styles.wrap}`}>
      <nav className={styles.crumbs} aria-label="Навигационная цепочка">
        <Link href="/karty">Значения карт</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{card.name}</span>
      </nav>

      <div className={styles.layout}>
        <div className={styles.visual}>
          <StaticCard slug={card.slug} name={card.name} width="100%" eager sizes="(max-width: 760px) 64vw, 340px" />
        </div>

        <div className={styles.text}>
          <p className={styles.group}>{group}</p>
          <h1>{card.name}</h1>
          <p className={styles.scene}>{card.scene}</p>

          <dl className={styles.keywords}>
            <div>
              <dt>В прямом положении</dt>
              <dd>{card.keywords.join(", ")}</dd>
            </div>
            <div>
              <dt>В перевёрнутом</dt>
              <dd>{card.keywordsReversed.join(", ")}</dd>
            </div>
          </dl>

          <div className={`prose ${styles.prose}`}>
            <h2>Значение в прямом положении</h2>
            <p>{card.upright}</p>
            {inlineSection === "upright" && exampleText}
            <h2>Значение в перевёрнутом положении</h2>
            <p>{card.reversed}</p>
            {comparison?.heading && (
              <>
                <h2 id={comparison.heading.id}>{comparison.heading.title}</h2>
                {exampleText}
              </>
            )}
            {dayMeaning && (
              <>
                <h2 id="karta-dnya">{card.name} как карта дня</h2>
                <p>
                  <strong>В прямом положении</strong> {dayMeaning.upright}
                </p>
                <p>
                  <strong>В перевёрнутом положении</strong> {dayMeaning.reversed}
                </p>
                <p>
                  <Link href={READINGS.day.href}>Вытянуть новую карту дня бесплатно</Link>
                </p>
              </>
            )}
            <h2>В любви и отношениях</h2>
            <p>{card.love}</p>
            {inlineSection === "love" && exampleText}
            <h2 id={comparison && inlineSection === "work" ? "v-rabote" : undefined}>В работе и финансах</h2>
            <p>{card.work}</p>
            {inlineSection === "work" && exampleText}
            {reading?.href === SITUATION_PATH && thematic?.href === READINGS.work.href && (
              <p>
                <Link href={thematic.href}>{thematic.label}</Link>
              </p>
            )}
            <h2>Совет карты</h2>
            <blockquote>{card.advice}</blockquote>
            <h2>Вопрос для размышления</h2>
            <p>{card.question}</p>
          </div>

          {guide && (
            <p className={styles.guide}>
              Прямое и перевёрнутое положение этой карты и ещё двух разобраны в статье{" "}
              <Link href={guide.href}>{guide.label}</Link>.
            </p>
          )}

          {reading?.href !== SITUATION_PATH && (
            <div className={styles.cta}>
              <p>Как эта карта говорит о вашей ситуации? Задайте вопрос и вытяните свои карты.</p>
              <div className={styles.ctaActions}>
                <Link href={SITUATION_PATH} className="btn btn-primary">
                  Разобрать ситуацию на 3 картах
                </Link>
                {thematic && thematic.href !== reading?.href && (
                  <Link href={thematic.href} className={styles.ctaMore}>
                    {thematic.label}
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <nav className={styles.pager} aria-label="Соседние карты">
        <Link href={`/karty/${prev.slug}`} rel="prev">
          <span className={styles.pagerLabel}>Предыдущая карта</span>
          <span className={styles.pagerName}>{prev.name}</span>
        </Link>
        <Link href={`/karty/${next.slug}`} rel="next" className={styles.pagerNext}>
          <span className={styles.pagerLabel}>Следующая карта</span>
          <span className={styles.pagerName}>{next.name}</span>
        </Link>
      </nav>

      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Article",
              headline: `${card.name} — значение карты Таро`,
              description: card.upright,
              image: `${SITE.url}${cardImage(card.slug, 640)}`,
              inLanguage: "ru",
              mainEntityOfPage: url,
              author: { "@type": "Organization", name: SITE.name },
              publisher: { "@type": "Organization", name: SITE.name },
            },
            {
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: "Значения карт", item: `${SITE.url}/karty` },
                { "@type": "ListItem", position: 2, name: card.name, item: url },
              ],
            },
          ],
        }}
      />
    </article>
  );
}

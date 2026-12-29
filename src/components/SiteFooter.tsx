import Link from "next/link";
import { SITE } from "@/config/site";
import { SELLER } from "@/config/seller";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={`page ${styles.inner}`}>
        <div className={styles.about}>
          <p className={styles.brand}>{SITE.name}</p>
          <p className={styles.motto}>
            Таро здесь — зеркало для размышлений, а не предсказание судьбы. Карты помогают увидеть ситуацию яснее, а
            решения остаются за вами.
          </p>
          <a className={styles.telegram} href={SITE.telegramChannel} target="_blank" rel="noopener noreferrer">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 10.5 22 3l-5 18-6.5-5-3 2.5V13L2 10.5Z" />
              <path d="M7.5 13 17 7l-6.5 9" />
            </svg>
            Канал в Telegram
            <span className="visually-hidden"> (откроется в новой вкладке)</span>
          </a>
        </div>
        <nav className={styles.nav} aria-label="Разделы сайта">
          <Link href="/">Сделать расклад</Link>
          <Link href="/karty">Значения карт</Link>
          <Link href="/blog">Блог</Link>
          <Link href="/dnevnik">Дневник раскладов</Link>
        </nav>
        <nav className={styles.nav} aria-label="Правовая информация">
          <p className={styles.navTitle}>Правовая информация</p>
          <Link href="/oferta">Публичная оферта</Link>
          <Link href="/privacy">Политика конфиденциальности</Link>
          <div className={styles.seller}>
            <p>Самозанятая {SELLER.fullName}</p>
            <p>ИНН {SELLER.inn}</p>
            <p>{SELLER.email}</p>
          </div>
        </nav>
      </div>
      <div className={`page ${styles.fine}`}>
        <p>
          Трактовки носят развлекательный и рефлексивный характер и не заменяют консультацию врача, юриста или финансового
          специалиста.
        </p>
        <p>
          Иллюстрации — колода Райдера–Уэйта (художница Памела Колман Смит, 1909), общественное достояние; сканы из{" "}
          <a href="https://commons.wikimedia.org/wiki/Category:Rider-Waite_tarot_deck" rel="noopener" target="_blank">
            Wikimedia Commons
          </a>
          .
        </p>
      </div>
    </footer>
  );
}

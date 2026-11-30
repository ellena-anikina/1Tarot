"use client";

// Экран оплаты: карты уже легли и открыты. Платная часть — персональная трактовка по вопросу.
// Цена была видна ещё при выборе расклада. На экране только то, что помогает решиться:
// польза, кнопка и одна строка доверия — без ссылок, уводящих с экрана.
// Единственная ссылка — на оферту (её принимают оплатой); она открывается в новой вкладке.

import Link from "next/link";
import { SPREADS, type SpreadId } from "@/data/spreads";
import { formatRub } from "@/config/pricing";
import styles from "./reading.module.css";

export interface PayState {
  status: "idle" | "creating" | "error";
  message?: string;
}

interface Props {
  spreadId: SpreadId;
  amount: number;
  /** тестовая оплата — деньги не списываются */
  test: boolean;
  state: PayState;
  /** почему снова экран оплаты: отменили, банк отклонил, не подтвердилось */
  notice: string | null;
  /** у заказа есть токен — оплату можно проверить, не создавая второй заказ */
  canCheck: boolean;
  /** проверка уже идёт */
  checking: boolean;
  onCheck: () => void;
  onPay: () => void;
}

export function Paywall({ spreadId, amount, test, state, notice, canCheck, checking, onCheck, onPay }: Props) {
  const creating = state.status === "creating";

  return (
    <section className={styles.paywall} aria-labelledby="paywall-title">
      <p className={styles.paywallEyebrow}>Карты легли</p>
      <h2 id="paywall-title" className={styles.paywallTitle}>
        Персональная трактовка
      </h2>
      <p className={styles.paywallLead}>
        {SPREADS[spreadId].promise} В конце — совет и вопрос для размышления.
      </p>

      {notice && (
        <p className={styles.paywallNotice} role="status">
          {notice}
        </p>
      )}
      {state.status === "error" && state.message && (
        <p className={styles.paywallNotice} role="alert">
          {state.message}
        </p>
      )}

      {canCheck && (
        <button
          type="button"
          className={`btn btn-primary ${styles.payButton}`}
          onClick={onCheck}
          disabled={checking || creating}
        >
          {checking ? "Проверяем оплату…" : "Проверить оплату"}
        </button>
      )}
      <button
        type="button"
        className={`btn ${canCheck ? "btn-quiet" : "btn-primary"} ${styles.payButton}`}
        onClick={onPay}
        disabled={creating || checking}
      >
        {creating ? "Переходим к оплате…" : `${canCheck ? "Оплатить заново" : "Оплатить"} ${formatRub(amount)}`}
      </button>
      {canCheck && (
        <p className={styles.payMeta}>
          Если вы уже оплатили, сначала проверьте оплату: повторная кнопка создаст новый заказ.
        </p>
      )}
      <p className={styles.payMeta}>СБП или карта · не пришла трактовка — вернём деньги</p>
      <p className={styles.payOffer}>
        Оплачивая, вы принимаете условия{" "}
        <Link href="/oferta" target="_blank" rel="noopener">
          оферты
        </Link>
        .
      </p>
      {test && <p className={styles.payTest}>Сейчас оплата тестовая: деньги не списываются.</p>}
    </section>
  );
}

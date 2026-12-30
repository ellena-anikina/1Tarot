"use client";

import type { SpreadId } from "@/data/spreads";
import styles from "./reading.module.css";

export function WaitingNote({ spreadId }: { spreadId: SpreadId }) {
  const wait = spreadId === "celtic"
    ? "Глубокий разбор может занимать до минуты."
    : "Трактовка обычно готова меньше чем за минуту.";

  return (
    <div className={styles.waiting} role="status">
      <svg className={styles.loader} viewBox="0 0 48 48" aria-hidden="true">
        <circle className={styles.loaderRing} cx="24" cy="24" r="17" />
        <g className={styles.loaderOrbit}>
          <path className={styles.loaderStar} d="M24 1.5Q24 7 29.5 7Q24 7 24 12.5Q24 7 18.5 7Q24 7 24 1.5Z" />
        </g>
        <path className={styles.loaderCore} d="M24 16Q24 24 32 24Q24 24 24 32Q24 24 16 24Q24 24 24 16Z" />
      </svg>
      <p className={styles.waitingTitle}>Карты складываются в историю…</p>
      <p className={styles.waitingPhrase}>{wait}</p>
    </div>
  );
}

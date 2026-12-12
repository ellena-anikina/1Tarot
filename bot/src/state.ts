// Хранилище состояния бота: люди, заказы, кеш file_id. Один файл JSON — базы данных в проекте нет.
// Запись отложенная (не чаще раза в 0,4 с) и атомарная: сначала временный файл, затем переименование,
// чтобы сбой посреди записи не испортил данные.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { DrawnCard } from "@/data/types";
import type { SpreadId } from "@/data/spreads";
import type { TopicId } from "@/data/topics";
import { FREE_READINGS_PER_DAY } from "./config";
import { DATA_DIR } from "./paths";

export type Step = "idle" | "question" | "ready";

/** Черновик расклада: что человек выбрал, но ещё не оплатил. */
export interface Draft {
  spreadId: SpreadId;
  topicId: TopicId | null;
  question: string;
  cards?: DrawnCard[];
}

export interface User {
  id: number;
  createdAt: string;
  lastAt: string;
  step: Step;
  draft?: Draft;
  /** день (по Москве) и сколько бесплатных подсказок в нём уже использовано */
  freeDay?: string;
  freeUsed?: number;
  readings?: number;
  /** язык/имя не храним: обращение без рода */
}

export type OrderStatus = "pending" | "paid" | "refunded";

export interface Order {
  id: string;
  userId: number;
  spreadId: SpreadId;
  topicId: TopicId | null;
  question: string;
  cards: DrawnCard[];
  /** цена в звёздах на момент выставления счёта */
  stars: number;
  status: OrderStatus;
  createdAt: string;
  paidAt?: string;
  refundedAt?: string;
  /** telegram_payment_charge_id — по нему возвращаются звёзды */
  chargeId?: string;
  /** расклад сохранён в дневнике */
  journalId?: string;
}

interface DbShape {
  version: 1;
  users: Record<string, User>;
  orders: Record<string, Order>;
  /** file_id картинок в Telegram: отправляем файл один раз, дальше — по ссылке */
  fileIds: Record<string, string>;
}

const EMPTY: DbShape = { version: 1, users: {}, orders: {}, fileIds: {} };

/** День по Москве — «2026-12-08». Граница бесплатной подсказки — московская полночь. */
export function moscowDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(now);
}

export class Store {
  private db: DbShape = structuredClone(EMPTY);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private dirty = false;

  constructor(private readonly file: string = path.join(DATA_DIR, "state.json")) {}

  static async open(file?: string): Promise<Store> {
    const store = new Store(file);
    await store.load();
    return store;
  }

  private async load(): Promise<void> {
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as Partial<DbShape>;
      this.db = {
        version: 1,
        users: parsed.users ?? {},
        orders: parsed.orders ?? {},
        fileIds: parsed.fileIds ?? {},
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        // Файл есть, но не читается — не затираем его, откладываем в сторону.
        const backup = `${this.file}.broken-${Date.now()}`;
        await rename(this.file, backup).catch(() => undefined);
        console.warn(`[bot] Повреждённое хранилище отложено в ${backup}, начинаем с чистого`);
      }
      this.db = structuredClone(EMPTY);
    }
  }

  /** Отложенная запись: частая перезапись файла не нужна. */
  private scheduleSave(): void {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.writeNow();
    }, 400);
  }

  private async writeNow(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    const snapshot = JSON.stringify(this.db);
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, snapshot, "utf8");
      await rename(tmp, this.file);
    });
    try {
      await this.writing;
    } catch (err) {
      console.error("[bot] Не удалось сохранить состояние:", err);
      this.dirty = true;
    }
  }

  /** Записать изменения немедленно — при остановке бота. */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.writeNow();
    await this.writing;
  }

  user(id: number, now: Date = new Date()): User {
    const key = String(id);
    let user = this.db.users[key];
    if (!user) {
      user = { id, createdAt: now.toISOString(), lastAt: now.toISOString(), step: "idle" };
      this.db.users[key] = user;
      this.scheduleSave();
    }
    user.lastAt = now.toISOString();
    return user;
  }

  /** Сколько бесплатных подсказок осталось сегодня. */
  freeLeft(user: User, now: Date = new Date()): number {
    const day = moscowDay(now);
    if (user.freeDay !== day) {
      if (user.freeDay !== undefined || user.freeUsed) this.scheduleSave();
      user.freeDay = day;
      user.freeUsed = 0;
    }
    return Math.max(0, FREE_READINGS_PER_DAY - (user.freeUsed ?? 0));
  }

  /** Занимает бесплатное место на сегодня; false — бесплатных больше нет. */
  takeFree(user: User, now: Date = new Date()): boolean {
    if (this.freeLeft(user, now) <= 0) return false;
    user.freeUsed = (user.freeUsed ?? 0) + 1;
    this.scheduleSave();
    return true;
  }

  /** Вернуть бесплатное место: трактовка не получилась, как и на сайте. */
  returnFree(user: User): void {
    if ((user.freeUsed ?? 0) > 0) {
      user.freeUsed = (user.freeUsed ?? 0) - 1;
      this.scheduleSave();
    }
  }

  /** Отметить, что данные человека изменились вне методов хранилища (шаг, черновик). */
  changed(): void {
    this.scheduleSave();
  }

  createOrder(input: {
    userId: number;
    spreadId: SpreadId;
    topicId: TopicId | null;
    question: string;
    cards: DrawnCard[];
    stars: number;
    now?: Date;
  }): Order {
    const order: Order = {
      id: randomUUID(),
      userId: input.userId,
      spreadId: input.spreadId,
      topicId: input.topicId,
      question: input.question,
      cards: input.cards,
      stars: input.stars,
      status: "pending",
      createdAt: (input.now ?? new Date()).toISOString(),
    };
    this.db.orders[order.id] = order;
    this.scheduleSave();
    return order;
  }

  order(id: string): Order | undefined {
    return this.db.orders[id];
  }

  markPaid(order: Order, chargeId: string, now: Date = new Date()): void {
    order.status = "paid";
    order.chargeId = chargeId;
    order.paidAt = now.toISOString();
    this.scheduleSave();
  }

  markRefunded(order: Order, now: Date = new Date()): void {
    order.status = "refunded";
    order.refundedAt = now.toISOString();
    this.scheduleSave();
  }

  /** Забыть человека: вопрос, карты и дневник удаляются. Записи об оплатах остаются для учёта. */
  forget(userId: number): void {
    const user = this.db.users[String(userId)];
    if (user) {
      user.step = "idle";
      user.draft = undefined;
      this.scheduleSave();
    }
    for (const order of Object.values(this.db.orders)) {
      if (order.userId !== userId) continue;
      order.question = "";
      order.topicId = null;
      order.cards = [];
    }
    this.scheduleSave();
  }

  countReadings(userId: number): void {
    const user = this.db.users[String(userId)];
    if (!user) return;
    user.readings = (user.readings ?? 0) + 1;
    this.scheduleSave();
  }

  fileId(key: string): string | undefined {
    return this.db.fileIds[key];
  }

  rememberFileId(key: string, fileId: string): void {
    if (this.db.fileIds[key] === fileId) return;
    this.db.fileIds[key] = fileId;
    this.scheduleSave();
  }

  stats(now: Date = new Date()): {
    users: number;
    readings: number;
    today: number;
    orders: number;
    stars: number;
    refunded: number;
  } {
    const users = Object.values(this.db.users);
    const orders = Object.values(this.db.orders);
    const day = moscowDay(now);
    return {
      users: users.length,
      readings: users.reduce((sum, u) => sum + (u.readings ?? 0), 0),
      today: orders.filter((o) => o.paidAt && moscowDay(new Date(o.paidAt)) === day).length,
      orders: orders.filter((o) => o.status !== "pending").length,
      stars: orders.filter((o) => o.status === "paid").reduce((sum, o) => sum + o.stars, 0),
      refunded: orders.filter((o) => o.status === "refunded").length,
    };
  }

  /** Для тестов и отладки: всё содержимое. */
  dump(): Readonly<DbShape> {
    return this.db;
  }
}

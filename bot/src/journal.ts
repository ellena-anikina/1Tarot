// Дневник раскладов. В отличие от сайта (там дневник живёт в браузере) бот хранит его на сервере:
// иначе расклад не открыть с другого устройства. Один файл на человека — состояние бота остаётся
// маленьким, а список раскладов читается только тогда, когда его открывают.
//
// Дневник удаляется командой /forget; записи об оплатах при этом остаются — их требует учёт.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DrawnCard } from "@/data/types";
import type { SpreadId } from "@/data/spreads";
import type { TopicId } from "@/data/topics";
import { JOURNAL_LIMIT } from "./config";
import { DATA_DIR } from "./paths";

export interface JournalEntry {
  id: string;
  at: string;
  spreadId: SpreadId;
  topicId: TopicId | null;
  question: string;
  cards: DrawnCard[];
  text: string;
}

/** Длинную трактовку в дневник кладём целиком, но с потолком — на случай аномально длинного ответа. */
const TEXT_LIMIT = 14_000;

export const newEntryId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class Journal {
  constructor(private readonly dir: string = path.join(DATA_DIR, "journal")) {}

  private file(userId: number): string {
    return path.join(this.dir, `${userId}.json`);
  }

  async list(userId: number): Promise<JournalEntry[]> {
    try {
      const raw = await readFile(this.file(userId), "utf8");
      const parsed = JSON.parse(raw) as JournalEntry[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async get(userId: number, id: string): Promise<JournalEntry | undefined> {
    return (await this.list(userId)).find((e) => e.id === id);
  }

  async add(userId: number, entry: JournalEntry): Promise<void> {
    const entries = await this.list(userId);
    const next = [{ ...entry, text: entry.text.slice(0, TEXT_LIMIT) }, ...entries.filter((e) => e.id !== entry.id)].slice(
      0,
      JOURNAL_LIMIT,
    );
    await this.write(userId, next);
  }

  async remove(userId: number, id: string): Promise<boolean> {
    const entries = await this.list(userId);
    const next = entries.filter((e) => e.id !== id);
    if (next.length === entries.length) return false;
    await this.write(userId, next);
    return true;
  }

  /** Удалить дневник целиком (команда /forget). */
  async clear(userId: number): Promise<void> {
    await this.write(userId, []);
  }

  private async write(userId: number, entries: JournalEntry[]): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = this.file(userId);
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(entries), "utf8");
    await rename(tmp, file);
  }
}

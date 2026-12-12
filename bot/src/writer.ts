// Живой вывод трактовки в чат. Пока модель пишет, одно и то же сообщение правится
// по мере поступления текста (не чаще раза в 1,2 с — чтобы не упереться в лимиты Telegram),
// а когда текст перестаёт помещаться — открывается следующее сообщение.

import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { MESSAGE_LIMIT, splitMarkdown, toPlainText, toTelegramHtml } from "./html";

const THROTTLE_MS = 1200;

const isNotModified = (err: unknown): boolean =>
  err instanceof GrammyError && /message is not modified/i.test(err.description);

const isParseError = (err: unknown): boolean =>
  err instanceof GrammyError && /can't parse entities|unsupported start tag|can't find end tag/i.test(err.description);

export class ReadingWriter {
  private ids: number[] = [];
  private text = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();
  private lastFlushAt = 0;
  private closed = false;

  constructor(
    private readonly api: Api,
    private readonly chatId: number,
  ) {}

  get content(): string {
    return this.text;
  }

  get messageIds(): readonly number[] {
    return this.ids;
  }

  /** Первое сообщение — то, что человек видит, пока модель думает. */
  async open(text: string): Promise<void> {
    const message = await this.api.sendMessage(this.chatId, text, { link_preview_options: { is_disabled: true } });
    this.ids.push(message.message_id);
  }

  feed(delta: string): void {
    if (this.closed || !delta) return;
    this.text += delta;
    const since = Date.now() - this.lastFlushAt;
    if (since >= THROTTLE_MS) void this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, THROTTLE_MS - since);
    }
  }

  /** Последняя правка: дописываем остаток и больше не трогаем сообщения. */
  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.flush();
  }

  /** Трактовка не получилась: заменяем сообщение с ожиданием на понятный текст (с кнопками). */
  async replace(text: string, markup?: InlineKeyboard): Promise<void> {
    this.closed = true;
    this.text = "";
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      if (this.ids.length) {
        await this.api.editMessageText(this.chatId, this.ids[0], text, {
          link_preview_options: { is_disabled: true },
          reply_markup: markup,
        });
      } else {
        const message = await this.api.sendMessage(this.chatId, text, {
          link_preview_options: { is_disabled: true },
          reply_markup: markup,
        });
        this.ids.push(message.message_id);
      }
    } catch (err) {
      if (!isNotModified(err)) console.warn("[bot] Не удалось показать сообщение об ошибке:", (err as Error).message);
    }
  }

  private async flush(): Promise<void> {
    if (!this.text.trim()) return;
    this.lastFlushAt = Date.now();
    this.queue = this.queue.then(() => this.render()).catch((err) => {
      console.error("[bot] Не удалось показать часть трактовки:", err);
    });
    await this.queue;
  }

  private async render(): Promise<void> {
    const chunks = splitMarkdown(this.text);
    for (let i = 0; i < chunks.length; i += 1) {
      // Готовые сообщения не трогаем: границы кусков при дописывании не меняются.
      if (i < this.ids.length - 1) continue;
      const html = toTelegramHtml(chunks[i]);
      const plain = toPlainText(chunks[i]);
      const body = html.length <= MESSAGE_LIMIT ? html : plain;
      if (i < this.ids.length) {
        await this.editSafe(this.ids[i], body, plain);
      } else {
        const id = await this.sendSafe(body, plain);
        if (!id) return;
        this.ids.push(id);
      }
    }
  }

  private async sendSafe(html: string, plain: string): Promise<number | null> {
    try {
      const message = await this.api.sendMessage(this.chatId, html, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
      return message.message_id;
    } catch (err) {
      if (!isParseError(err)) throw err;
      const message = await this.api.sendMessage(this.chatId, plain, { link_preview_options: { is_disabled: true } });
      return message.message_id;
    }
  }

  private async editSafe(messageId: number, html: string, plain: string): Promise<void> {
    try {
      await this.api.editMessageText(this.chatId, messageId, html, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
    } catch (err) {
      if (isNotModified(err)) return;
      if (isParseError(err)) {
        await this.api
          .editMessageText(this.chatId, messageId, plain, { link_preview_options: { is_disabled: true } })
          .catch(() => undefined);
        return;
      }
      console.warn("[bot] Не удалось обновить сообщение с трактовкой:", (err as Error).message);
    }
  }
}

/**
 * Показывает в чате «печатает…», пока идёт работа над трактовкой. Telegram гасит этот значок
 * через пять секунд, поэтому отправляем его заново. Возвращает функцию остановки.
 */
export function keepTyping(api: Api, chatId: number): () => void {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    void api.sendChatAction(chatId, "typing").catch(() => undefined);
  };
  tick();
  const timer = setInterval(tick, 4500);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

// Сценарии бота: меню, выбор расклада, вопрос, карты, оплата и трактовка.
// Здесь только «что происходит в чате»; трактовку пишет ai.ts, оплату — payments.ts,
// хранение — state.ts и journal.ts.

import { Bot, InlineKeyboard, InputFile, type Context } from "grammy";
import { SPREAD_LIST, SPREADS, type SpreadId } from "@/data/spreads";
import { TOPICS, TOPIC_BY_ID, type TopicId } from "@/data/topics";
import { parseReadingRequest } from "@/lib/reading-protocol";
import { allowReading } from "@/lib/ai/rate-limit";
import type { DrawnCard } from "@/data/types";
import { generateReading, aiConfigured, logReadings } from "./ai";
import {
  FEATURED_SPREAD_ID,
  FREE_READINGS_PER_DAY,
  FREE_SPREAD_ID,
  JOURNAL_PAGE,
  OWNER_IDS,
  QUESTION_MAX_LENGTH,
  starsFor,
} from "./config";
import { cardById, cardCaption, cardFileKey, cardImage, drawCards } from "./deck";
import { splitMarkdown, toTelegramHtml } from "./html";
import { Journal, newEntryId, type JournalEntry } from "./journal";
import { CARD_BACK, WELCOME_IMAGE } from "./paths";
import { CURRENCY, checkPreCheckout, refundOrder, sendReadingInvoice } from "./payments";
import { Store, type Order, type User } from "./state";
import { T, cardsWord, formatDate, price, spreadButtonLabel, spreadTitle, topicButton } from "./texts";
import type { BotInfo, SentMessage } from "./types";
import { short, sleep } from "./util";
import { keepTyping, ReadingWriter } from "./writer";

export interface BotDeps {
  store: Store;
  journal?: Journal;
  now?: () => Date;
}

type Ctx = Context;

/** Расклад, который сейчас пишется: второй такой же одновременно не запускаем. */
const busy = new Set<number>();

const html = (markup?: InlineKeyboard) => ({
  parse_mode: "HTML" as const,
  link_preview_options: { is_disabled: true },
  ...(markup ? { reply_markup: markup } : {}),
});

const menuKeyboard = (freeLeft: number = FREE_READINGS_PER_DAY): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  if (freeLeft > 0) {
    keyboard.text("Карта дня · бесплатно", "card").row().text("Сделать расклад", "new").row();
  } else {
    keyboard.text("Сделать расклад", "new").row().text(`Карта дня · ${price("one")}`, "card").row();
  }
  return keyboard.text("Мои расклады", "journal").text("Как это работает", "help");
};

const spreadsKeyboard = (freeLeft: number): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  for (const spread of SPREAD_LIST) keyboard.text(spreadButtonLabel(spread.id, freeLeft), `sp:${spread.id}`).row();
  return keyboard.text("Назад", "menu");
};

const topicsKeyboard = (): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  const topics = TOPICS.filter((topic) => topic.id !== "day");
  topics.forEach((topic, index) => {
    keyboard.text(topicButton(topic.id), `tp:${topic.id}`);
    if (index % 2 === 1) keyboard.row();
  });
  if (topics.length % 2 === 1) keyboard.row();
  return keyboard.text("Без вопроса", "tpn").row().text("Назад", "new");
};

const drawKeyboard = (): InlineKeyboard =>
  new InlineKeyboard()
    .text("Перемешать колоду", "draw")
    .row()
    .text("Изменить вопрос", "editq")
    .row()
    .text("Назад", "new");

const afterReadingKeyboard = (spreadId?: SpreadId, freeLeft = 0): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  if (spreadId === "one") {
    return keyboard
      .text(`Разобрать глубже · 3 карты (${price("three")})`, "up:three")
      .row()
      .text("Другой расклад", "new")
      .text("Мои расклады", "journal");
  }
  if (spreadId === "three") {
    const clarifyPrice = freeLeft > 0 ? "бесплатно" : price("one");
    return keyboard
      .text(`Уточнить ответ · 1 карта (${clarifyPrice})`, "up:one")
      .row()
      .text("Новый расклад", "new")
      .text("Мои расклады", "journal");
  }
  return keyboard.text("Новый расклад", "new").row().text("Мои расклады", "journal");
};

const failedKeyboard = (orderId?: string): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  keyboard.text("Повторить трактовку", orderId ? `again:${orderId}` : "again").row();
  if (orderId) keyboard.text("Вернуть звёзды", `refund:${orderId}`).row();
  return keyboard.text("Новый расклад", "new");
};

const forgetKeyboard = (): InlineKeyboard =>
  new InlineKeyboard().text("Удалить", "forget:yes").row().text("Отмена", "menu");

export function createBot(token: string, deps: BotDeps & { botInfo?: BotInfo }): Bot {
  const store = deps.store;
  const journal = deps.journal ?? new Journal();
  const now = deps.now ?? (() => new Date());
  const bot = new Bot(token, deps.botInfo ? { botInfo: deps.botInfo } : {});

  const userOf = (ctx: Ctx): User | undefined => {
    const id = ctx.from?.id;
    return id ? store.user(id, now()) : undefined;
  };
  const chatIdOf = (ctx: Ctx): number | undefined => ctx.chat?.id ?? ctx.from?.id;
  const freeLeftOf = (ctx: Ctx): number => {
    const user = userOf(ctx);
    return user ? store.freeLeft(user, now()) : FREE_READINGS_PER_DAY;
  };
  const menuFor = (ctx: Ctx): InlineKeyboard => menuKeyboard(freeLeftOf(ctx));

  /** Ответ на нажатие кнопки: Telegram ждёт его, иначе на кнопке крутится «часики». */
  const ack = async (ctx: Ctx, text?: string): Promise<void> => {
    if (!ctx.callbackQuery) return;
    await ctx.answerCallbackQuery(text ? { text } : undefined).catch(() => undefined);
  };

  // ── меню ───────────────────────────────────────────────────────────────────────────────────

  async function showMenu(ctx: Ctx): Promise<void> {
    await ctx.reply(T.menu(), html(menuFor(ctx)));
  }

  async function showWelcome(ctx: Ctx, freeLeft: number): Promise<void> {
    const chatId = chatIdOf(ctx);
    const keyboard = menuKeyboard(freeLeft);
    if (!chatId) {
      await ctx.reply(T.welcome(), html(keyboard));
      return;
    }
    try {
      const message = await ctx.api.sendPhoto(
        chatId,
        photoInput(store.fileId("brand:welcome"), WELCOME_IMAGE, "welcome.jpg"),
        {
          caption: T.welcome(),
          parse_mode: "HTML",
          reply_markup: keyboard,
        },
      );
      rememberPhoto(message, "brand:welcome");
    } catch (err) {
      console.warn("[bot] Не удалось отправить обложку приветствия:", (err as Error).message);
      await ctx.reply(T.welcome(), html(keyboard));
    }
  }

  async function showSpreads(ctx: Ctx, user: User): Promise<void> {
    const freeLeft = store.freeLeft(user, now());
    await ctx.reply(T.spreads(freeLeft), html(spreadsKeyboard(freeLeft)));
  }

  async function showQuestion(ctx: Ctx, user: User, spreadId: SpreadId, prompt?: string): Promise<void> {
    // Уже написанный вопрос не теряем: человек мог написать его до выбора расклада.
    const keep = user.draft?.question.trim() ?? "";
    user.draft = { spreadId, topicId: keep ? (user.draft?.topicId ?? null) : null, question: keep };
    user.step = "question";
    store.changed();
    await ctx.reply(prompt ?? T.askQuestion(spreadId), html(topicsKeyboard()));
  }

  async function showReady(ctx: Ctx, user: User): Promise<void> {
    const draft = user.draft;
    if (!draft) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    user.step = "ready";
    store.changed();
    await ctx.reply(T.questionAccepted(draft.question, draft.spreadId), html(drawKeyboard()));
  }

  /** Карта дня — бесплатная подсказка дня: одна карта и готовый вопрос из темы «Карта дня». */
  async function startCardOfDay(ctx: Ctx, user: User): Promise<void> {
    const topic = TOPIC_BY_ID.day;
    user.draft = { spreadId: "one", topicId: "day", question: topic.question };
    await showReady(ctx, user);
  }

  // ── карты ──────────────────────────────────────────────────────────────────────────────────

  const photoInput = (fileId: string | undefined, file: string, name: string) =>
    fileId ?? new InputFile(file, name);

  function rememberPhoto(message: SentMessage, key: string): void {
    const sizes = message.photo;
    if (!sizes?.length) return;
    store.rememberFileId(key, sizes[sizes.length - 1].file_id);
  }

  async function sendCardBack(api: Bot["api"], chatId: number): Promise<SentMessage> {
    const message = await api.sendPhoto(chatId, photoInput(store.fileId("card:back"), CARD_BACK, "card-back.jpg"), {
      caption: T.shuffling(),
    });
    rememberPhoto(message, "card:back");
    return message;
  }

  async function sendCards(api: Bot["api"], chatId: number, cards: DrawnCard[], spreadId: SpreadId): Promise<void> {
    const mediaFor = (card: DrawnCard) =>
      photoInput(store.fileId(cardFileKey(card.id)), cardImage(card.id), `${cardById(card.id).slug}.jpg`);

    if (cards.length === 1) {
      const message = await api.sendPhoto(chatId, mediaFor(cards[0]), {
        caption: cardCaption(0, cards[0], spreadId),
      });
      rememberPhoto(message, cardFileKey(cards[0].id));
      return;
    }

    try {
      const messages = await api.sendMediaGroup(
        chatId,
        cards.map((card, index) => ({
          type: "photo" as const,
          media: mediaFor(card),
          caption: cardCaption(index, card, spreadId),
        })),
      );
      messages.forEach((message, index) => rememberPhoto(message, cardFileKey(cards[index].id)));
    } catch (err) {
      // Альбом может не пройти (например, из-за размера) — отправляем по одной.
      console.warn("[bot] Альбом не отправился, отправляю карты по одной:", (err as Error).message);
      for (let index = 0; index < cards.length; index += 1) {
        const message = await api.sendPhoto(chatId, mediaFor(cards[index]), {
          caption: cardCaption(index, cards[index], spreadId),
        });
        rememberPhoto(message, cardFileKey(cards[index].id));
      }
    }
  }

  // ── оплата ─────────────────────────────────────────────────────────────────────────────────

  async function startPayment(ctx: Ctx, user: User, draft: NonNullable<User["draft"]>): Promise<void> {
    const chatId = chatIdOf(ctx);
    if (!chatId || !draft.cards?.length) return;

    // Модели нет вовсе — за базовую трактовку не берём звёзды, а честно предупреждаем.
    if (!aiConfigured()) {
      await ctx.reply(T.noAiNotice(), html());
      await runReading(ctx, {
        userId: user.id,
        spreadId: draft.spreadId,
        topicId: draft.topicId,
        question: draft.question,
        cards: draft.cards,
      });
      return;
    }

    const order = store.createOrder({
      userId: user.id,
      spreadId: draft.spreadId,
      topicId: draft.topicId,
      question: draft.question,
      cards: draft.cards,
      stars: starsFor(draft.spreadId),
      now: now(),
    });
    await ctx.reply(T.paywall(draft.spreadId), html());
    await sendReadingInvoice(ctx.api, chatId, order);
  }

  // ── трактовка ──────────────────────────────────────────────────────────────────────────────

  interface ReadingJob {
    userId: number;
    spreadId: SpreadId;
    topicId: TopicId | null;
    question: string;
    cards: DrawnCard[];
    order?: Order;
    free?: boolean;
  }

  async function runReading(ctx: Ctx, job: ReadingJob): Promise<void> {
    const chatId = chatIdOf(ctx);
    if (!chatId) return;
    if (busy.has(job.userId)) {
      await ctx.reply(T.busy(), html());
      return;
    }

    const user = store.user(job.userId, now());
    const free = job.free && job.spreadId === FREE_SPREAD_ID;
    if (!job.order && !allowReading(`tg:${job.userId}`)) {
      await ctx.reply(T.limitHourly(), html(afterReadingKeyboard()));
      return;
    }

    busy.add(job.userId);
    const api = ctx.api;
    const stopTyping = keepTyping(api, chatId);
    const writer = new ReadingWriter(api, chatId);
    const abort = new AbortController();
    const guard = setTimeout(() => abort.abort(), 180_000);

    try {
      await writer.open(T.writing(job.spreadId, Boolean(job.order)));

      const parsed = parseReadingRequest({
        question: job.question,
        topicId: job.topicId,
        spreadId: job.spreadId,
        cards: job.cards,
      });
      if (!parsed.ok) {
        await writer.replace(parsed.error, menuFor(ctx));
        if (free) store.returnFree(user);
        return;
      }

      const result = await generateReading(parsed.value, {
        onDelta: (text) => writer.feed(text),
        signal: abort.signal,
        log: logReadings(),
      });
      await writer.close();

      const empty = !result.text.trim();
      const failed = result.broken || empty;
      // Оплаченный расклад, а персональной трактовки нет: показываем базовую, но оставляем
      // человеку выбор — повторить бесплатно или вернуть звёзды (как на сайте).
      const paidBaseline = Boolean(job.order) && result.fallback;
      if (failed || paidBaseline) {
        if (free) store.returnFree(user);
        const message = job.order ? (paidBaseline ? T.failedPaidBaseline() : T.failedPaid()) : T.failedFree();
        if (empty) await writer.replace(message, failedKeyboard(job.order?.id));
        else await ctx.reply(message, html(failedKeyboard(job.order?.id)));
        return;
      }

      if (result.mode === "demo") {
        await ctx.reply(T.demoNote(), html());
        if (free && result.fallback) store.returnFree(user);
      }

      const entry: JournalEntry = {
        id: newEntryId(),
        at: now().toISOString(),
        spreadId: job.spreadId,
        topicId: job.topicId,
        question: job.question,
        cards: job.cards,
        text: result.text,
      };
      await journal.add(job.userId, entry);
      store.countReadings(job.userId);
      if (job.order) {
        job.order.journalId = entry.id;
        store.changed();
      }

      await ctx.reply(T.done(job.spreadId), html(afterReadingKeyboard(job.spreadId, store.freeLeft(user, now()))));
      console.info(
        `[bot] Расклад «${spreadTitle(job.spreadId)}» (${job.cards.length} ${cardsWord(job.cards.length)}) — ` +
          `${result.mode === "ai" ? "ИИ" : "базовая трактовка"}${result.model ? `, ${result.model}` : ""}`,
      );
    } catch (err) {
      console.error("[bot] Ошибка трактовки:", err);
      if (free) store.returnFree(user);
      const message = job.order ? T.failedPaid() : T.failedFree();
      await writer.replace(message, failedKeyboard(job.order?.id)).catch(() => undefined);
    } finally {
      clearTimeout(guard);
      stopTyping();
      busy.delete(job.userId);
    }
  }

  // ── команды ────────────────────────────────────────────────────────────────────────────────

  bot.command("start", async (ctx) => {
    const user = userOf(ctx);
    if (!user) return;
    user.step = "idle";
    user.draft = undefined;
    store.changed();
    const payload = (ctx.match ?? "").trim();
    if (payload === "card") {
      await startCardOfDay(ctx, user);
      return;
    }
    await showWelcome(ctx, store.freeLeft(user, now()));
    if (payload === "reading") await showSpreads(ctx, user);
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(T.help(), html(menuFor(ctx)));
  });

  bot.command("new", async (ctx) => {
    const user = userOf(ctx);
    if (!user) return;
    await showSpreads(ctx, user);
  });

  bot.command("card", async (ctx) => {
    const user = userOf(ctx);
    if (!user) return;
    await startCardOfDay(ctx, user);
  });

  bot.command("journal", async (ctx) => {
    await showJournal(ctx);
  });

  bot.command("forget", async (ctx) => {
    await ctx.reply(T.forgetAsk(), html(forgetKeyboard()));
  });

  bot.command("terms", async (ctx) => {
    await ctx.reply(T.terms(), html());
  });

  bot.command("paysupport", async (ctx) => {
    await ctx.reply(T.support(), html());
  });

  bot.command("stats", async (ctx) => {
    if (!ctx.from || !OWNER_IDS.includes(ctx.from.id)) {
      await ctx.reply(T.ownerOnly(), html());
      return;
    }
    await ctx.reply(T.ownerStats(store.stats(now())), html());
  });

  bot.command("refund", async (ctx) => {
    if (!ctx.from || !OWNER_IDS.includes(ctx.from.id)) {
      await ctx.reply(T.ownerOnly(), html());
      return;
    }
    const id = (ctx.match ?? "").trim();
    const order = id ? store.order(id) : undefined;
    if (!order) {
      await ctx.reply("Заказ не найден. Укажите номер: /refund <id заказа>", html());
      return;
    }
    const result = await refundOrder(ctx.api, order.userId, order);
    if (result.ok) store.markRefunded(order, now());
    await ctx.reply(result.ok ? "Звёзды возвращены." : `Возврат не прошёл: ${result.error}`, html());
  });

  // ── кнопки ────────────────────────────────────────────────────────────────────────────────

  bot.callbackQuery("menu", async (ctx) => {
    await ack(ctx);
    await showMenu(ctx);
  });

  bot.callbackQuery("new", async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user) return;
    user.step = "idle";
    user.draft = undefined;
    store.changed();
    await showSpreads(ctx, user);
  });

  bot.callbackQuery(/^sp:(one|three|celtic)$/, async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user) return;
    const spreadId = ctx.match[1] as SpreadId;
    const question = user.draft?.question.trim() ?? "";
    if (!question) {
      await showQuestion(ctx, user, spreadId);
      return;
    }
    // Вопрос уже написан — сразу к колоде.
    user.draft = { spreadId, topicId: user.draft?.topicId ?? null, question };
    await showReady(ctx, user);
  });

  bot.callbackQuery(/^up:(one|three)$/, async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user) return;
    const spreadId = ctx.match[1] as SpreadId;
    user.draft = undefined;
    await showQuestion(ctx, user, spreadId, spreadId === "three" ? T.askDeepen() : T.askClarify());
  });

  bot.callbackQuery(/^tp:([a-z]+)$/, async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user?.draft) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    const topic = TOPIC_BY_ID[ctx.match[1] as TopicId];
    if (!topic) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    user.draft.topicId = topic.id;
    user.draft.question = topic.question;
    if (topic.spread) user.draft.spreadId = topic.spread;
    await showReady(ctx, user);
  });

  bot.callbackQuery("tpn", async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user?.draft) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    user.draft.topicId = null;
    user.draft.question = "";
    await showReady(ctx, user);
  });

  bot.callbackQuery("editq", async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user?.draft) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    await showQuestion(ctx, user, user.draft.spreadId);
  });

  bot.callbackQuery("card", async (ctx) => {
    await ack(ctx);
    const user = userOf(ctx);
    if (!user) return;
    await startCardOfDay(ctx, user);
  });

  bot.callbackQuery("draw", async (ctx) => {
    const user = userOf(ctx);
    const draft = user?.draft;
    if (!user || !draft || user.step !== "ready") {
      await ack(ctx, "Этот шаг уже прошёл");
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    await ack(ctx, "Тасую колоду…");

    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const cards = drawCards(draft.spreadId);
    draft.cards = cards;
    user.step = "idle";
    store.changed();

    await ctx.api.sendChatAction(chatId, "upload_photo").catch(() => undefined);
    const back = await sendCardBack(ctx.api, chatId);
    await sleep(650);
    await sendCards(ctx.api, chatId, cards, draft.spreadId);
    await ctx.api
      .editMessageCaption(chatId, back.message_id, { caption: T.shuffled(draft.spreadId) })
      .catch(() => undefined);

    const free = draft.spreadId === FREE_SPREAD_ID && store.freeLeft(user, now()) > 0;
    if (free) {
      store.takeFree(user, now());
      await runReading(ctx, {
        userId: user.id,
        spreadId: draft.spreadId,
        topicId: draft.topicId,
        question: draft.question,
        cards,
        free: true,
      });
      return;
    }
    await startPayment(ctx, user, { ...draft, cards });
  });

  bot.callbackQuery(/^again(?::(.+))?$/, async (ctx) => {
    await ack(ctx);
    const orderId = ctx.match?.[1];
    if (orderId) {
      const order = store.order(orderId);
      if (!order || order.userId !== ctx.from?.id) {
        await ctx.reply(T.noOrder(), html(menuFor(ctx)));
        return;
      }
      if (order.status !== "paid") {
        await ctx.reply(T.noOrder(), html(menuFor(ctx)));
        return;
      }
      await runReading(ctx, {
        userId: order.userId,
        spreadId: order.spreadId,
        topicId: order.topicId,
        question: order.question,
        cards: order.cards,
        order,
      });
      return;
    }

    // Бесплатная попытка: карты сохранились в черновике.
    const user = userOf(ctx);
    const draft = user?.draft;
    if (!user || !draft?.cards?.length) {
      await ctx.reply(T.stale(), html(menuFor(ctx)));
      return;
    }
    if (store.freeLeft(user, now()) <= 0) {
      await startPayment(ctx, user, draft);
      return;
    }
    store.takeFree(user, now());
    await runReading(ctx, {
      userId: user.id,
      spreadId: draft.spreadId,
      topicId: draft.topicId,
      question: draft.question,
      cards: draft.cards,
      free: true,
    });
  });

  bot.callbackQuery(/^refund:(.+)$/, async (ctx) => {
    await ack(ctx);
    const userId = ctx.from?.id;
    const order = store.order(ctx.match[1]);
    if (!userId || !order || order.userId !== userId) {
      await ctx.reply(T.noOrder(), html(menuFor(ctx)));
      return;
    }
    const chatId = chatIdOf(ctx) ?? userId;
    const result = await refundOrder(ctx.api, chatId, order);
    if (result.ok) {
      store.markRefunded(order, now());
      await ctx.reply(T.refunded(), html(afterReadingKeyboard()));
    } else {
      await ctx.reply(T.refundFailed(result.error), html());
    }
  });

  // ── дневник ────────────────────────────────────────────────────────────────────────────────

  async function showJournal(ctx: Ctx): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;
    const entries = await journal.list(userId);
    if (!entries.length) {
      await ctx.reply(T.journalEmpty(), html(menuFor(ctx)));
      return;
    }
    const page = entries.slice(0, JOURNAL_PAGE);
    const keyboard = new InlineKeyboard();
    for (const entry of page) {
      const label = `${formatDate(entry.at)} · ${spreadTitle(entry.spreadId)} · ${short(entry.question || "без вопроса", 24)}`;
      keyboard.text(label, `j:${entry.id}`).row();
    }
    keyboard.text("Назад", "menu");
    await ctx.reply(T.journalHead(page.length, entries.length), html(keyboard));
  }

  bot.callbackQuery("journal", async (ctx) => {
    await ack(ctx);
    await showJournal(ctx);
  });

  bot.callbackQuery(/^j:(.+)$/, async (ctx) => {
    await ack(ctx);
    const userId = ctx.from?.id;
    if (!userId) return;
    const entry = await journal.get(userId, ctx.match[1]);
    if (!entry) {
      await ctx.reply(T.noOrder(), html(menuFor(ctx)));
      return;
    }
    const chatId = chatIdOf(ctx);
    if (!chatId) return;
    await ctx.reply(T.entryHead(entry), html());
    for (const chunk of splitMarkdown(entry.text)) {
      await ctx.api.sendMessage(chatId, toTelegramHtml(chunk), html());
    }
    const keyboard = new InlineKeyboard().text("Удалить расклад", `jd:${entry.id}`).row().text("К списку", "journal");
    await ctx.reply("Что дальше?", html(keyboard));
  });

  bot.callbackQuery(/^jd:(.+)$/, async (ctx) => {
    await ack(ctx);
    const userId = ctx.from?.id;
    if (!userId) return;
    const removed = await journal.remove(userId, ctx.match[1]);
    await ctx.reply(removed ? T.deleted() : T.noOrder(), html(menuFor(ctx)));
  });

  bot.callbackQuery("forget", async (ctx) => {
    await ack(ctx);
    await ctx.reply(T.forgetAsk(), html(forgetKeyboard()));
  });

  bot.callbackQuery("forget:yes", async (ctx) => {
    await ack(ctx);
    const userId = ctx.from?.id;
    if (!userId) return;
    store.forget(userId);
    await journal.clear(userId);
    await ctx.reply(T.forgotten(), html(menuFor(ctx)));
  });

  // ── справка и ссылки ──────────────────────────────────────────────────────────────────────

  bot.callbackQuery("help", async (ctx) => {
    await ack(ctx);
    await ctx.reply(T.help(), html(menuFor(ctx)));
  });

  bot.callbackQuery("terms", async (ctx) => {
    await ack(ctx);
    await ctx.reply(T.terms(), html());
  });

  bot.callbackQuery("support", async (ctx) => {
    await ack(ctx);
    await ctx.reply(T.support(), html());
  });

  // ── тексты от человека ────────────────────────────────────────────────────────────────────

  bot.on("message:text", async (ctx) => {
    const user = userOf(ctx);
    if (!user) return;
    const text = ctx.message.text.trim();

    if (user.step === "question" && user.draft) {
      const question = text.slice(0, QUESTION_MAX_LENGTH);
      user.draft.question = question;
      user.draft.topicId = null;
      await showReady(ctx, user);
      return;
    }

    if (user.step === "ready" && user.draft) {
      await ctx.reply(T.readyHint(), html(drawKeyboard()));
      return;
    }

    // Вопрос написали до выбора расклада — это самый частый путь в чате: сохраняем и предлагаем расклад.
    if (text.includes("?") || text.length >= 15) {
      user.draft = { spreadId: FEATURED_SPREAD_ID, topicId: null, question: text.slice(0, QUESTION_MAX_LENGTH) };
      user.step = "idle";
      store.changed();
      const freeLeft = store.freeLeft(user, now());
      await ctx.reply(T.questionTaken(user.draft.question), html(spreadsKeyboard(freeLeft)));
      return;
    }

    await ctx.reply(T.unknown(), html(menuFor(ctx)));
  });

  // ── оплата: проверка, успех ──────────────────────────────────────────────────────────────

  bot.on("pre_checkout_query", async (ctx) => {
    const query = ctx.preCheckoutQuery;
    const order = store.order(query.invoice_payload);
    const verdict = checkPreCheckout(order, query);
    if (!verdict.ok) {
      console.warn(`[bot] Платёж отклонён: ${verdict.error} (payload ${query.invoice_payload})`);
      await ctx.answerPreCheckoutQuery(false, { error_message: verdict.error }).catch(() => undefined);
      return;
    }
    await ctx.answerPreCheckoutQuery(true).catch(() => undefined);
  });

  bot.on("message:successful_payment", async (ctx) => {
    const payment = ctx.message.successful_payment;
    const order = store.order(payment.invoice_payload);
    if (!order) {
      console.error(`[bot] Оплата без заказа: payload ${payment.invoice_payload}, ${payment.total_amount} ${payment.currency}`);
      await ctx.reply(T.paidWithoutOrder(), html());
      return;
    }
    if (order.status === "paid") return; // Telegram повторил уведомление

    if (payment.currency !== CURRENCY || payment.total_amount !== order.stars) {
      console.warn(
        `[bot] Оплата не совпала с заказом ${order.id}: ${payment.total_amount} ${payment.currency} вместо ${order.stars} ${CURRENCY}`,
      );
    }

    store.markPaid(order, payment.telegram_payment_charge_id, now());
    console.info(`[bot] Оплата ${order.stars} ⭐: «${spreadTitle(order.spreadId)}», заказ ${order.id}`);

    // Владелице — короткая весть об оплате (если её id указан в OWNER_TELEGRAM_ID).
    for (const ownerId of OWNER_IDS) {
      void ctx.api
        .sendMessage(ownerId, `Оплата: «${spreadTitle(order.spreadId)}» — ${order.stars} ⭐`)
        .catch(() => undefined);
    }

    await runReading(ctx, {
      userId: order.userId,
      spreadId: order.spreadId,
      topicId: order.topicId,
      question: order.question,
      cards: order.cards,
      order,
    });
  });

  bot.on("callback_query:data", async (ctx) => {
    await ack(ctx);
    await ctx.reply(T.stale(), html(menuFor(ctx)));
  });

  bot.catch((err) => {
    console.error("[bot] Необработанная ошибка:", err.error);
  });

  return bot;
}


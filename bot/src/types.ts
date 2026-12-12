// Типы, которые не зависят от версии grammY: в этой версии Message и Update — пространства имён,
// а сведения о боте называются BotFullInfo. Чтобы код бота не ломался при обновлении библиотеки,
// здесь собраны маленькие структурные типы — ровно те поля, которые бот действительно использует.

import type { Bot } from "grammy";

/** Сведения о боте: то, что Telegram присылает в ответ на getMe. */
export type BotInfo = NonNullable<NonNullable<ConstructorParameters<typeof Bot>[1]>["botInfo"]>;

/** Отправленное сообщение: нужен номер (чтобы потом править текст) и фото (чтобы запомнить file_id). */
export interface SentMessage {
  message_id: number;
  photo?: readonly { file_id: string }[];
}

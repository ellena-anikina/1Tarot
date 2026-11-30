// Result URL Robokassa — главное уведомление об оплате. Настраивается методом POST в кабинете.
//
// Здесь ничего не выдаётся посетителю и не списывается: уведомление только проверяется и запоминается
// в памяти сервера. Поэтому повторное уведомление безопасно: оно обновляет запись и снова отвечает OK.
// Ответ Robokassa ждёт строкой «OK<InvId>» без перевода строки. Любая ошибка — 400, чтобы сервис повторил.

import { acceptResult, paymentsMode, verifyResultNotification } from "@/lib/payments/server";
import { notificationParams } from "@/lib/payments/notify";
import { parseOrderToken, readNotification, robokassaConfig } from "@/lib/payments/robokassa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

async function handle(request: Request): Promise<Response> {
  if (paymentsMode() !== "robokassa") return new Response("Not found", { status: 404, headers: noStore });

  const params = await notificationParams(request);
  const notification = params ? readNotification(params) : null;
  if (!notification) return new Response("Нет обязательных параметров", { status: 400, headers: noStore });

  const order = parseOrderToken(notification.shpOrder);
  if (!order) {
    console.warn(`[payment] Robokassa Result: неизвестный или поддельный Shp_order для InvId ${notification.invId}`);
    return new Response("Неверный заказ", { status: 400, headers: noStore });
  }

  const cfg = robokassaConfig();
  if (!cfg.ok) {
    console.error(`[payment] Robokassa Result: ${cfg.error}`);
    return new Response("Оплата не настроена", { status: 400, headers: noStore });
  }

  const error = verifyResultNotification(notification, order, cfg.value.password2);
  if (error) {
    console.warn(`[payment] Robokassa Result отклонён (InvId ${notification.invId}): ${error}`);
    return new Response("Неверное уведомление", { status: 400, headers: noStore });
  }

  acceptResult(order, notification.paymentMethod);
  return new Response(`OK${order.inv}`, { status: 200, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
}

export const GET = handle;
export const POST = handle;

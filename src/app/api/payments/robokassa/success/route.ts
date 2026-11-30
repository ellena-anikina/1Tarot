// Success URL Robokassa — сюда браузер возвращается после оплаты. GET.
//
// Само уведомление этот маршрут не заменяет: он проверяет подпись и токен, затем смотрит кэш Result URL,
// а в боевом режиме — состояние платежа через OpStateExt. Подтверждение (proof) выдаётся только тогда,
// когда деньги действительно зачислены. Иначе посетитель возвращается с status=pending и может проверить
// оплату позже, не создавая второй заказ.

import { checkRobokassaPayment, paymentsMode, returnUrl, robokassaProof } from "@/lib/payments/server";
import { notificationParams } from "@/lib/payments/notify";
import {
  parseOrderToken,
  readNotification,
  robokassaConfig,
  robokassaTest,
  sameAmount,
  sameSignature,
  successSignature,
} from "@/lib/payments/robokassa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function redirect(request: Request, location: string, status = 303): Response {
  return Response.redirect(new URL(location, request.url), status);
}

export async function GET(request: Request): Promise<Response> {
  if (paymentsMode() !== "robokassa") return new Response("Not found", { status: 404, headers: noStore });

  const params = await notificationParams(request);
  const notification = params ? readNotification(params) : null;
  const order = notification ? parseOrderToken(notification.shpOrder) : null;
  if (!notification || !order) return redirect(request, "/?status=failed");

  const cfg = robokassaConfig();
  if (!cfg.ok) {
    console.error(`[payment] Robokassa Success: ${cfg.error}`);
    return redirect(request, returnUrl(order.id, { status: "pending" }));
  }

  if (order.inv !== notification.invId || !sameAmount(notification.outSum, order.amount)) {
    console.warn(`[payment] Robokassa Success: сумма или InvId не совпали для заказа ${order.id}`);
    return redirect(request, returnUrl(order.id, { status: "failed" }));
  }
  if (order.test !== (robokassaTest() ? 1 : 0)) {
    console.warn(`[payment] Robokassa Success: заказ ${order.id} из другого режима (тест/бой)`);
    return redirect(request, returnUrl(order.id, { status: "failed" }));
  }

  const withShp = successSignature(notification.outSum, notification.invId, cfg.value.password1, notification.shpOrder);
  let signatureOk = sameSignature(notification.signature, withShp);
  if (!signatureOk) {
    // Запасная формула — если Robokassa не включает Shp_order в подпись Success URL.
    const withoutShp = successSignature(notification.outSum, notification.invId, cfg.value.password1, null);
    signatureOk = sameSignature(notification.signature, withoutShp);
    if (signatureOk) console.warn("[payment] Robokassa Success: подпись без Shp_order — принята запасная формула.");
  }
  if (!signatureOk) {
    console.warn(`[payment] Robokassa Success: неверная подпись для заказа ${order.id}`);
    return redirect(request, returnUrl(order.id, { status: "failed" }));
  }

  const check = await checkRobokassaPayment(order);
  if (check.paid) {
    return redirect(request, returnUrl(order.id, { proof: robokassaProof(order, check.method) }));
  }
  return redirect(request, returnUrl(order.id, { status: check.state === "pending" ? "pending" : "failed" }));
}

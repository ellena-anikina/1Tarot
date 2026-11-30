// POST /api/payments/cancel — посетитель отказался от оплаченной трактовки, которая так и не пришла.
// В Robokassa деньги уже списаны, поэтому здесь возврат через Refund API (JWT с паролем №3).
// В Mock карта «блокируется», а СБП списывается — там по-прежнему снятие блокировки или возврат.

import { paymentsMode, releasePayment } from "@/lib/payments/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (paymentsMode() === "off") return Response.json({ error: "Оплата на сайте выключена." }, { status: 404 });

  let body: { proof?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Некорректный запрос" }, { status: 400 });
  }

  try {
    const released = await releasePayment(body.proof);
    if (!released) {
      return Response.json(
        { error: "Не удалось найти оплату. Напишите нам и укажите номер заказа — вернём деньги вручную." },
        { status: 400 },
      );
    }
    return Response.json(
      { orderId: released.order.id, amount: released.order.amount, result: released.result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Возврат не прошёл. Напишите нам и укажите номер заказа.";
    console.error(`[payment] Возврат не выполнен: ${message}`);
    return Response.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

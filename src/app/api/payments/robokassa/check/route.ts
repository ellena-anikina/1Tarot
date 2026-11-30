// POST /api/payments/robokassa/check — проверить оплату, если уведомление задержалось,
// браузер закрыли между оплатой и возвратом или Success URL не успел подтвердить платёж.
//
// Вход: { "order": "<hex-токен>" }. Выход: подтверждение оплаты или состояние pending/failed.
// Повторный вызов не создаёт второй заказ — он только читает состояние у Robokassa.

import { checkRobokassaPayment, paymentsMode, robokassaProof } from "@/lib/payments/server";
import { isSpreadId } from "@/data/spreads";
import { parseOrderToken, robokassaTest } from "@/lib/payments/robokassa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
  if (paymentsMode() !== "robokassa") return Response.json({ error: "Оплата на сайте выключена." }, { status: 404, headers: noStore });

  let body: { order?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Некорректный запрос" }, { status: 400, headers: noStore });
  }

  const order = parseOrderToken(body.order);
  if (!order || !isSpreadId(order.spread)) {
    return Response.json({ error: "Ссылка на оплату устарела. Вернитесь к раскладу и оплатите заново." }, { status: 400, headers: noStore });
  }
  if (order.acceptUntil < Date.now()) {
    return Response.json({ error: "Срок проверки этой оплаты истёк. Напишите нам и укажите номер заказа." }, { status: 400, headers: noStore });
  }
  if (order.test !== (robokassaTest() ? 1 : 0)) {
    return Response.json({ error: "Заказ оформлен в другом режиме оплаты." }, { status: 400, headers: noStore });
  }

  const check = await checkRobokassaPayment(order);
  if (check.paid) {
    return Response.json(
      { paid: true, proof: robokassaProof(order, check.method), orderId: order.id, amount: order.amount },
      { headers: noStore },
    );
  }
  return Response.json({ paid: false, state: check.state }, { headers: noStore });
}

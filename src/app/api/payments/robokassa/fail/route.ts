// Fail URL Robokassa — сюда браузер возвращается после отказа банка. GET.
//
// Этот маршрут никогда не выдаёт подтверждение оплаты: посетитель мог оплатить и вернуться не туда.
// Поэтому на экране остаётся кнопка «Проверить оплату».

import { paymentsMode, returnUrl } from "@/lib/payments/server";
import { parseOrderToken } from "@/lib/payments/robokassa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirect(location: string): Response {
  // Location относительный: за прокси Timeweb `request.url` указывает на localhost:3000.
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

export async function GET(request: Request): Promise<Response> {
  if (paymentsMode() !== "robokassa") return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  const params = new URL(request.url).searchParams;
  const order = parseOrderToken(params.get("Shp_order"));
  return redirect(order ? returnUrl(order.id, { status: "failed" }) : "/?status=failed");
}

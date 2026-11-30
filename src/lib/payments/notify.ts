// Параметры уведомления Robokassa: она присылает их и в адресе (GET), и телом формы (POST).
// Один разбор на все маршруты, чтобы Result и Success читали одинаково.

export async function notificationParams(request: Request): Promise<URLSearchParams | null> {
  if (request.method === "GET") return new URL(request.url).searchParams;

  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  try {
    if (type.includes("application/json")) {
      const body = (await request.json()) as Record<string, unknown>;
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) {
        if (value != null) params.set(key, String(value));
      }
      return params;
    }
    const form = await request.formData();
    const params = new URLSearchParams();
    form.forEach((value, key) => params.set(key, String(value)));
    return params;
  } catch {
    return null;
  }
}

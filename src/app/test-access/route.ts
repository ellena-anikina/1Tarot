import { NextResponse } from "next/server";
import {
  TEST_ACCESS_COOKIE,
  TEST_ACCESS_TTL_SECONDS,
  createTestAccessToken,
  testAccessCodeMatches,
  testAccessRedirectUrl,
} from "@/lib/payments/test-access";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  if (!testAccessCodeMatches(code)) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }

  const token = createTestAccessToken();
  if (!token) {
    return new Response("Test access is not configured", {
      status: 503,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }

  const response = NextResponse.redirect(testAccessRedirectUrl(request.url));
  response.cookies.set({
    name: TEST_ACCESS_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TEST_ACCESS_TTL_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

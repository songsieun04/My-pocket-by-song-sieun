import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth/config";

/**
 * 로그인 안 한 요청은 /login 으로 보냄.
 * 예외: 로그인 페이지, 웹훅/크론 API(각자 비밀키로 검증), 정적 파일·아이콘·매니페스트(PWA 설치용)
 */
export function proxy(req: NextRequest) {
  if (isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  const next = req.nextUrl.pathname + req.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!login|api/webhook|api/cron|_next/static|_next/image|favicon.ico|icon|apple-touch-icon|manifest.webmanifest).*)",
  ],
};

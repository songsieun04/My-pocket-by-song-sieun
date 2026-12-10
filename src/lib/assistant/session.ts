import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth/config";

/** API 요청용 로그인 확인 (proxy 를 우회한 요청 대비) — 실패하면 401 응답, 통과하면 null */
export function rejectIfNoSession(req: NextRequest): NextResponse | null {
  if (isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) return null;
  return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
}

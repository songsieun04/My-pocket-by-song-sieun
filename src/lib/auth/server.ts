import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, isValidSession } from "./config";

export { SESSION_COOKIE, getAuthConfig, isValidSession } from "./config";

/** 페이지/서버 액션 안에서 한 번 더 확인 (proxy 를 우회한 요청 대비) */
export async function requireSession(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isValidSession(token)) redirect("/login");
}

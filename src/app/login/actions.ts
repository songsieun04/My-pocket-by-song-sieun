"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getAuthConfig } from "@/lib/auth/server";
import { SESSION_TTL_MS, createSessionToken, safeEqual, safeNextPath } from "@/lib/auth/session";

export type LoginState = { error: string | null };

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const cfg = getAuthConfig();
  if (cfg.mode === "dev-open") redirect(safeNextPath(formData.get("next")));
  if (cfg.mode === "misconfigured") return { error: `서버 설정 오류: ${cfg.reason}` };

  const password = String(formData.get("password") ?? "");
  if (!safeEqual(password, cfg.appPassword)) {
    // 무차별 대입을 느리게: 실패할 때마다 1초 대기
    await new Promise((r) => setTimeout(r, 1000));
    return { error: "비밀번호가 맞지 않아요" };
  }

  (await cookies()).set(SESSION_COOKIE, createSessionToken(cfg.sessionSecret, cfg.appPassword), {
    httpOnly: true, // 자바스크립트로 읽을 수 없음
    secure: process.env.NODE_ENV === "production", // 배포 환경에서는 HTTPS 에서만 전송
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  redirect(safeNextPath(formData.get("next")));
}

export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

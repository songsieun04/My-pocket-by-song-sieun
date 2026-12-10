/**
 * 비밀번호 로그인 세션 토큰 — 순수 함수 (node:crypto 만 사용).
 *
 * 토큰 = "<만료시각(ms)>.<서명>"
 * 서명 키 = HMAC(SESSION_SECRET, sha256(APP_PASSWORD))
 *   → SESSION_SECRET 이나 APP_PASSWORD 를 바꾸면 기존 로그인은 전부 자동으로 풀립니다.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30일

function signingKey(sessionSecret: string, appPassword: string): Buffer {
  const pwHash = createHash("sha256").update(appPassword).digest("hex");
  return createHmac("sha256", sessionSecret).update(`v1|${pwHash}`).digest();
}

function sign(payload: string, key: Buffer): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createSessionToken(sessionSecret: string, appPassword: string, now = Date.now()): string {
  const exp = String(now + SESSION_TTL_MS);
  return `${exp}.${sign(exp, signingKey(sessionSecret, appPassword))}`;
}

export function verifySessionToken(
  token: string | undefined,
  sessionSecret: string,
  appPassword: string,
  now = Date.now(),
): boolean {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < now) return false;
  return safeEqual(sig, sign(exp, signingKey(sessionSecret, appPassword)));
}

/** 길이가 달라도 비교 시간이 같도록 해시끼리 비교 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** 로그인 후 돌아갈 주소: 같은 사이트 내부 경로만 허용 (오픈 리다이렉트 방지) */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next.startsWith("/login")) return "/";
  return next;
}

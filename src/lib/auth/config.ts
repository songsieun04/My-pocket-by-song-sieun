import { verifySessionToken } from "./session";

export const SESSION_COOKIE = "budget_session";

export type AuthConfig =
  | { mode: "enabled"; sessionSecret: string; appPassword: string }
  /** 개발 중(로컬)이고 비밀번호를 아직 안 정했으면 로그인 없이 통과 */
  | { mode: "dev-open" }
  /** 배포 환경인데 비밀번호가 없으면 아무도 못 들어오게 막음 */
  | { mode: "misconfigured"; reason: string };

export function getAuthConfig(): AuthConfig {
  const appPassword = process.env.APP_PASSWORD ?? "";
  const sessionSecret = process.env.SESSION_SECRET ?? "";
  if (appPassword && sessionSecret) {
    if (sessionSecret.length < 32) return { mode: "misconfigured", reason: "SESSION_SECRET 은 32자 이상이어야 해요" };
    return { mode: "enabled", sessionSecret, appPassword };
  }
  if (process.env.NODE_ENV !== "production" && !appPassword && !sessionSecret) return { mode: "dev-open" };
  return { mode: "misconfigured", reason: "APP_PASSWORD / SESSION_SECRET 환경변수가 필요해요" };
}

export function isValidSession(token: string | undefined): boolean {
  const cfg = getAuthConfig();
  if (cfg.mode === "dev-open") return true;
  if (cfg.mode === "misconfigured") return false;
  return verifySessionToken(token, cfg.sessionSecret, cfg.appPassword);
}

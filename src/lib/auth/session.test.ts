import { test } from "node:test";
import assert from "node:assert/strict";
import { SESSION_TTL_MS, createSessionToken, safeNextPath, verifySessionToken } from "./session.ts";

const SECRET = "s".repeat(64);
const PW = "correct horse battery staple";

test("정상 토큰은 통과", () => {
  const t = createSessionToken(SECRET, PW, 1_000);
  assert.equal(verifySessionToken(t, SECRET, PW, 2_000), true);
});

test("만료된 토큰은 거부", () => {
  const t = createSessionToken(SECRET, PW, 1_000);
  assert.equal(verifySessionToken(t, SECRET, PW, 1_000 + SESSION_TTL_MS + 1), false);
});

test("비밀번호나 비밀키가 바뀌면 기존 토큰 무효", () => {
  const t = createSessionToken(SECRET, PW, 1_000);
  assert.equal(verifySessionToken(t, SECRET, "new password!!", 2_000), false);
  assert.equal(verifySessionToken(t, "x".repeat(64), PW, 2_000), false);
});

test("만료 시각을 조작하면 서명 불일치로 거부", () => {
  const t = createSessionToken(SECRET, PW, 1_000);
  const sig = t.split(".")[1];
  assert.equal(verifySessionToken(`99999999999999.${sig}`, SECRET, PW, 2_000), false);
  assert.equal(verifySessionToken("garbage", SECRET, PW, 2_000), false);
  assert.equal(verifySessionToken(undefined, SECRET, PW, 2_000), false);
});

test("next 경로는 내부 경로만 허용", () => {
  assert.equal(safeNextPath("/"), "/");
  assert.equal(safeNextPath("/?tab=1"), "/?tab=1");
  assert.equal(safeNextPath("//evil.com"), "/");
  assert.equal(safeNextPath("/\\evil.com"), "/");
  assert.equal(safeNextPath("https://evil.com"), "/");
  assert.equal(safeNextPath("/login"), "/");
  assert.equal(safeNextPath(null), "/");
});

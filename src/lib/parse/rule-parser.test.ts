import { test } from "node:test";
import assert from "node:assert/strict";
import { extractAmounts, parseWithRules } from "./rule-parser.ts";

// 실제 알림 형식은 앱 버전마다 다를 수 있음 — 실제 문구를 받으면 여기에 추가할 것
test("토스뱅크 결제", () => {
  const r = parseWithRules("[토스뱅크] 15,000원 결제 CU편의점");
  assert.equal(r.isTransaction, true);
  assert.equal(r.amount, 15000);
  assert.equal(r.direction, "expense");
  assert.equal(r.source, "toss");
  assert.equal(r.bank, "토스뱅크");
  assert.equal(r.category, "편의점/마트");
  assert.equal(r.merchant, "CU편의점");
  assert.equal(r.parseStatus, "parsed");
});

test("카카오뱅크 출금 + 잔액은 결제 금액에서 제외", () => {
  const r = parseWithRules("카카오뱅크 [출금] 12,500원 스타벅스 잔액 1,234,567원");
  assert.equal(r.amount, 12500);
  assert.equal(r.source, "kakaobank");
  assert.equal(r.category, "카페/간식");
  assert.equal(r.merchant, "스타벅스");
});

test("체크카드 승인 형식", () => {
  const r = parseWithRules("토스뱅크 체크카드 | 23,000원 결제 | 배달의민족");
  assert.equal(r.amount, 23000);
  assert.equal(r.category, "배달");
  assert.equal(r.merchant, "배달의민족");
});

test("입금은 수입", () => {
  const r = parseWithRules("카카오뱅크 입금 3,000,000원 (주)회사급여");
  assert.equal(r.direction, "income");
  assert.equal(r.category, "수입");
});

test("송금은 이체 (변동 지출에서 제외)", () => {
  const r = parseWithRules("토스 홍길동님에게 20,000원 송금");
  assert.equal(r.direction, "transfer");
  assert.equal(r.category, "이체");
});

test("결제 취소는 확인 필요로 표시", () => {
  const r = parseWithRules("[토스뱅크] 15,000원 결제 취소 CU편의점");
  assert.equal(r.direction, "income");
  assert.equal(r.parseStatus, "needs_review");
});

test("금액 없는 광고/공지는 거래 아님", () => {
  const r = parseWithRules("토스 이번 주 혜택을 확인해 보세요!");
  assert.equal(r.isTransaction, false);
});

test("금액 추출: 쉼표 없는 금액, 여러 금액", () => {
  assert.deepEqual(extractAmounts("4500원 결제, 누적 50,000원"), [4500]);
  assert.deepEqual(extractAmounts("1,000원 결제 2,000원"), [1000, 2000]);
});

// ── 사용자 갤럭시 알림 샘플 (금액은 가려져 있어 임의 값으로 대체) ──
test("갤럭시 토스 체크카드 결제 — 한 줄로 복사된 형태", () => {
  const r = parseWithRules("[토스] 체크카드 결제 토스뱅크 체크카드 12,500원 결제 | 스타벅스");
  assert.equal(r.amount, 12500);
  assert.equal(r.direction, "expense");
  assert.equal(r.source, "toss");
  assert.equal(r.bank, "토스뱅크");
  assert.equal(r.merchant, "스타벅스");
  assert.equal(r.category, "카페/간식");
  assert.equal(r.parseStatus, "parsed");
});

test("갤럭시 토스 체크카드 결제 — MacroDroid 가 보내는 제목/본문 줄바꿈 형태", () => {
  const r = parseWithRules("[토스] 체크카드 결제\n토스뱅크 체크카드\n12,500원 결제 | 스타벅스 강남역점");
  assert.equal(r.amount, 12500);
  assert.equal(r.merchant, "스타벅스 강남역점");
  assert.equal(r.category, "카페/간식");
});

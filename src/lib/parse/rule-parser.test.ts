import { test } from "node:test";
import assert from "node:assert/strict";
import { applySelfTransfer, cleanMerchant, extractAmounts, parseOwnerNames, parseWithRules } from "./rule-parser.ts";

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

test("결제 취소는 취소 알림으로 표시 (원래 결제를 찾아 취소 처리할 대상)", () => {
  const r = parseWithRules("[토스뱅크] 15,000원 결제 취소 CU편의점");
  assert.equal(r.isCancellation, true);
  assert.equal(r.amount, 15000);
  assert.equal(r.merchant, "CU편의점");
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

// ── 사용자 갤럭시 카카오뱅크 실제 알림 (MacroDroid: 앱 이름 / 제목 / 본문 순서) ──
test("카카오뱅크 체크카드 결제: 카드 끝자리·'_0' 제거, 앱 이름으로 은행 판별", () => {
  const r = parseWithRules("카카오뱅크\n카드 결제 4,300원\n체크카드(1300) | 카카오T일반택시_0");
  assert.equal(r.amount, 4300);
  assert.equal(r.direction, "expense");
  assert.equal(r.isCancellation, false);
  assert.equal(r.merchant, "카카오T일반택시");
  assert.equal(r.category, "교통");
  assert.equal(r.source, "kakaobank");
  assert.equal(r.bank, "카카오뱅크");
  assert.equal(r.parseStatus, "parsed");
});

test("카카오뱅크 결제 취소(가승인): 수입이 아니라 취소 알림", () => {
  const r = parseWithRules("카카오뱅크\n카드 결제 취소 4,600원\n체크카드(1300) | 카카오T택시_가승인");
  assert.equal(r.isCancellation, true);
  assert.equal(r.amount, 4600);
  assert.equal(r.merchant, "카카오T택시");
});

test("카카오뱅크 입금: 보낸 쪽이 상대방, '입출금통장' 의 '출금' 글자에 속지 않음", () => {
  const r = parseWithRules("카카오뱅크\n입금 62,800원\n쿠팡 → 입출금통장(7393)");
  assert.equal(r.direction, "income");
  assert.equal(r.amount, 62800);
  assert.equal(r.merchant, "쿠팡");
  assert.equal(r.category, "수입");
});

test("카카오뱅크 출금: 받는 쪽이 가맹점", () => {
  const r = parseWithRules("카카오뱅크\n출금 58,900원\n입출금통장(7393) → 쿠팡");
  assert.equal(r.direction, "expense");
  assert.equal(r.amount, 58900);
  assert.equal(r.merchant, "쿠팡");
  assert.equal(r.category, "쇼핑");
});

test("카카오뱅크 내 계좌끼리 이동(세이프박스)은 이체 → 지출 아님", () => {
  const r = parseWithRules("카카오뱅크\n출금 100,000원\n입출금통장(7393) → 세이프박스");
  assert.equal(r.direction, "transfer");
  assert.equal(r.category, "이체");
});

test("앱 이름 없이 와도 금액·가맹점은 해석", () => {
  const r = parseWithRules("카드 결제 4,300원\n체크카드(1300) | 카카오T일반택시_0");
  assert.equal(r.amount, 4300);
  assert.equal(r.merchant, "카카오T일반택시");
  assert.equal(r.source, "other");
});

test("가맹점 이름 다듬기", () => {
  assert.equal(cleanMerchant("카카오T일반택시_0"), "카카오T일반택시");
  assert.equal(cleanMerchant("카카오T택시_가승인"), "카카오T택시");
  assert.equal(cleanMerchant("체크카드(1300)"), "체크카드");
  assert.equal(cleanMerchant("  "), null);
});

// 실제 토스 알림 (이름은 가명)
const TOSS_DEPOSIT = "토스\n212,800원 입금\n김토스 → 내 토스뱅크 통장";

test("토스 입금: '내 토스뱅크 통장' 은 내 계좌, 보낸 사람이 상대방", () => {
  const r = parseWithRules(TOSS_DEPOSIT, "토스");
  assert.equal(r.isTransaction, true);
  assert.equal(r.amount, 212800);
  assert.equal(r.direction, "income");
  assert.equal(r.merchant, "김토스");
  assert.equal(r.category, "수입");
  assert.equal(r.source, "toss");
});

test("토스 입금: 보낸 사람이 나(OWNER_NAMES)면 수입이 아니라 이체", () => {
  const names = parseOwnerNames(" 김토스 , Kim Toss ");
  assert.deepEqual(names, ["김토스", "Kim Toss"]);
  const r = applySelfTransfer(parseWithRules(TOSS_DEPOSIT, "토스"), names);
  assert.equal(r.direction, "transfer");
  assert.equal(r.category, "이체");
  // 다른 사람이 보낸 돈은 그대로 수입
  assert.equal(applySelfTransfer(parseWithRules(TOSS_DEPOSIT, "토스"), ["박친구"]).direction, "income");
  assert.equal(applySelfTransfer(parseWithRules(TOSS_DEPOSIT, "토스"), []).direction, "income");
});

test("토스 광고 알림은 금액이 있어도 거래 아님", () => {
  const ad = "토스\n노후준비 방법(토스뱅크)\n(광고) 돈을 한 번만 넣어도 10년간 확정 이율 4.4%받아요. (삼성생명 굴려받는 연금보험,세전,연복리)\n\n* 알림 끄기는 토스뱅크 설정에서";
  assert.equal(parseWithRules(ad, "토스").isTransaction, false);
  assert.equal(parseWithRules("토스\n(광고) 지금 받으면 5,000원 적립", "토스").isTransaction, false);
});

test("토스 걸음 수 알림은 거래 아님", () => {
  assert.equal(parseWithRules("토스\n0 걸음\n", "토스").isTransaction, false);
  assert.equal(parseWithRules("토스\n8,432 걸음\n오늘 포인트 받기", "토스").isTransaction, false);
});

// 토스 '소비' 화면 / 알림에서 실제로 본 형식 (2026-12-11·12 캡처)
test("내 계좌 이체 (카카오뱅크 → 카카오뱅크)는 지출이 아니라 이체", () => {
  const r = parseWithRules("내 계좌 이체\n카카오뱅크 → 카카오뱅크\n-12,100원");
  assert.equal(r.direction, "transfer");
  assert.equal(r.category, "이체");
  assert.equal(r.amount, 12100);
});

test("다른 은행의 내 계좌로 옮긴 돈 (토스뱅크 → 카카오뱅크)도 이체", () => {
  const r = parseWithRules("토스뱅크 → 카카오뱅크 4,002원");
  assert.equal(r.direction, "transfer");
});

test("모으기 통장(택시비) → 토스뱅크 통장 은 '내 계좌 이체' 제목이 있으면 이체", () => {
  const r = parseWithRules("내 계좌 이체\n택시비 → 토스뱅크 통장\n-1원");
  assert.equal(r.direction, "transfer");
});

test("카카오페이 머니 → 카카오뱅크 는 내 돈 이동", () => {
  const r = parseWithRules("카카오페이 송금\n카카오페이 머니 → 카카오뱅크\n-10,000원");
  assert.equal(r.direction, "transfer");
  assert.equal(r.isCancellation, false);
});

test("이체가 아닌 출금은 그대로 지출 (입출금통장 → 쿠팡)", () => {
  const r = parseWithRules("카카오뱅크 출금 58,900원\n입출금통장(7393) → 쿠팡");
  assert.equal(r.direction, "expense");
  assert.equal(r.merchant, "쿠팡");
});

test("'쿠팡 | 취소' 는 쿠팡 결제 취소 (가맹점이 '취소'가 되면 안 됨)", () => {
  const r = parseWithRules("쿠팡 | 취소\n39,110원");
  assert.equal(r.isCancellation, true);
  assert.equal(r.merchant, "쿠팡");
});

test("카드 상품 이름(후불교통)에 속지 않고 가맹점으로 분류", () => {
  const r = parseWithRules("메가커피\n프렌즈 체크카드_MC_후불교통_춘식이페어\n-8,300원");
  assert.equal(r.merchant, "메가커피");
  assert.equal(r.category, "카페/간식");
});

test("자동 이자·이자 바로 받기는 수입", () => {
  for (const text of ["자동 이자\n내 커피비\n+1원", "이자 바로 받기\n내 카카오뱅크 계좌\n+14원"]) {
    const r = parseWithRules(text);
    assert.equal(r.direction, "income", text);
    assert.equal(r.merchant, "이자", text);
  }
});

test("'+' 금액은 입금, '내 ○○' 줄은 가맹점이 아님", () => {
  const r = parseWithRules("송*호\n내 카카오페이\n+10,000원");
  assert.equal(r.direction, "income");
  assert.equal(r.merchant, "송*호");
});

test("'이름(가게)' 로 보낸 돈은 가게 이름을 가맹점으로", () => {
  const r = parseWithRules("정경미(신락원)\n내 카카오뱅크 계좌\n-12,000원");
  assert.equal(r.direction, "expense");
  assert.equal(r.merchant, "신락원");
});

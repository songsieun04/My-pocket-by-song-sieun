import { test } from "node:test";
import assert from "node:assert/strict";
import { computePlanStatus, matchEnvelope, pickCurrentPlan, type PlanEnvelope, type PlanTx, type SpendingPlan } from "./plan.ts";

const plan: SpendingPlan = {
  id: "p1",
  name: "12월 평일 생활비",
  start_date: "2026-12-11",
  end_date: "2026-12-21",
  spend_dates: ["2026-12-21", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"],
  memo: null,
};

const envelopes: PlanEnvelope[] = [
  { id: "taxi", name: "택시비", emoji: "🚕", daily_amount: 5000, total_amount: 25000, categories: ["교통"], keywords: ["택시", "카카오T"], sort: 0 },
  { id: "dinner", name: "저녁비", emoji: "🍴", daily_amount: 5000, total_amount: 25000, categories: ["식비", "배달"], keywords: [], sort: 1 },
  { id: "coffee", name: "커피비", emoji: "☕", daily_amount: 4600, total_amount: 23000, categories: ["카페/간식"], keywords: ["커피", "메가"], sort: 2 },
];

let seq = 0;
/** KST 날짜·시각으로 결제 만들기 */
function tx(date: string, hour: number, amount: number, category: string, merchant: string, extra: Partial<PlanTx> = {}): PlanTx {
  const [y, m, d] = date.split("-").map(Number);
  return {
    id: `t${++seq}`,
    occurred_at: new Date(Date.UTC(y, m - 1, d, hour - 9)).toISOString(),
    merchant,
    amount,
    my_share: null,
    category,
    direction: "expense",
    is_fixed: false,
    cancelled_at: null,
    envelope_id: null,
    envelope_manual: false,
    ...extra,
  };
}

const kst = (s: string) => {
  const [year, month, day] = s.split("-").map(Number);
  return { year, month, day };
};

test("무지출 날(금요일)에는 한도가 없고 다음 사용일을 알려줌", () => {
  const s = computePlanStatus({ plan, envelopes, transactions: [], today: kst("2026-12-11") });
  assert.equal(s.phase, "active");
  assert.equal(s.isSpendDay, false);
  assert.equal(s.nextSpendDate, "2026-12-14");
  assert.equal(s.remainingSpendDays, 5);
  assert.equal(s.total, 73000);
  assert.equal(s.envelopes[0].availableToday, null);
  assert.equal(s.envelopes[2].nextLimit, 4600);
  assert.deepEqual(s.days.map((d) => d.planned), [14600, 14600, 14600, 14600, 14600]);
  assert.equal(s.days.at(-1)!.balanceAfter, 0);
});

test("덜 쓴 돈은 다음 사용일로, 더 쓴 돈은 다음 사용일에서 빠짐", () => {
  const txs = [
    tx("2026-12-14", 9, 4300, "교통", "카카오T택시"), // 택시 700원 남김
    tx("2026-12-14", 19, 6000, "식비", "김밥천국"), // 저녁 1,000원 초과
    // 커피는 안 마심 → 4,600 이월
  ];
  const s = computePlanStatus({ plan, envelopes, transactions: txs, today: kst("2026-12-15") });
  const [taxi, dinner, coffee] = s.envelopes;
  assert.equal(taxi.todayLimit, 5700);
  assert.equal(dinner.todayLimit, 4000);
  assert.equal(coffee.todayLimit, 9200);
  assert.equal(s.spentTotal, 10300);
  assert.equal(s.remainingTotal, 62700);
  // 표: 14일 실제 10,300 → 잔액 62,700, 15일은 오늘(실제 0) → 62,700
  assert.equal(s.days[0].actual, 10300);
  assert.equal(s.days[0].balanceAfter, 62700);
  assert.equal(s.days[1].isToday, true);
  assert.equal(s.days[1].balanceAfter, 62700);
});

test("오늘 쓴 돈은 오늘 한도에서 빠지고, 남긴 돈은 다음 사용일 한도에 더해짐", () => {
  const txs = [tx("2026-12-17", 8, 2000, "카페/간식", "메가MGC커피")];
  const s = computePlanStatus({ plan, envelopes, transactions: txs, today: kst("2026-12-17") });
  const coffee = s.envelopes[2];
  assert.equal(coffee.todayLimit, 18400); // 14~16일 안 써서 4일치 누적
  assert.equal(coffee.availableToday, 16400);
  assert.equal(coffee.nextLimit, 21000); // 다음 사용일(21일)은 마지막 날 → 칸 전체 23,000 − 2,000
  assert.equal(s.nextSpendDate, "2026-12-21");
});

test("무지출 날 지출은 경고 + 칸에서 차감, 칸에 안 맞는 지출은 따로 모음", () => {
  const txs = [
    tx("2026-12-12", 14, 3000, "카페/간식", "스타벅스 커피"),
    tx("2026-12-14", 12, 2900, "편의점/마트", "전북대학교 생협"),
    tx("2026-12-14", 13, 5000, "카페/간식", "취소된 카페", { cancelled_at: "2026-12-14T05:00:00Z" }),
    tx("2026-12-14", 13, 9000, "식비", "더치페이 식당", { my_share: 3000 }),
    tx("2026-12-10", 13, 9999, "식비", "계획 시작 전"),
  ];
  const s = computePlanStatus({ plan, envelopes, transactions: txs, today: kst("2026-12-14") });
  assert.deepEqual(s.noSpendDaySpending, [{ date: "2026-12-12", amount: 3000 }]);
  assert.equal(s.envelopes[2].todayLimit, 1600); // 4,600 − 무지출 날 3,000
  assert.equal(s.envelopes[1].spentToday, 3000); // 더치페이 내 몫만
  assert.equal(s.unassigned.length, 1);
  assert.equal(s.unassigned[0].merchant, "전북대학교 생협");
  assert.equal(s.days[0].date, "2026-12-12");
  assert.equal(s.days[0].isSpendDay, false);
});

test("직접 고른 칸이 자동 분류보다 우선, '칸에 안 셈'도 가능", () => {
  const base = { merchant: "전북대학교 생협", category: "편의점/마트" };
  assert.equal(matchEnvelope({ ...base, envelope_id: null, envelope_manual: false }, envelopes), null);
  assert.equal(matchEnvelope({ ...base, envelope_id: "dinner", envelope_manual: true }, envelopes), "dinner");
  assert.equal(
    matchEnvelope({ merchant: "카카오T택시", category: "교통", envelope_id: null, envelope_manual: true }, envelopes),
    null,
  );
  // 키워드가 카테고리보다 우선: 커피 이름이 들어간 '식비' 결제 → 커피비
  assert.equal(matchEnvelope({ merchant: "빽다방 커피", category: "식비", envelope_id: null, envelope_manual: false }, envelopes), "coffee");
});

test("보여줄 계획 고르기: 진행 중 → 예정 → 최근 종료", () => {
  const a = { id: "a", start_date: "2026-12-01", end_date: "2026-12-10" };
  const b = { id: "b", start_date: "2026-12-11", end_date: "2026-12-21" };
  const c = { id: "c", start_date: "2026-12-22", end_date: "2026-12-31" };
  assert.equal(pickCurrentPlan([a, b, c], "2026-12-15")?.id, "b");
  assert.equal(pickCurrentPlan([a, c], "2026-12-15")?.id, "c");
  assert.equal(pickCurrentPlan([a], "2026-12-15")?.id, "a");
  assert.equal(pickCurrentPlan([], "2026-12-15"), null);
});

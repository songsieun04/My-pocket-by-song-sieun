import { test } from "node:test";
import assert from "node:assert/strict";
import { computePlanStatus, type PlanEnvelope } from "../plan.ts";
import { buildPlanBriefingMessage, fallbackPlanCoaching, type PlanBriefingInput } from "./plan-message.ts";

const envelopes: PlanEnvelope[] = [
  { id: "taxi", name: "택시비", emoji: "🚕", daily_amount: 5000, total_amount: 25000, categories: ["교통"], keywords: [], sort: 0 },
  { id: "coffee", name: "커피비", emoji: "☕", daily_amount: 4600, total_amount: 23000, categories: ["카페/간식"], keywords: [], sort: 1 },
];
const plan = {
  id: "p",
  name: "12월 평일 생활비",
  start_date: "2026-12-11",
  end_date: "2026-12-21",
  spend_dates: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-21"],
  memo: null,
};

function input(day: number, todos: PlanBriefingInput["todos"] = []): PlanBriefingInput {
  return {
    plan: computePlanStatus({ plan, envelopes, transactions: [], today: { year: 2026, month: 12, day } }),
    yesterday: { total: 0, items: [] },
    todos,
  };
}

test("무지출 날 브리핑: 다음 사용일 한도 + 할 일", () => {
  const i = input(12, [
    { title: "할머니 용돈 → 세이프박스 이체", due_date: "2026-12-13", done_at: null },
    { title: "먼 할 일", due_date: "2026-12-30", done_at: null },
  ]);
  const msg = buildPlanBriefingMessage(i, fallbackPlanCoaching(i));
  assert.match(msg, /무지출 날/);
  assert.match(msg, /다음 사용일 12\/14 \(월\): 택시비 5,000원 · 커피비 4,600원/);
  assert.match(msg, /할머니 용돈/);
  assert.doesNotMatch(msg, /먼 할 일/);
});

test("사용일 브리핑: 칸별 오늘 한도, HTML 이스케이프", () => {
  const i = input(16);
  i.yesterday = { total: 3000, items: [{ merchant: "<b>카페</b>", amount: 3000 }] };
  const msg = buildPlanBriefingMessage(i, { comment: "좋아요", missions: [] });
  assert.match(msg, /오늘 쓸 수 있는 돈: <b>28,800원<\/b>/); // 14·15일 안 써서 3일치
  assert.match(msg, /택시비 15,000원 \(이월 \+10,000원\)/);
  assert.match(msg, /&lt;b&gt;카페&lt;\/b&gt;/);
});

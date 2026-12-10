import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBriefingStats, type BriefingTx } from "./stats.ts";
import { buildBriefingMessage, fallbackCoaching } from "./message.ts";

// 2026-12-10 (목) 08:00 KST 기준
const today = { year: 2026, month: 12, day: 10 };
const tx = (iso: string, amount: number, category: BriefingTx["category"], merchant = "가게", my_share: number | null = null): BriefingTx => ({
  occurred_at: iso,
  amount,
  my_share,
  merchant,
  category,
});

const txs: BriefingTx[] = [
  tx("2026-12-01T12:00:00+09:00", 100_000, "식비"), // 이번 달, 7일 범위 밖
  tx("2026-12-05T20:00:00+09:00", 20_000, "배달", "요기요"),
  tx("2026-12-09T08:00:00+09:00", 6_000, "카페/간식", "스타벅스"),
  tx("2026-12-09T20:00:00+09:00", 30_000, "배달", "배달의민족", 10_000), // 더치페이 → 내 몫 1만
  tx("2026-12-09T23:59:00+09:00", 4_000, "편의점/마트", "<CU>"),
  tx("2026-11-30T12:00:00+09:00", 9_000, "식비"), // 지난달 — 예산·최근 7일 모두 제외
];

const stats = computeBriefingStats({ today, totalBudget: 1_500_000, savingsGoal: 300_000, fixedTotal: 600_000, txs });

test("어제 지출: 더치페이는 내 몫만, 큰 금액 순", () => {
  assert.equal(stats.yesterday.total, 6_000 + 10_000 + 4_000);
  assert.equal(stats.yesterday.count, 3);
  assert.deepEqual(stats.yesterday.items.map((i) => i.amount), [10_000, 6_000, 4_000]);
});

test("오늘 한도: 이번 달 지출만 반영 (지난달 제외)", () => {
  // 변동 예산 60만 − 이번 달 (10만 + 2만 + 2만) = 46만 ÷ 22일
  assert.equal(stats.budget.remainingDays, 22);
  assert.equal(stats.budget.dailyLimit, Math.floor(460_000 / 22));
});

test("최근 7일: 카테고리 비중, 무지출일", () => {
  // 범위: 12/3 00:00 ~ 12/9 23:59 (KST)
  assert.equal(stats.last7.total, 20_000 + 6_000 + 10_000 + 4_000);
  assert.equal(stats.last7.byCategory[0].category, "배달");
  assert.equal(stats.last7.byCategory[0].amount, 30_000);
  assert.equal(stats.last7.noSpendDays, 5); // 지출한 날은 12/5, 12/9 이틀뿐
});

test("메시지: HTML 이스케이프, 미션 최대 2개", () => {
  const msg = buildBriefingMessage(stats, {
    comment: "배달 <조심>",
    missions: [
      { title: "a", detail: "b" },
      { title: "c", detail: "d" },
      { title: "e", detail: "f" },
    ],
  });
  assert.match(msg, /&lt;CU&gt;/);
  assert.match(msg, /배달 &lt;조심&gt;/);
  assert.doesNotMatch(msg, /3\. /);
  assert.match(msg, /12월 10일 \(목\)/);
});

test("AI 없을 때 기본 코칭: 비중 큰 카테고리 미션", () => {
  const c = fallbackCoaching(stats);
  assert.equal(c.missions.length, 2);
  assert.match(c.missions[1].title, /배달/);
});

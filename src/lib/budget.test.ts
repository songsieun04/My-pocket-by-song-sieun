import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateDailyBudget, toKstDate, daysInMonth } from "./budget.ts";

test("가이드 예시: 남은 변동 예산 30만 원, 남은 10일 → 하루 3만 원", () => {
  const r = calculateDailyBudget({
    totalBudget: 1_000_000,
    savingsGoal: 200_000,
    fixedExpensesTotal: 300_000,
    spentBeforeToday: 200_000, // 변동 예산 50만 − 20만 = 30만
    spentToday: 10_000,
    today: { year: 2026, month: 12, day: 22 }, // 22~31일 = 10일
  });
  assert.equal(r.remainingDays, 10);
  assert.equal(r.dailyLimit, 30_000);
  assert.equal(r.availableToday, 20_000);
  assert.equal(r.remainingBudget, 290_000);
  assert.equal(r.overBudget, false);
});

test("덜 쓰면 다음 날 한도가 늘어난다", () => {
  const base = { totalBudget: 1_000_000, savingsGoal: 200_000, fixedExpensesTotal: 300_000 };
  const tomorrow = calculateDailyBudget({
    ...base,
    spentBeforeToday: 210_000, // 오늘 1만 원만 씀
    spentToday: 0,
    today: { year: 2026, month: 12, day: 23 },
  });
  assert.ok(tomorrow.dailyLimit > 30_000); // 290,000 / 9 = 32,222
  assert.equal(tomorrow.dailyLimit, 32_222);
});

test("예산 초과 시 한도는 0, 초과 표시", () => {
  const r = calculateDailyBudget({
    totalBudget: 500_000,
    savingsGoal: 0,
    fixedExpensesTotal: 0,
    spentBeforeToday: 600_000,
    spentToday: 5_000,
    today: { year: 2026, month: 12, day: 20 },
  });
  assert.equal(r.dailyLimit, 0);
  assert.equal(r.availableToday, -5_000);
  assert.equal(r.overBudget, true);
});

test("UTC 기준 전날 밤 23시(UTC)는 KST로 다음 날", () => {
  assert.deepEqual(toKstDate(new Date("2026-11-30T23:00:00Z")), { year: 2026, month: 12, day: 1 });
});

test("월별 일수", () => {
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2026, 12), 31);
});

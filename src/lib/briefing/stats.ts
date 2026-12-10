/**
 * 아침 브리핑에 들어갈 숫자 계산 — 순수 함수.
 * 숫자는 전부 코드가 계산하고, AI 는 이 숫자를 보고 코칭 문장만 씁니다 (숫자 지어내기 방지).
 */
import {
  calculateDailyBudget,
  kstStartOfDay,
  kstStartOfMonth,
  type BudgetResult,
  type KstDate,
} from "../budget.ts";
import { effectiveAmount } from "../split.ts";
import type { Category } from "../../types/db.ts";

const DAY_MS = 86_400_000;

export interface BriefingTx {
  occurred_at: string;
  amount: number;
  my_share: number | null;
  merchant: string | null;
  category: Category;
}

export interface CategoryShare {
  category: Category;
  amount: number;
  count: number;
  /** 0~1 */
  share: number;
}

export interface BriefingStats {
  today: KstDate;
  budget: BudgetResult;
  yesterday: {
    total: number;
    count: number;
    items: { merchant: string; category: Category; amount: number }[];
    /** 어제 지출이 오늘 하루 한도보다 많았는지 */
    overDailyLimit: boolean;
  };
  last7: {
    total: number;
    dailyAverage: number;
    byCategory: CategoryShare[];
    /** 7일 중 지출이 0원이었던 날 수 */
    noSpendDays: number;
  };
}

export interface BriefingInput {
  today: KstDate;
  totalBudget: number;
  savingsGoal: number;
  fixedTotal: number;
  /** 변동 지출만 (direction = expense, is_fixed = false). 최소 이번 달 1일 또는 8일 전 중 더 이른 날부터 */
  txs: BriefingTx[];
}

export function computeBriefingStats({ today, totalBudget, savingsGoal, fixedTotal, txs }: BriefingInput): BriefingStats {
  const todayStart = kstStartOfDay(today).getTime();
  const monthStart = kstStartOfMonth(today).getTime();
  const yesterdayStart = todayStart - DAY_MS;
  const last7Start = todayStart - 7 * DAY_MS;

  let spentBeforeToday = 0;
  let spentToday = 0;
  const yesterdayItems: BriefingStats["yesterday"]["items"] = [];
  const cat = new Map<Category, { amount: number; count: number }>();
  const daysWithSpend = new Set<number>();
  let last7Total = 0;

  for (const tx of txs) {
    const t = new Date(tx.occurred_at).getTime();
    const amount = effectiveAmount(tx);

    if (t >= monthStart && t < todayStart) spentBeforeToday += amount;
    if (t >= todayStart) spentToday += amount;

    if (t >= yesterdayStart && t < todayStart) {
      yesterdayItems.push({ merchant: tx.merchant ?? "알 수 없음", category: tx.category, amount });
    }
    if (t >= last7Start && t < todayStart) {
      last7Total += amount;
      daysWithSpend.add(Math.floor((t - last7Start) / DAY_MS));
      const c = cat.get(tx.category) ?? { amount: 0, count: 0 };
      c.amount += amount;
      c.count += 1;
      cat.set(tx.category, c);
    }
  }

  const budget = calculateDailyBudget({
    totalBudget,
    savingsGoal,
    fixedExpensesTotal: fixedTotal,
    spentBeforeToday,
    spentToday,
    today,
  });

  const yesterdayTotal = yesterdayItems.reduce((s, i) => s + i.amount, 0);

  return {
    today,
    budget,
    yesterday: {
      total: yesterdayTotal,
      count: yesterdayItems.length,
      items: yesterdayItems.sort((a, b) => b.amount - a.amount),
      overDailyLimit: yesterdayTotal > budget.dailyLimit,
    },
    last7: {
      total: last7Total,
      dailyAverage: Math.round(last7Total / 7),
      byCategory: [...cat.entries()]
        .map(([category, v]) => ({ category, ...v, share: last7Total ? v.amount / last7Total : 0 }))
        .sort((a, b) => b.amount - a.amount),
      noSpendDays: 7 - daysWithSpend.size,
    },
  };
}

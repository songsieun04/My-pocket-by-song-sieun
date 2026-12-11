import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  calculateDailyBudget,
  formatKstDate,
  kstStartOfDay,
  kstStartOfMonth,
  kstStartOfNextMonth,
  toKstDate,
  type BudgetResult,
  type KstDate,
} from "@/lib/budget";
import { effectiveAmount } from "@/lib/split";
import { demoMoneyBoard, loadMoneyBoard, type MoneyBoard } from "@/lib/plan-data";
import type { Budget, Category, Transaction } from "@/types/db";

export interface CategoryTotal {
  category: Category;
  amount: number;
}

export type DashboardData =
  | { status: "no-budget"; today: KstDate; isDemo: boolean; recent: Transaction[]; board: MoneyBoard }
  | {
      status: "ok";
      board: MoneyBoard;
      today: KstDate;
      isDemo: boolean;
      budget: Budget;
      fixedTotal: number;
      spentToday: number;
      spentThisMonth: number;
      result: BudgetResult;
      categories: CategoryTotal[];
      recent: Transaction[];
    };

type MonthTx = Pick<Transaction, "occurred_at" | "amount" | "category" | "my_share">;

/** DB 연결 정보가 없으면 데모 데이터로 화면을 보여줍니다 (개발/미리보기용) */
export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function getDashboardData(now: Date): Promise<DashboardData> {
  const today = toKstDate(now);
  if (!isSupabaseConfigured()) {
    const demo = demoData(today);
    return buildDashboard(today, demo, true, demoMoneyBoard(today, demo.recent));
  }

  const db = getSupabaseAdmin();
  const monthKey = formatKstDate({ ...today, day: 1 });

  const [budgetRes, monthTxRes, recentRes] = await Promise.all([
    db.from("budgets").select("*, fixed_expenses(amount)").eq("month", monthKey).maybeSingle(),
    db
      .from("transactions")
      .select("occurred_at, amount, category, my_share")
      .eq("direction", "expense")
      .eq("is_fixed", false)
      .is("cancelled_at", null)
      .gte("occurred_at", kstStartOfMonth(today).toISOString())
      .lt("occurred_at", kstStartOfNextMonth(today).toISOString()),
    db.from("transactions").select("*").order("occurred_at", { ascending: false }).limit(10),
  ]);

  for (const r of [budgetRes, monthTxRes, recentRes]) {
    if (r.error) throw new Error(`Supabase 조회 실패: ${r.error.message}`);
  }

  const budgetRow = budgetRes.data as (Budget & { fixed_expenses: { amount: number }[] }) | null;
  const recent = (recentRes.data ?? []) as Transaction[];
  const board = await loadMoneyBoard(today, recent);
  return buildDashboard(
    today,
    {
      budget: budgetRow,
      fixedTotal: budgetRow?.fixed_expenses.reduce((s, f) => s + f.amount, 0) ?? 0,
      monthTx: (monthTxRes.data ?? []) as MonthTx[],
      recent,
    },
    false,
    board,
  );
}

export interface RawData {
  budget: Budget | null;
  fixedTotal: number;
  monthTx: MonthTx[];
  recent: Transaction[];
}

function buildDashboard(today: KstDate, raw: RawData, isDemo: boolean, board: MoneyBoard): DashboardData {
  if (!raw.budget) return { status: "no-budget", today, isDemo, recent: raw.recent, board };

  const todayStart = kstStartOfDay(today).getTime();
  let spentToday = 0;
  let spentBeforeToday = 0;
  const byCategory = new Map<Category, number>();

  for (const tx of raw.monthTx) {
    const amount = effectiveAmount(tx); // 더치페이 했으면 내 몫만
    if (new Date(tx.occurred_at).getTime() >= todayStart) spentToday += amount;
    else spentBeforeToday += amount;
    byCategory.set(tx.category, (byCategory.get(tx.category) ?? 0) + amount);
  }

  const result = calculateDailyBudget({
    totalBudget: raw.budget.total_budget,
    savingsGoal: raw.budget.savings_goal,
    fixedExpensesTotal: raw.fixedTotal,
    spentBeforeToday,
    spentToday,
    today,
  });

  return {
    status: "ok",
    board,
    today,
    isDemo,
    budget: raw.budget,
    fixedTotal: raw.fixedTotal,
    spentToday,
    spentThisMonth: spentBeforeToday + spentToday,
    result,
    categories: [...byCategory.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
    recent: raw.recent,
  };
}

// ---------------------------------------------------------------------------
// 데모 데이터: .env.local 이 없을 때 화면 확인용
// ---------------------------------------------------------------------------
export function demoData(today: KstDate): RawData {
  const at = (daysAgo: number, hour: number, minute = 0) => {
    const d = new Date(kstStartOfDay(today).getTime() - daysAgo * 86_400_000);
    d.setUTCHours(d.getUTCHours() + hour, minute);
    return d.toISOString();
  };
  const samples: [number, number, number, string, string, number, Category][] = [
    [0, 12, 20, "toss", "김밥천국", 8500, "식비"],
    [0, 9, 40, "kakaobank", "카카오T택시", 4600, "교통"],
    [0, 8, 40, "kakaobank", "스타벅스", 6500, "카페/간식"],
    [1, 20, 45, "toss", "배달의민족", 23000, "배달"],
    [1, 13, 5, "kakaobank", "GS25", 4200, "편의점/마트"],
    [2, 19, 30, "toss", "쿠팡", 32900, "쇼핑"],
    [2, 9, 10, "kakaobank", "티머니", 1500, "교통"],
    [3, 21, 0, "toss", "요기요", 19500, "배달"],
    [4, 18, 30, "toss", "CGV", 15000, "문화/여가"],
  ];
  const recent: Transaction[] = samples
    .filter(([daysAgo]) => daysAgo < today.day) // 이번 달 범위 안에서만
    .map(([daysAgo, h, m, source, merchant, amount, category], i): Transaction => ({
      id: `demo-${i}`,
      occurred_at: at(daysAgo, h, m),
      source: source as Transaction["source"],
      bank: source === "toss" ? "토스뱅크" : "카카오뱅크",
      merchant,
      amount,
      direction: "expense",
      category,
      is_fixed: false,
      raw_text: null,
      raw_hash: null,
      parse_status: "parsed",
      // 데모: 택시 가승인은 취소된 결제, 배달은 3명 더치페이 예시
      split_people: merchant === "배달의민족" ? 3 : null,
      my_share: merchant === "배달의민족" ? 7_700 : null,
      cancelled_at: merchant === "카카오T택시" ? at(daysAgo, h, m + 8) : null,
      cancel_raw_text: null,
      envelope_id: null,
      envelope_manual: false,
      created_at: at(daysAgo, h, m),
    }))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  // 이번 달 초~4일 전까지의 지출은 하루 평균 3.8만 원 정도로 가정
  const earlierDays = Math.max(0, today.day - 5);
  const monthTx: MonthTx[] = [
    ...recent.filter((t) => !t.cancelled_at),
    ...(earlierDays > 0
      ? [{ occurred_at: kstStartOfMonth(today).toISOString(), amount: earlierDays * 38_000, category: "식비" as Category, my_share: null }]
      : []),
  ];

  return {
    budget: {
      id: "demo",
      month: formatKstDate({ ...today, day: 1 }),
      total_budget: 2_000_000,
      savings_goal: 500_000,
      memo: "데모 예산",
      created_at: "",
      updated_at: "",
    },
    fixedTotal: 580_000,
    monthTx,
    recent,
  };
}

import "server-only";
import { kstStartOfMonth, toKstDate } from "@/lib/budget";
import { demoData, getDashboardData, isSupabaseConfigured } from "@/lib/dashboard";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { ExistingTx } from "./import-plan";
import type { AssistantTx, BudgetSnapshot } from "./summary";

const TX_COLUMNS = "occurred_at, merchant, amount, my_share, split_people, direction, category, cancelled_at, bank, is_fixed";

/** AI 비서가 읽을 데이터: 이번 달 예산 계산 결과 + 지난 두 달 1일부터 지금까지의 거래 */
export async function loadAssistantData(now: Date): Promise<{
  budget: BudgetSnapshot | null;
  transactions: AssistantTx[];
  isDemo: boolean;
}> {
  const today = toKstDate(now);
  const dashboard = await getDashboardData(now);
  const budget: BudgetSnapshot | null =
    dashboard.status === "ok"
      ? {
          totalBudget: dashboard.budget.total_budget,
          savingsGoal: dashboard.budget.savings_goal,
          fixedTotal: dashboard.fixedTotal,
          variableBudget: dashboard.result.variableBudget,
          spentThisMonth: dashboard.spentThisMonth,
          remainingBudget: dashboard.result.remainingBudget,
          remainingDays: dashboard.result.remainingDays,
          dailyLimit: dashboard.result.dailyLimit,
          availableToday: dashboard.result.availableToday,
          spentToday: dashboard.spentToday,
          overBudget: dashboard.result.overBudget,
        }
      : null;

  if (!isSupabaseConfigured()) {
    return { budget, transactions: demoData(today).recent, isDemo: true };
  }

  const m = today.month - 3; // 지난 두 달의 1일 (0 기준 월 계산)
  const from = kstStartOfMonth({ year: today.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1, day: 1 });
  const res = await getSupabaseAdmin()
    .from("transactions")
    .select(TX_COLUMNS)
    .gte("occurred_at", from.toISOString())
    .order("occurred_at", { ascending: false })
    .limit(3000);
  if (res.error) throw new Error(`거래 조회 실패: ${res.error.message}`);
  return { budget, transactions: (res.data ?? []) as AssistantTx[], isDemo: false };
}

/** 파일 가져오기 중복 확인용: 해당 기간의 기존 거래 */
export async function loadExistingForImport(fromIso: string, toIso: string): Promise<ExistingTx[]> {
  if (!isSupabaseConfigured()) {
    return demoData(toKstDate(new Date())).recent.map((t) => ({
      id: t.id,
      occurred_at: t.occurred_at,
      amount: t.amount,
      direction: t.direction,
      merchant: t.merchant,
      cancelled_at: t.cancelled_at,
    }));
  }
  const res = await getSupabaseAdmin()
    .from("transactions")
    .select("id, occurred_at, amount, direction, merchant, cancelled_at")
    .gte("occurred_at", fromIso)
    .lte("occurred_at", toIso)
    .order("occurred_at", { ascending: false })
    .limit(5000);
  if (res.error) throw new Error(`기존 거래 조회 실패: ${res.error.message}`);
  return (res.data ?? []) as ExistingTx[];
}

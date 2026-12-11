import "server-only";
import { kstStartOfMonth, toKstDate } from "@/lib/budget";
import { demoData, getDashboardData, isSupabaseConfigured } from "@/lib/dashboard";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { describePlan } from "@/lib/plan";
import type { MoneyBoard } from "@/lib/plan-data";
import type { ExistingTx } from "./import-plan";
import type { AssistantTx, BudgetSnapshot } from "./summary";

const TX_COLUMNS = "occurred_at, merchant, amount, my_share, split_people, direction, category, cancelled_at, bank, is_fixed";

/** AI 비서가 읽을 데이터: 이번 달 예산 계산 결과 + 지난 두 달 1일부터 지금까지의 거래 */
export async function loadAssistantData(now: Date): Promise<{
  budget: BudgetSnapshot | null;
  transactions: AssistantTx[];
  isDemo: boolean;
  moneyBoard: string | null;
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

  const moneyBoard = describeMoneyBoard(dashboard.board);

  if (!isSupabaseConfigured()) {
    return { budget, transactions: demoData(today).recent, isDemo: true, moneyBoard };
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
  return { budget, transactions: (res.data ?? []) as AssistantTx[], isDemo: false, moneyBoard };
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

const KIND_LABEL = { spending: "생활비", savings: "저축", locked: "사용 금지", piggy: "자투리 저축", other: "기타" } as const;

/** AI 비서용: 계획·계좌·할 일 요약 (아무것도 없으면 null) */
function describeMoneyBoard(board: MoneyBoard): string | null {
  const won = (n: number) => `${new Intl.NumberFormat("ko-KR").format(n)}원`;
  const parts: string[] = [];
  if (board.plan) parts.push(describePlan(board.plan));
  if (board.accounts.length) {
    parts.push(
      "## 계좌 현황 (직접 입력한 잔액)",
      ...board.accounts.map(
        (a) => `- ${a.institution ? `${a.institution} ` : ""}${a.name}: ${won(a.balance)} [${KIND_LABEL[a.kind]}]${a.note ? ` — ${a.note}` : ""}`,
      ),
    );
  }
  const open = board.todos.filter((t) => !t.done_at);
  if (open.length) {
    parts.push("## 할 일 (안 한 것)", ...open.map((t) => `- ${t.due_date ?? "날짜 없음"}: ${t.title}${t.detail ? ` (${t.detail})` : ""}`));
  }
  return parts.length ? parts.join("\n") : null;
}

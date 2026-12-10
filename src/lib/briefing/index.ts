import "server-only";
import { formatKstDate, kstStartOfDay, kstStartOfMonth, toKstDate, type KstDate } from "@/lib/budget";
import { demoData, isSupabaseConfigured } from "@/lib/dashboard";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Budget } from "@/types/db";
import { generateCoaching, isCoachConfigured } from "./coach";
import { buildBriefingMessage, fallbackCoaching, type Coaching } from "./message";
import { computeBriefingStats, type BriefingStats, type BriefingTx } from "./stats";
import { isTelegramConfigured, sendTelegramMessage } from "./telegram";

export interface RunBriefingOptions {
  now?: Date;
  /** true: 메시지만 만들고 저장/전송 안 함 */
  dryRun?: boolean;
  /** true: 오늘 이미 보냈어도 다시 보냄 */
  force?: boolean;
}

export type RunBriefingResult =
  | { status: "no-budget"; reportDate: string }
  | { status: "already-sent"; reportDate: string; sentAt: string }
  | {
      status: "preview" | "saved" | "sent";
      reportDate: string;
      message: string;
      coachedBy: string; // 모델 ID 또는 "fallback"
      demo: boolean;
      warnings: string[];
    };

interface LoadedData {
  budget: Pick<Budget, "total_budget" | "savings_goal">;
  fixedTotal: number;
  txs: BriefingTx[];
}

async function loadData(today: KstDate): Promise<LoadedData | null> {
  if (!isSupabaseConfigured()) {
    const demo = demoData(today);
    const txs: BriefingTx[] = [
      ...demo.recent.map((t) => ({ ...t })),
      ...demo.monthTx
        .filter((t) => !demo.recent.some((r) => r.occurred_at === t.occurred_at))
        .map((t) => ({ ...t, merchant: null })),
    ];
    return { budget: demo.budget!, fixedTotal: demo.fixedTotal, txs };
  }

  const db = getSupabaseAdmin();
  const monthKey = formatKstDate({ ...today, day: 1 });
  // 이번 달 1일과 7일 전 중 더 이른 날부터 조회 (월초에도 최근 7일 패턴을 보기 위해)
  const from = Math.min(kstStartOfMonth(today).getTime(), kstStartOfDay(today).getTime() - 7 * 86_400_000);

  const [budgetRes, txRes] = await Promise.all([
    db.from("budgets").select("total_budget, savings_goal, fixed_expenses(amount)").eq("month", monthKey).maybeSingle(),
    db
      .from("transactions")
      .select("occurred_at, amount, my_share, merchant, category")
      .eq("direction", "expense")
      .eq("is_fixed", false)
      .is("cancelled_at", null)
      .gte("occurred_at", new Date(from).toISOString()),
  ]);
  if (budgetRes.error) throw new Error(`예산 조회 실패: ${budgetRes.error.message}`);
  if (txRes.error) throw new Error(`결제 내역 조회 실패: ${txRes.error.message}`);
  if (!budgetRes.data) return null;

  const b = budgetRes.data as { total_budget: number; savings_goal: number; fixed_expenses: { amount: number }[] };
  return {
    budget: b,
    fixedTotal: b.fixed_expenses.reduce((s, f) => s + f.amount, 0),
    txs: (txRes.data ?? []) as BriefingTx[],
  };
}

export async function runMorningBriefing(opts: RunBriefingOptions = {}): Promise<RunBriefingResult> {
  const today = toKstDate(opts.now ?? new Date());
  const reportDate = formatKstDate(today);
  const demo = !isSupabaseConfigured();
  const warnings: string[] = [];

  // 중복 발송 방지 (크론이 두 번 실행돼도 한 번만 보냄)
  if (!demo && !opts.dryRun && !opts.force) {
    const existing = await getSupabaseAdmin()
      .from("daily_reports")
      .select("sent_at")
      .eq("report_date", reportDate)
      .maybeSingle();
    if (existing.error) throw new Error(`리포트 조회 실패: ${existing.error.message}`);
    if (existing.data?.sent_at) return { status: "already-sent", reportDate, sentAt: existing.data.sent_at };
  }

  const data = await loadData(today);
  if (!data) return { status: "no-budget", reportDate };

  const stats: BriefingStats = computeBriefingStats({
    today,
    totalBudget: data.budget.total_budget,
    savingsGoal: data.budget.savings_goal,
    fixedTotal: data.fixedTotal,
    txs: data.txs,
  });

  // AI 코칭 (실패해도 기본 코칭으로 브리핑은 반드시 보냄)
  let coaching: Coaching = fallbackCoaching(stats);
  let coachedBy = "fallback";
  if (isCoachConfigured()) {
    try {
      const ai = await generateCoaching(stats);
      coaching = ai.coaching;
      coachedBy = ai.model;
    } catch (error) {
      console.error("[briefing] AI 코칭 실패, 기본 코칭 사용:", error);
      warnings.push(`AI 코칭 실패: ${(error as Error).message}`);
    }
  } else {
    warnings.push("ANTHROPIC_API_KEY 가 없어 기본 코칭을 사용했어요");
  }

  const message = buildBriefingMessage(stats, coaching);
  if (opts.dryRun || demo) {
    if (demo) warnings.push("데모 모드: Supabase 가 설정되지 않아 저장·전송하지 않았어요");
    return { status: "preview", reportDate, message, coachedBy, demo, warnings };
  }

  const db = getSupabaseAdmin();
  const saved = await db.from("daily_reports").upsert(
    {
      report_date: reportDate,
      available_today: stats.budget.dailyLimit,
      remaining_budget: stats.budget.remainingBudget,
      spent_yesterday: stats.yesterday.total,
      coach_message: message,
      model: coachedBy,
      sent_at: null,
    },
    { onConflict: "report_date" },
  );
  if (saved.error) throw new Error(`리포트 저장 실패: ${saved.error.message}`);

  if (!isTelegramConfigured()) {
    warnings.push("TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID 가 없어 전송하지 않았어요");
    return { status: "saved", reportDate, message, coachedBy, demo, warnings };
  }

  await sendTelegramMessage(message);
  const marked = await db.from("daily_reports").update({ sent_at: new Date().toISOString() }).eq("report_date", reportDate);
  if (marked.error) warnings.push(`전송은 됐지만 발송 기록 저장 실패: ${marked.error.message}`);

  return { status: "sent", reportDate, message, coachedBy, demo, warnings };
}

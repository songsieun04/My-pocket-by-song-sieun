import "server-only";
import { formatKstDate, kstStartOfDay, type KstDate } from "@/lib/budget";
import {
  computePlanStatus,
  kstDateKey,
  matchEnvelope,
  pickCurrentPlan,
  type PlanEnvelope,
  type PlanStatus,
  type PlanTx,
  type SpendingPlan,
} from "@/lib/plan";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Account, MoneyTodo, Transaction } from "@/types/db";

export interface MoneyBoard {
  plan: PlanStatus | null;
  accounts: Account[];
  todos: MoneyTodo[];
  /** 최근 결제 id → 칸 id (계획 기간 밖이거나 칸이 없으면 키 없음 / null = 칸에 안 들어감) */
  envelopeOf: Record<string, string | null>;
}

const PLAN_TX_COLUMNS =
  "id, occurred_at, merchant, amount, my_share, category, direction, is_fixed, cancelled_at, envelope_id, envelope_manual";

/** 최근 결제마다 어느 칸인지 (계획 기간 안의 지출만) */
function envelopeMap(plan: PlanStatus | null, recent: Transaction[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  if (!plan) return out;
  const envs = plan.envelopes.map((e) => e.envelope);
  for (const tx of recent) {
    if (tx.direction !== "expense" || tx.cancelled_at) continue;
    const d = kstDateKey(tx.occurred_at);
    if (d < plan.plan.start_date || d > plan.plan.end_date) continue;
    out[tx.id] = matchEnvelope(tx, envs);
  }
  return out;
}

export async function loadMoneyBoard(today: KstDate, recent: Transaction[]): Promise<MoneyBoard> {
  const db = getSupabaseAdmin();
  const todayKey = formatKstDate(today);
  const recentDone = new Date(kstStartOfDay(today).getTime() - 3 * 86_400_000).toISOString();

  const [plansRes, accountsRes, todosRes] = await Promise.all([
    db.from("spending_plans").select("id, name, start_date, end_date, spend_dates, memo").order("start_date", { ascending: false }).limit(20),
    db.from("accounts").select("*").order("sort").order("created_at"),
    db.from("money_todos").select("*").order("due_date", { ascending: true, nullsFirst: false }).limit(100),
  ]);
  for (const r of [plansRes, accountsRes, todosRes]) {
    if (r.error) throw new Error(`Supabase 조회 실패: ${r.error.message}`);
  }

  const picked = pickCurrentPlan((plansRes.data ?? []) as SpendingPlan[], todayKey);
  let plan: PlanStatus | null = null;
  if (picked) {
    const [envRes, txRes] = await Promise.all([
      db.from("plan_envelopes").select("id, name, emoji, daily_amount, total_amount, categories, keywords, sort").eq("plan_id", picked.id),
      db
        .from("transactions")
        .select(PLAN_TX_COLUMNS)
        .gte("occurred_at", kstStartOfDay(parseKey(picked.start_date)).toISOString())
        .lt("occurred_at", new Date(kstStartOfDay(parseKey(picked.end_date)).getTime() + 86_400_000).toISOString())
        .limit(2000),
    ]);
    if (envRes.error) throw new Error(`Supabase 조회 실패: ${envRes.error.message}`);
    if (txRes.error) throw new Error(`Supabase 조회 실패: ${txRes.error.message}`);
    plan = computePlanStatus({
      plan: picked,
      envelopes: (envRes.data ?? []) as PlanEnvelope[],
      transactions: (txRes.data ?? []) as PlanTx[],
      today,
    });
  }

  return {
    plan,
    accounts: (accountsRes.data ?? []) as Account[],
    // 안 한 일 + 최근 3일 안에 끝낸 일만
    todos: ((todosRes.data ?? []) as MoneyTodo[]).filter((t) => !t.done_at || t.done_at >= recentDone).slice(0, 20),
    envelopeOf: envelopeMap(plan, recent),
  };
}

function parseKey(key: string): KstDate {
  const [year, month, day] = key.split("-").map(Number);
  return { year, month, day };
}

// ---------------------------------------------------------------------------
// 데모: 오늘 앞뒤로 계획을 만들어 화면 확인
// ---------------------------------------------------------------------------
export function demoMoneyBoard(today: KstDate, recent: Transaction[]): MoneyBoard {
  const shift = (n: number) => formatKstDate(toKst(new Date(Date.UTC(today.year, today.month - 1, today.day + n))));
  const start = shift(-3);
  const end = shift(7);
  const spendDates: string[] = [];
  for (let n = -3; n <= 7; n++) {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + n));
    const wd = d.getUTCDay();
    if (wd >= 1 && wd <= 4) spendDates.push(shift(n)); // 월~목
  }
  const n = spendDates.length || 1;
  const envelopes: PlanEnvelope[] = [
    { id: "demo-taxi", name: "택시비", emoji: "🚕", daily_amount: 5000, total_amount: 5000 * n, categories: ["교통"], keywords: ["택시", "카카오T"], sort: 0 },
    { id: "demo-dinner", name: "저녁비", emoji: "🍴", daily_amount: 5000, total_amount: 5000 * n, categories: ["식비", "배달"], keywords: [], sort: 1 },
    { id: "demo-coffee", name: "커피비", emoji: "☕", daily_amount: 4600, total_amount: 4600 * n, categories: ["카페/간식"], keywords: ["커피"], sort: 2 },
  ];
  const plan = computePlanStatus({
    plan: { id: "demo-plan", name: "데모 평일 생활비", start_date: start, end_date: end, spend_dates: spendDates, memo: null },
    envelopes,
    transactions: recent as PlanTx[],
    today,
  });
  const now = new Date().toISOString();
  return {
    plan,
    accounts: [
      { id: "a1", name: "나눠모으기", institution: "토스뱅크", balance: plan.total, kind: "spending", note: "택시·저녁·커피 칸", sort: 0, created_at: now, updated_at: now },
      { id: "a2", name: "세이프박스", institution: "카카오뱅크", balance: 237_521, kind: "savings", note: "연말·방학 대비 저축", sort: 1, created_at: now, updated_at: now },
      { id: "a3", name: "입출금통장", institution: "카카오뱅크", balance: 30_000, kind: "locked", note: "구독 결제 전용 (사용 금지)", sort: 2, created_at: now, updated_at: now },
      { id: "a4", name: "저금통", institution: "카카오뱅크", balance: 2_400, kind: "piggy", note: "자투리 저축", sort: 3, created_at: now, updated_at: now },
    ],
    todos: [{ id: "d1", due_date: shift(5), title: "용돈 들어오면 세이프박스로 이체", detail: "데모 할 일", done_at: null, created_at: now }],
    envelopeOf: envelopeMap(plan, recent),
  };
}

function toKst(d: Date): KstDate {
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

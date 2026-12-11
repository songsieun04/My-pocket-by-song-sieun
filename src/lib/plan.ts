/**
 * 나눠모으기(봉투) 생활비 계획 계산 — 순수 함수, 외부 의존성 없음.
 *
 * 계획: 기간(시작~끝) 안에서 "돈 쓰는 날"에만 칸별 하루 한도만큼 씀. 나머지 날은 무지출.
 *
 *   칸의 i번째 사용일 누적 계획액 = min(칸 전체 금액, 하루 한도 × i)   (마지막 사용일은 칸 전체 금액)
 *   오늘 한도   = 오늘까지 누적 계획액 − 어제까지 이 칸에서 쓴 돈
 *   오늘 남은 돈 = 오늘 한도 − 오늘 이 칸에서 쓴 돈
 *
 * → 덜 쓴 돈은 다음 사용일 한도에 더해지고, 더 쓴 돈은 다음 사용일 한도에서 빠짐 (이월).
 *   무지출 날에 쓴 돈도 그 칸에서 빠지고, 화면에는 경고로 표시.
 */
import { formatKstDate, toKstDate, type KstDate } from "./budget.ts";

export interface PlanEnvelope {
  id: string;
  name: string;
  emoji: string | null;
  daily_amount: number;
  total_amount: number;
  categories: string[];
  keywords: string[];
  sort: number;
}

export interface SpendingPlan {
  id: string;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string;
  spend_dates: string[];
  memo: string | null;
}

export interface PlanTx {
  id: string;
  occurred_at: string;
  merchant: string | null;
  amount: number;
  my_share: number | null;
  category: string;
  direction: "expense" | "income" | "transfer";
  is_fixed: boolean;
  cancelled_at: string | null;
  envelope_id: string | null;
  envelope_manual: boolean;
}

export type PlanPhase = "before" | "active" | "after";

export interface EnvelopeStatus {
  envelope: PlanEnvelope;
  /** 지금까지(오늘 포함) 이 칸에서 쓴 돈 */
  spent: number;
  /** 칸 전체 금액 − spent */
  remaining: number;
  /** 오늘이 돈 쓰는 날일 때만: 이월 반영한 오늘 한도 */
  todayLimit: number | null;
  spentToday: number;
  /** 오늘 한도 − 오늘 쓴 돈 (돈 쓰는 날이 아니면 null) */
  availableToday: number | null;
  /** 다음 사용일(오늘 제외) 예상 한도: 오늘 남긴 돈까지 이월 */
  nextLimit: number | null;
}

export interface PlanDayRow {
  date: string;
  isSpendDay: boolean;
  /** 이날 칸별 계획 한도 (무지출 날은 0) */
  planned: number;
  /** 이날 실제로 칸에서 쓴 돈 (미래 날짜는 null) */
  actual: number | null;
  /** 이날까지 반영한 남은 돈: 지난 날은 실제, 미래는 계획대로 썼다고 가정 */
  balanceAfter: number;
  isToday: boolean;
}

export interface UnassignedTx {
  id: string;
  occurred_at: string;
  merchant: string | null;
  amount: number;
  category: string;
}

export interface PlanStatus {
  plan: SpendingPlan;
  phase: PlanPhase;
  today: string;
  isSpendDay: boolean;
  /** 오늘 이후(오늘 제외) 첫 사용일 */
  nextSpendDate: string | null;
  /** 남은 사용일 수 (오늘이 사용일이면 포함) */
  remainingSpendDays: number;
  envelopes: EnvelopeStatus[];
  total: number;
  spentTotal: number;
  remainingTotal: number;
  /** 무지출 날 칸에서 쓴 돈 (오늘 포함, 경고용) */
  noSpendDaySpending: { date: string; amount: number }[];
  /** 계획 기간 중 어느 칸에도 안 들어간 지출 */
  unassigned: UnassignedTx[];
  days: PlanDayRow[];
}

export function kstDateKey(iso: string): string {
  return formatKstDate(toKstDate(new Date(iso)));
}

export function spendAmount(tx: Pick<PlanTx, "amount" | "my_share">): number {
  return tx.my_share ?? tx.amount;
}

/** 지출로 세는 결제인지 (취소·수입·이체·고정비 제외) */
function isCountable(tx: PlanTx): boolean {
  return tx.direction === "expense" && !tx.cancelled_at && !tx.is_fixed;
}

/**
 * 결제가 어느 칸에 속하는지: 직접 고른 값 → 가맹점 키워드 → 카테고리 순.
 * 어느 칸도 아니면 null.
 */
export function matchEnvelope(
  tx: Pick<PlanTx, "merchant" | "category" | "envelope_id" | "envelope_manual">,
  envelopes: PlanEnvelope[],
): string | null {
  if (tx.envelope_manual) {
    return tx.envelope_id && envelopes.some((e) => e.id === tx.envelope_id) ? tx.envelope_id : null;
  }
  const merchant = (tx.merchant ?? "").toLowerCase().replace(/\s+/g, "");
  if (merchant) {
    for (const e of envelopes) {
      if (e.keywords.some((k) => k.trim() && merchant.includes(k.toLowerCase().replace(/\s+/g, "")))) return e.id;
    }
  }
  for (const e of envelopes) {
    if (e.categories.includes(tx.category)) return e.id;
  }
  return null;
}

/** 칸의 n번째(1부터) 사용일까지 누적 계획액 */
export function cumulativePlanned(env: Pick<PlanEnvelope, "daily_amount" | "total_amount">, n: number, totalDays: number): number {
  if (n <= 0) return 0;
  if (n >= totalDays) return env.total_amount;
  return Math.min(env.total_amount, env.daily_amount * n);
}

function sortedUnique(dates: string[]): string[] {
  return [...new Set(dates)].sort();
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 오늘 보여줄 계획 고르기: 오늘이 기간 안인 것 → 곧 시작하는 것 → 최근 끝난 것 */
export function pickCurrentPlan<P extends Pick<SpendingPlan, "start_date" | "end_date">>(plans: P[], today: string): P | null {
  const active = plans.filter((p) => p.start_date <= today && today <= p.end_date);
  if (active.length) return active.sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  const upcoming = plans.filter((p) => p.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date));
  if (upcoming.length) return upcoming[0];
  const past = plans.filter((p) => p.end_date < today).sort((a, b) => b.end_date.localeCompare(a.end_date));
  return past[0] ?? null;
}

export function computePlanStatus(input: {
  plan: SpendingPlan;
  envelopes: PlanEnvelope[];
  transactions: PlanTx[];
  today: KstDate;
}): PlanStatus {
  const { plan } = input;
  const envelopes = [...input.envelopes].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const today = formatKstDate(input.today);
  const spendDates = sortedUnique(plan.spend_dates).filter((d) => d >= plan.start_date && d <= plan.end_date);
  const spendSet = new Set(spendDates);
  const phase: PlanPhase = today < plan.start_date ? "before" : today > plan.end_date ? "after" : "active";

  // 칸별·날짜별 지출 (계획 기간 안, 오늘까지)
  const spentBy = new Map<string, Map<string, number>>(envelopes.map((e) => [e.id, new Map()]));
  const unassigned: UnassignedTx[] = [];
  for (const tx of input.transactions) {
    if (!isCountable(tx)) continue;
    const date = kstDateKey(tx.occurred_at);
    if (date < plan.start_date || date > plan.end_date || date > today) continue;
    const envId = matchEnvelope(tx, envelopes);
    const amount = spendAmount(tx);
    if (!envId) {
      unassigned.push({ id: tx.id, occurred_at: tx.occurred_at, merchant: tx.merchant, amount, category: tx.category });
      continue;
    }
    const m = spentBy.get(envId)!;
    m.set(date, (m.get(date) ?? 0) + amount);
  }

  const sumWhere = (m: Map<string, number>, pred: (d: string) => boolean) =>
    [...m.entries()].reduce((s, [d, v]) => (pred(d) ? s + v : s), 0);

  const isSpendDay = phase === "active" && spendSet.has(today);
  const todayIndex = spendDates.filter((d) => d <= today).length; // 오늘까지 지난 사용일 수 (오늘 포함)
  const nextSpendDate = spendDates.find((d) => d > today) ?? null;
  const remainingSpendDays = spendDates.filter((d) => d >= today).length;

  const envStatuses: EnvelopeStatus[] = envelopes.map((env) => {
    const m = spentBy.get(env.id)!;
    const spent = sumWhere(m, () => true);
    const spentToday = m.get(today) ?? 0;
    const spentBefore = spent - spentToday;
    let todayLimit: number | null = null;
    let availableToday: number | null = null;
    if (isSpendDay) {
      todayLimit = cumulativePlanned(env, todayIndex, spendDates.length) - spentBefore;
      availableToday = todayLimit - spentToday;
    }
    const nextLimit = nextSpendDate
      ? cumulativePlanned(env, spendDates.filter((d) => d <= nextSpendDate).length, spendDates.length) - spent
      : null;
    return { envelope: env, spent, remaining: env.total_amount - spent, todayLimit, spentToday, availableToday, nextLimit };
  });

  const total = envelopes.reduce((s, e) => s + e.total_amount, 0);
  const spentTotal = envStatuses.reduce((s, e) => s + e.spent, 0);

  // 날짜별 표: 사용일 전부 + 지출이 있었던 무지출 날
  const actualByDate = new Map<string, number>();
  for (const m of spentBy.values()) for (const [d, v] of m) actualByDate.set(d, (actualByDate.get(d) ?? 0) + v);
  const noSpendDaySpending = [...actualByDate.entries()]
    .filter(([d, v]) => !spendSet.has(d) && v > 0)
    .map(([date, amount]) => ({ date, amount }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const rowDates = sortedUnique([...spendDates, ...noSpendDaySpending.map((x) => x.date)]);
  let balance = total;
  const days: PlanDayRow[] = rowDates.map((date) => {
    const isSpend = spendSet.has(date);
    const n = spendDates.filter((d) => d <= date).length;
    const planned = isSpend
      ? envelopes.reduce(
          (s, e) => s + cumulativePlanned(e, n, spendDates.length) - cumulativePlanned(e, n - 1, spendDates.length),
          0,
        )
      : 0;
    const past = date <= today;
    const actual = past ? (actualByDate.get(date) ?? 0) : null;
    balance -= past ? actual! : planned;
    return { date, isSpendDay: isSpend, planned, actual, balanceAfter: balance, isToday: date === today };
  });

  unassigned.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  return {
    plan: { ...plan, spend_dates: spendDates },
    phase,
    today,
    isSpendDay,
    nextSpendDate,
    remainingSpendDays,
    envelopes: envStatuses,
    total,
    spentTotal,
    remainingTotal: total - spentTotal,
    noSpendDaySpending,
    unassigned,
    days,
  };
}

/** 계획 기간을 날짜 목록으로 (시작~끝, 포함) */
export function planDates(plan: Pick<SpendingPlan, "start_date" | "end_date">): string[] {
  const out: string[] = [];
  for (let d = plan.start_date; d <= plan.end_date && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "12/14 (월)" */
export function shortDateLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d} (${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** AI 비서·브리핑용 요약 텍스트 */
export function describePlan(s: PlanStatus): string {
  const won = (n: number) => `${new Intl.NumberFormat("ko-KR").format(n)}원`;
  const lines: string[] = [];
  lines.push(`## 생활비 계획 (나눠모으기): ${s.plan.name}`);
  lines.push(
    `- 기간 ${s.plan.start_date} ~ ${s.plan.end_date}. 돈 쓰는 날: ${s.plan.spend_dates.map(shortDateLabel).join(", ") || "없음"}. 나머지 날은 무지출.`,
  );
  lines.push(`- 덜 쓰거나 더 쓴 돈은 그 칸의 다음 사용일 한도로 이월돼요.`);
  lines.push(`- 전체 ${won(s.total)} 중 ${won(s.spentTotal)} 씀 → 남은 돈 ${won(s.remainingTotal)}, 남은 사용일 ${s.remainingSpendDays}일`);
  lines.push(
    s.phase === "before"
      ? `- 오늘은 계획 시작 전이에요.`
      : s.phase === "after"
        ? `- 계획 기간이 끝났어요.`
        : s.isSpendDay
          ? `- 오늘은 돈 쓰는 날이에요.`
          : `- 오늘은 무지출 날이에요.${s.nextSpendDate ? ` 다음 사용일 ${shortDateLabel(s.nextSpendDate)}` : ""}`,
  );
  for (const e of s.envelopes) {
    const today =
      e.availableToday != null ? `, 오늘 한도 ${won(e.todayLimit!)} 중 ${won(e.spentToday)} 씀 → 오늘 남은 돈 ${won(e.availableToday)}` : "";
    lines.push(
      `- ${e.envelope.name}: 칸 ${won(e.envelope.total_amount)} (하루 ${won(e.envelope.daily_amount)}), 쓴 돈 ${won(e.spent)}, 남은 돈 ${won(e.remaining)}${today}`,
    );
  }
  for (const x of s.noSpendDaySpending) lines.push(`- ⚠️ 무지출 날 ${shortDateLabel(x.date)}에 ${won(x.amount)} 씀`);
  if (s.unassigned.length) {
    lines.push(`- 칸에 안 들어간 지출 ${s.unassigned.length}건 (${won(s.unassigned.reduce((a, b) => a + b.amount, 0))})`);
  }
  return lines.join("\n");
}

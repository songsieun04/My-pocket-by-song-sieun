import type { DashboardData } from "@/lib/dashboard";
import { kstDateLabel, relativeKstDay, relativeKstTime, won, wonCompact } from "@/lib/format";
import { FileDrop } from "./file-drop";
import { PlanSection } from "./plan-cards";
import { EnvelopeSelect } from "./plan-controls";
import { SplitButton } from "./split-sheet";
import type { Category, Transaction } from "@/types/db";

// ---------------------------------------------------------------------------
// 공통
// ---------------------------------------------------------------------------
function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10 ${className}`}>
      {children}
    </section>
  );
}

function ProgressBar({ ratio, tone }: { ratio: number; tone: Tone }) {
  const pct = Math.min(100, Math.max(0, ratio * 100));
  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div className={`h-full rounded-full transition-[width] ${TONE_BAR[tone]}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

type Tone = "good" | "warn" | "over";
const TONE_BAR: Record<Tone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  over: "bg-rose-500",
};
const TONE_TEXT: Record<Tone, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  over: "text-rose-600 dark:text-rose-400",
};

function toneFor(used: number, limit: number): Tone {
  if (limit <= 0 || used > limit) return "over";
  return used / limit >= 0.8 ? "warn" : "good";
}

// ---------------------------------------------------------------------------
// 화면
// ---------------------------------------------------------------------------
export function Dashboard({ data }: { data: DashboardData }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="px-1 text-sm text-zinc-500 dark:text-zinc-400">{kstDateLabel(data.today)}</p>
      {data.isDemo && <DemoBanner />}
      {data.board.plan ? (
        <PlanSection board={data.board} today={data.today} isDemo={data.isDemo} />
      ) : (
        <>
          {data.status === "ok" ? (
            <>
              <TodayCard data={data} />
              <MonthCard data={data} />
            </>
          ) : (
            <NoBudgetCard />
          )}
          <PlanSection board={data.board} today={data.today} isDemo={data.isDemo} />
        </>
      )}
      <FileDrop />
      <RecentTransactions items={data.recent} data={data} />
    </div>
  );
}

function DemoBanner() {
  return (
    <div className="rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-800 ring-1 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-900">
      <strong className="font-semibold">데모 모드</strong> — <code>.env.local</code>에 Supabase 정보를 넣으면 실제 데이터가 표시돼요.
    </div>
  );
}

function TodayCard({ data }: { data: Extract<DashboardData, { status: "ok" }> }) {
  const { result, spentToday } = data;
  const tone = toneFor(spentToday, result.dailyLimit);
  const left = result.availableToday;

  return (
    <Card className="pb-6">
      <h2 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">오늘 쓸 수 있는 돈</h2>
      <p className={`mt-2 text-4xl font-bold tracking-tight tabular-nums ${left < 0 ? TONE_TEXT.over : ""}`}>
        {left < 0 ? `−${won(-left)}` : won(left)}
      </p>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        {left < 0 ? "오늘 한도를 넘었어요. 내일 한도가 줄어들어요." : tone === "warn" ? "오늘 한도에 거의 다 왔어요." : "좋아요, 여유 있게 쓰고 있어요."}
      </p>

      <div className="mt-5">
        <ProgressBar ratio={result.dailyLimit > 0 ? spentToday / result.dailyLimit : 1} tone={tone} />
        <div className="mt-2 flex justify-between text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
          <span>오늘 {won(spentToday)} 씀</span>
          <span>하루 한도 {won(result.dailyLimit)}</span>
        </div>
      </div>
    </Card>
  );
}

function MonthCard({ data }: { data: Extract<DashboardData, { status: "ok" }> }) {
  const { result, spentThisMonth, fixedTotal, budget, today } = data;
  const tone = toneFor(spentThisMonth, result.variableBudget);

  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{today.month}월 남은 예산</h2>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">{result.remainingDays}일 남음</span>
      </div>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${result.overBudget ? TONE_TEXT.over : ""}`}>
        {result.remainingBudget < 0 ? `−${won(-result.remainingBudget)}` : won(result.remainingBudget)}
      </p>

      <div className="mt-4">
        <ProgressBar ratio={result.variableBudget > 0 ? spentThisMonth / result.variableBudget : 1} tone={tone} />
        <div className="mt-2 flex justify-between text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
          <span>{won(spentThisMonth)} 씀</span>
          <span>변동 예산 {won(result.variableBudget)}</span>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
        <Stat label="월 예산" value={wonCompact(budget.total_budget)} />
        <Stat label="고정비" value={wonCompact(fixedTotal)} />
        <Stat label="저축 목표" value={wonCompact(budget.savings_goal)} />
      </dl>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-zinc-50 px-2 py-3 dark:bg-zinc-800/60">
      <dt className="text-[11px] text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}

function NoBudgetCard() {
  return (
    <Card>
      <h2 className="font-semibold">생활비 계획이 아직 없어요</h2>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        🤖 AI 비서에게 나눠모으기 화면이나 정산서를 보여주고 계획을 만들어 달라고 해 주세요.
      </p>
    </Card>
  );
}

const CATEGORY_ICON: Record<Category, string> = {
  식비: "🍚", "카페/간식": "☕", 배달: "🛵", "편의점/마트": "🛒", 교통: "🚇", 쇼핑: "🛍️",
  "문화/여가": "🎬", "의료/건강": "💊", "주거/통신": "🏠", 구독: "🔁", 이체: "↔️", 수입: "💰", 기타: "•",
};

function RecentTransactions({ items, data }: { items: Transaction[]; data: DashboardData }) {
  const { plan, envelopeOf } = data.board;
  const envelopeOptions = plan?.envelopes.map((e) => ({ id: e.envelope.id, name: e.envelope.name, emoji: e.envelope.emoji })) ?? [];
  return (
    <Card>
      <h2 className="text-sm font-medium text-zinc-500 dark:text-zinc-400">최근 결제 내역</h2>
      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
          아직 결제 내역이 없어요.
          <br />
          결제 알림이 들어오면 여기에 바로 보여요.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
          {items.map((tx) => (
            <li key={tx.id} className="flex items-center gap-3 py-3">
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-100 text-lg dark:bg-zinc-800"
              >
                {CATEGORY_ICON[tx.category] ?? "•"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{tx.merchant ?? "알 수 없는 가맹점"}</p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {tx.category} · {relativeKstTime(tx.occurred_at, data.today)}
                  {tx.bank ? ` · ${tx.bank}` : ""}
                  {tx.is_fixed ? " · 고정비" : ""}
                  {tx.cancelled_at ? (
                    <span className="text-rose-600 dark:text-rose-400"> · 취소됨</span>
                  ) : (
                    tx.parse_status === "needs_review" && <span className="text-amber-600 dark:text-amber-400"> · 확인 필요</span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {tx.cancelled_at ? (
                  <span className="font-semibold tabular-nums text-zinc-400 line-through">−{won(tx.amount)}</span>
                ) : tx.my_share != null ? (
                  <span className="text-right leading-tight">
                    <span className="block font-semibold tabular-nums">−{won(tx.my_share)}</span>
                    <span className="block text-[11px] text-zinc-400 line-through tabular-nums">{won(tx.amount)}</span>
                  </span>
                ) : (
                  <span
                    className={`font-semibold tabular-nums ${tx.direction === "income" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
                  >
                    {tx.direction === "income" ? "+" : "−"}
                    {won(tx.amount)}
                  </span>
                )}
                {tx.id in envelopeOf && (
                  <EnvelopeSelect
                    transactionId={tx.id}
                    current={envelopeOf[tx.id]}
                    manual={tx.envelope_manual}
                    envelopes={envelopeOptions}
                    isDemo={data.isDemo}
                  />
                )}
                {tx.direction === "expense" && !tx.cancelled_at && (
                  <SplitButton
                    isDemo={data.isDemo}
                    target={{
                      id: tx.id,
                      amount: tx.amount,
                      merchant: tx.merchant,
                      dayLabel: relativeKstDay(tx.occurred_at, data.today),
                      splitPeople: tx.split_people,
                      myShare: tx.my_share,
                    }}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-4" aria-label="불러오는 중">
      <div className="h-4 w-28 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-44 rounded-3xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-52 rounded-3xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-64 rounded-3xl bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}

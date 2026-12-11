import { relativeKstTime, won } from "@/lib/format";
import type { KstDate } from "@/lib/budget";
import type { MoneyBoard } from "@/lib/plan-data";
import { shortDateLabel, type PlanStatus } from "@/lib/plan";
import type { Account, AccountKind, MoneyTodo } from "@/types/db";
import { BalanceEditor, EnvelopeSelect, TodoCheck } from "./plan-controls";

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10 ${className}`}>
      {children}
    </section>
  );
}

function Bar({ used, limit }: { used: number; limit: number }) {
  const over = limit <= 0 ? used > 0 : used > limit;
  const ratio = limit > 0 ? used / limit : used > 0 ? 1 : 0;
  const pct = Math.min(100, Math.max(0, ratio * 100));
  const color = over ? "bg-rose-500" : ratio >= 0.8 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

const signedWon = (n: number) => (n < 0 ? `−${won(-n)}` : won(n));
const num = (n: number) => `${n < 0 ? "−" : ""}${new Intl.NumberFormat("ko-KR").format(Math.abs(n))}`;
const muted = "text-zinc-500 dark:text-zinc-400";

// ---------------------------------------------------------------------------
// 오늘 카드
// ---------------------------------------------------------------------------
export function PlanTodayCard({ plan }: { plan: PlanStatus }) {
  const spentTodayOnNoSpend = plan.noSpendDaySpending.find((x) => x.date === plan.today)?.amount ?? 0;

  if (plan.phase === "active" && plan.isSpendDay) {
    const available = plan.envelopes.reduce((s, e) => s + (e.availableToday ?? 0), 0);
    return (
      <Card className="pb-6">
        <h2 className={`text-sm font-medium ${muted}`}>오늘 쓸 수 있는 돈</h2>
        <p className={`mt-2 text-4xl font-bold tracking-tight tabular-nums ${available < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
          {signedWon(available)}
        </p>
        <ul className="mt-5 flex flex-col gap-4">
          {plan.envelopes.map((e) => {
            const limit = e.todayLimit ?? 0;
            const left = e.availableToday ?? 0;
            const carried = limit - e.envelope.daily_amount;
            return (
              <li key={e.envelope.id}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {e.envelope.emoji} {e.envelope.name}
                  </span>
                  <span className={`font-semibold tabular-nums ${left < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
                    {left < 0 ? `${won(-left)} 초과` : `${won(left)} 남음`}
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar used={e.spentToday} limit={limit} />
                </div>
                <p className={`mt-1 flex justify-between text-xs tabular-nums ${muted}`}>
                  <span>오늘 {won(e.spentToday)} 씀</span>
                  <span>
                    한도 {won(limit)}
                    {carried !== 0 && ` (${carried > 0 ? "이월 +" : "이월 −"}${won(Math.abs(carried))})`}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      </Card>
    );
  }

  const title =
    plan.phase === "before" ? "아직 계획 시작 전이에요" : plan.phase === "after" ? "계획 기간이 끝났어요" : "오늘은 무지출 날 🙅";
  const sub =
    plan.phase === "after"
      ? `${won(plan.remainingTotal)} 남기고 마무리했어요. 다음 계획을 세워 주세요.`
      : plan.nextSpendDate
        ? `다음 사용일은 ${shortDateLabel(plan.nextSpendDate)}이에요.`
        : "남은 사용일이 없어요.";

  return (
    <Card className="pb-6">
      <h2 className={`text-sm font-medium ${muted}`}>{plan.plan.name}</h2>
      <p className="mt-2 text-3xl font-bold tracking-tight">{title}</p>
      <p className={`mt-1 text-sm ${muted}`}>{sub}</p>
      {spentTodayOnNoSpend > 0 && (
        <p className="mt-3 rounded-2xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">
          오늘 {won(spentTodayOnNoSpend)}을 썼어요. 칸에서 빠지고 다음 사용일 한도가 줄어들어요.
        </p>
      )}
      {plan.phase !== "after" && plan.nextSpendDate && (
        <div className="mt-4 rounded-2xl bg-zinc-50 px-4 py-3 dark:bg-zinc-800/60">
          <p className={`text-xs ${muted}`}>{shortDateLabel(plan.nextSpendDate)} 한도</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {plan.envelopes.map((e) => (
              <li key={e.envelope.id} className="tabular-nums">
                {e.envelope.emoji} {e.envelope.name} <strong className="font-semibold">{signedWon(e.nextLimit ?? 0)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 칸별 잔액 + 날짜별 계획표
// ---------------------------------------------------------------------------
export function PlanOverviewCard({ plan }: { plan: PlanStatus }) {
  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <h2 className={`text-sm font-medium ${muted}`}>나눠모으기 남은 돈</h2>
        <span className={`text-xs ${muted}`}>남은 사용일 {plan.remainingSpendDays}일</span>
      </div>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${plan.remainingTotal < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
        {signedWon(plan.remainingTotal)}
        <span className={`ml-1.5 text-sm font-normal ${muted}`}>/ {won(plan.total)}</span>
      </p>

      <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
        {plan.envelopes.map((e) => (
          <li key={e.envelope.id} className="rounded-2xl bg-zinc-50 px-2 py-3 dark:bg-zinc-800/60">
            <p className={`text-[11px] ${muted}`}>
              {e.envelope.emoji} {e.envelope.name}
            </p>
            <p className={`mt-0.5 text-sm font-semibold tabular-nums ${e.remaining < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
              {signedWon(e.remaining)}
            </p>
            <div className="mt-2 px-1">
              <Bar used={e.spent} limit={e.envelope.total_amount} />
            </div>
          </li>
        ))}
      </ul>

      <table className="mt-5 w-full text-sm whitespace-nowrap tabular-nums">
        <thead>
          <tr className={`text-left text-xs ${muted}`}>
            <th className="pb-2 font-medium">날짜 <span className="font-normal">(단위: 원)</span></th>
            <th className="pb-2 text-right font-medium">계획</th>
            <th className="pb-2 text-right font-medium">실제</th>
            <th className="pb-2 text-right font-medium">남은 돈</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {plan.days.map((d) => (
            <tr
              key={d.date}
              className={
                !d.isSpendDay
                  ? "text-rose-600 dark:text-rose-400"
                  : d.isToday
                    ? "bg-emerald-50 font-semibold dark:bg-emerald-950/50"
                    : d.actual == null
                      ? muted
                      : ""
              }
            >
              <td className="py-2 pl-1">
                {shortDateLabel(d.date)}
                {d.isToday && " 오늘"}
                {!d.isSpendDay && " 무지출"}
              </td>
              <td className="py-2 text-right">{d.isSpendDay ? num(d.planned) : "—"}</td>
              <td className="py-2 text-right">{d.actual == null ? "" : num(d.actual)}</td>
              <td className="py-2 pr-1 text-right">{num(d.balanceAfter)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`mt-3 text-xs ${muted}`}>
        {plan.plan.start_date.slice(5).replace("-", "/")} ~ {plan.plan.end_date.slice(5).replace("-", "/")} · 표에 없는 날은 무지출 날이에요. 덜 쓰거나 더 쓴 돈은 다음 사용일로 이월돼요.
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 칸에 안 들어간 지출
// ---------------------------------------------------------------------------
export function UnassignedCard({ plan, today, isDemo }: { plan: PlanStatus; today: KstDate; isDemo: boolean }) {
  if (plan.unassigned.length === 0) return null;
  const options = plan.envelopes.map((e) => ({ id: e.envelope.id, name: e.envelope.name, emoji: e.envelope.emoji }));
  const total = plan.unassigned.reduce((s, t) => s + t.amount, 0);
  return (
    <Card>
      <h2 className="font-semibold">칸 밖 지출 {plan.unassigned.length}건 · {won(total)}</h2>
      <p className={`mt-1 text-sm ${muted}`}>택시·저녁·커피 어디에도 안 맞는 결제예요. 칸에 넣을 거면 오른쪽에서 골라 주세요.</p>
      <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
        {plan.unassigned.slice(0, 10).map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{t.merchant ?? "알 수 없는 가맹점"}</p>
              <p className={`truncate text-xs ${muted}`}>
                {t.category} · {relativeKstTime(t.occurred_at, today)}
              </p>
            </div>
            <span className="font-semibold tabular-nums">−{won(t.amount)}</span>
            <EnvelopeSelect transactionId={t.id} current={null} manual={false} envelopes={options} isDemo={isDemo} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 계좌 현황
// ---------------------------------------------------------------------------
const KIND_BADGE: Record<AccountKind, { label: string; className: string }> = {
  spending: { label: "생활비", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  savings: { label: "저축", className: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  locked: { label: "사용 금지", className: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
  piggy: { label: "자투리", className: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  other: { label: "기타", className: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300" },
};

export function AccountsCard({ accounts, isDemo }: { accounts: Account[]; isDemo: boolean }) {
  if (accounts.length === 0) return null;
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  const spendable = accounts.filter((a) => a.kind === "spending").reduce((s, a) => s + a.balance, 0);
  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <h2 className={`text-sm font-medium ${muted}`}>계좌 현황</h2>
        <span className={`text-xs ${muted}`}>금액을 누르면 고칠 수 있어요</span>
      </div>
      <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
        {accounts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-medium">
                <span className="truncate">
                  {a.institution ? `${a.institution} ` : ""}
                  {a.name}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${KIND_BADGE[a.kind].className}`}>
                  {KIND_BADGE[a.kind].label}
                </span>
              </p>
              {a.note && <p className={`truncate text-xs ${muted}`}>{a.note}</p>}
            </div>
            <BalanceEditor accountId={a.id} balance={a.balance} isDemo={isDemo} />
          </li>
        ))}
      </ul>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-center">
        <div className="rounded-2xl bg-zinc-50 px-2 py-3 dark:bg-zinc-800/60">
          <dt className={`text-[11px] ${muted}`}>합계</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{won(total)}</dd>
        </div>
        <div className="rounded-2xl bg-emerald-50 px-2 py-3 dark:bg-emerald-950/60">
          <dt className="text-[11px] text-emerald-700 dark:text-emerald-300">실제 쓸 수 있는 돈</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{won(spendable)}</dd>
        </div>
      </dl>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 할 일
// ---------------------------------------------------------------------------
export function TodosCard({ todos, today, isDemo }: { todos: MoneyTodo[]; today: string; isDemo: boolean }) {
  if (todos.length === 0) return null;
  return (
    <Card>
      <h2 className={`text-sm font-medium ${muted}`}>돈 관련 할 일</h2>
      <ul className="mt-2 flex flex-col gap-3">
        {todos.map((t) => {
          const done = Boolean(t.done_at);
          const overdue = !done && t.due_date != null && t.due_date < today;
          const dueToday = !done && t.due_date === today;
          return (
            <li key={t.id} className="flex items-start gap-3">
              <TodoCheck todoId={t.id} done={done} isDemo={isDemo} label={t.title} />
              <div className={`min-w-0 flex-1 ${done ? "text-zinc-400 line-through" : ""}`}>
                <p className="font-medium">{t.title}</p>
                <p className={`text-xs ${overdue ? "text-rose-600 dark:text-rose-400" : dueToday ? "text-emerald-700 dark:text-emerald-300" : muted}`}>
                  {t.due_date ? `${shortDateLabel(t.due_date)}${dueToday ? " · 오늘" : overdue ? " · 지났어요" : ""}` : "날짜 없음"}
                  {t.detail ? ` · ${t.detail}` : ""}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function PlanSection({ board, today, isDemo }: { board: MoneyBoard; today: KstDate; isDemo: boolean }) {
  const todayKey = `${today.year}-${String(today.month).padStart(2, "0")}-${String(today.day).padStart(2, "0")}`;
  return (
    <>
      {board.plan && <PlanTodayCard plan={board.plan} />}
      <TodosCard todos={board.todos} today={todayKey} isDemo={isDemo} />
      {board.plan && <UnassignedCard plan={board.plan} today={today} isDemo={isDemo} />}
      {board.plan && <PlanOverviewCard plan={board.plan} />}
      <AccountsCard accounts={board.accounts} isDemo={isDemo} />
    </>
  );
}

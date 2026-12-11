/**
 * 나눠모으기 계획 기준 아침 브리핑 문구 — 순수 함수 (텔레그램 HTML 모드).
 */
import { shortDateLabel, type PlanStatus } from "../plan.ts";
import { escapeHtml, type Coaching } from "./message.ts";

const won = (n: number) => `${n < 0 ? "−" : ""}${new Intl.NumberFormat("ko-KR").format(Math.abs(n))}원`;

export interface PlanBriefingInput {
  plan: PlanStatus;
  yesterday: { total: number; items: { merchant: string; amount: number }[] };
  todos: { title: string; due_date: string | null; done_at: string | null }[];
}

/** 오늘·내일·지난 할 일 (안 한 것만) */
export function dueTodos(input: PlanBriefingInput): PlanBriefingInput["todos"] {
  const tomorrow = nextDay(input.plan.today);
  return input.todos.filter((t) => !t.done_at && t.due_date != null && t.due_date <= tomorrow);
}

function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export function fallbackPlanCoaching(input: PlanBriefingInput): Coaching {
  const { plan } = input;
  const missions: Coaching["missions"] = [];
  let comment: string;

  if (plan.phase === "after") {
    comment = `계획 기간이 끝났어요. ${won(plan.remainingTotal)} 남았어요. 다음 계획을 세워 봐요.`;
  } else if (!plan.isSpendDay) {
    const spentYesterdayOnNoSpend = input.yesterday.total > 0 && plan.noSpendDaySpending.length > 0;
    comment = spentYesterdayOnNoSpend
      ? "무지출 날에 쓴 돈이 있어요. 다음 사용일 한도에서 빠지니 오늘은 꼭 0원으로 버텨요."
      : "오늘은 무지출 날이에요. 지갑은 넣어 두고 0원 하루 도전!";
    missions.push({ title: "오늘 0원 쓰기", detail: plan.nextSpendDate ? `다음 사용일은 ${shortDateLabel(plan.nextSpendDate)}이에요.` : "남은 사용일이 없어요." });
  } else {
    const over = plan.envelopes.filter((e) => (e.todayLimit ?? 0) < e.envelope.daily_amount);
    comment = over.length
      ? `${over.map((e) => e.envelope.name).join("·")} 칸은 지난번에 더 써서 오늘 한도가 줄었어요.`
      : "지금까지 계획대로 잘 지키고 있어요. 오늘도 칸 한도 안에서!";
    const tightest = [...plan.envelopes].sort((a, b) => (a.todayLimit ?? 0) - (b.todayLimit ?? 0))[0];
    if (tightest) missions.push({ title: `${tightest.envelope.name} ${won(tightest.todayLimit ?? 0)} 안에서`, detail: "오늘 한도가 가장 빠듯한 칸이에요." });
  }
  for (const t of dueTodos(input).slice(0, 1)) {
    missions.push({ title: t.title, detail: t.due_date ? `${shortDateLabel(t.due_date)}까지 할 일이에요.` : "잊지 말고 챙겨요." });
  }
  return { comment, missions: missions.slice(0, 2) };
}

export function buildPlanBriefingMessage(input: PlanBriefingInput, coaching: Coaching): string {
  const { plan, yesterday } = input;
  const lines: string[] = [];
  lines.push(`☀️ <b>${shortDateLabel(plan.today)} 아침 브리핑</b>`, "");

  if (plan.phase === "active" && plan.isSpendDay) {
    const total = plan.envelopes.reduce((s, e) => s + (e.todayLimit ?? 0), 0);
    lines.push(`💰 오늘 쓸 수 있는 돈: <b>${won(total)}</b>`);
    for (const e of plan.envelopes) {
      const carried = (e.todayLimit ?? 0) - e.envelope.daily_amount;
      lines.push(
        `   ${e.envelope.emoji ?? "·"} ${escapeHtml(e.envelope.name)} ${won(e.todayLimit ?? 0)}${carried ? ` (이월 ${carried > 0 ? "+" : ""}${won(carried)})` : ""}`,
      );
    }
  } else if (plan.phase === "after") {
    lines.push(`🏁 <b>${escapeHtml(plan.plan.name)}</b> 기간이 끝났어요`);
  } else {
    lines.push(plan.phase === "before" ? "🗓 계획 시작 전이에요" : "🙅 오늘은 <b>무지출 날</b>이에요");
    if (plan.nextSpendDate) {
      lines.push(
        `   다음 사용일 ${shortDateLabel(plan.nextSpendDate)}: ${plan.envelopes.map((e) => `${escapeHtml(e.envelope.name)} ${won(e.nextLimit ?? 0)}`).join(" · ")}`,
      );
    }
  }

  lines.push(`👛 나눠모으기 남은 돈: ${won(plan.remainingTotal)} / ${won(plan.total)} · 남은 사용일 ${plan.remainingSpendDays}일`);
  lines.push(`🧾 어제 지출: ${won(yesterday.total)}`);
  for (const item of yesterday.items.slice(0, 5)) lines.push(`   · ${escapeHtml(item.merchant)} ${won(item.amount)}`);
  if (yesterday.items.length > 5) lines.push(`   · 외 ${yesterday.items.length - 5}건`);
  if (plan.unassigned.length) {
    lines.push(`⚠️ 칸 밖 지출 ${plan.unassigned.length}건 (${won(plan.unassigned.reduce((s, t) => s + t.amount, 0))}) — 앱에서 칸을 골라 주세요`);
  }

  const todos = dueTodos(input);
  if (todos.length) {
    lines.push("", "📌 <b>할 일</b>");
    for (const t of todos.slice(0, 3)) lines.push(`   · ${escapeHtml(t.title)}${t.due_date ? ` (${shortDateLabel(t.due_date)})` : ""}`);
  }

  lines.push("", `🧑‍🏫 ${escapeHtml(coaching.comment)}`);
  if (coaching.missions.length) {
    lines.push("", "🎯 <b>오늘의 미션</b>");
    coaching.missions.slice(0, 2).forEach((m, i) => lines.push(`${i + 1}. <b>${escapeHtml(m.title)}</b>`, `   ${escapeHtml(m.detail)}`));
  }
  return lines.join("\n");
}

/** AI 코치에게 넘길 데이터 (코드가 계산한 숫자만) */
export function planPromptData(input: PlanBriefingInput) {
  const { plan } = input;
  return {
    today: plan.today,
    planName: plan.plan.name,
    phase: plan.phase,
    isSpendDay: plan.isSpendDay,
    spendDates: plan.plan.spend_dates,
    nextSpendDate: plan.nextSpendDate,
    remainingSpendDays: plan.remainingSpendDays,
    total: plan.total,
    remainingTotal: plan.remainingTotal,
    envelopes: plan.envelopes.map((e) => ({
      name: e.envelope.name,
      dailyAmount: e.envelope.daily_amount,
      totalAmount: e.envelope.total_amount,
      spent: e.spent,
      remaining: e.remaining,
      todayLimit: e.todayLimit,
      nextLimit: e.nextLimit,
    })),
    noSpendDaySpending: plan.noSpendDaySpending,
    unassigned: plan.unassigned.slice(0, 10).map((t) => ({ merchant: t.merchant, amount: t.amount, category: t.category })),
    yesterday: input.yesterday,
    todos: dueTodos(input).map((t) => ({ title: t.title, dueDate: t.due_date })),
  };
}

/**
 * AI 비서에게 넘길 "내 가계부 요약" 만들기 — 순수 함수, 외부 의존성 없음.
 *
 * AI 가 수백 개 숫자를 직접 더하면 틀리기 쉬우므로, 합계·순위는 여기서 미리 계산해서 넘기고
 * AI 는 그 숫자를 읽고 설명만 하게 합니다. 원본 거래 목록도 함께 넘겨서 "지난주 화요일 뭐 샀지?" 같은 질문에 답하게 합니다.
 */
import { formatKstDate, toKstDate, type KstDate } from "../budget.ts";
import type { Category, Transaction } from "../../types/db.ts";

export type AssistantTx = Pick<
  Transaction,
  "occurred_at" | "merchant" | "amount" | "my_share" | "split_people" | "direction" | "category" | "cancelled_at" | "bank" | "is_fixed"
>;

export interface BudgetSnapshot {
  totalBudget: number;
  savingsGoal: number;
  fixedTotal: number;
  variableBudget: number;
  spentThisMonth: number;
  remainingBudget: number;
  remainingDays: number;
  dailyLimit: number;
  availableToday: number;
  spentToday: number;
  overBudget: boolean;
}

/** 목록에 넣을 최대 거래 수 (최근 것부터) */
export const MAX_LISTED_TX = 400;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const num = new Intl.NumberFormat("ko-KR");
const won = (n: number) => `${num.format(n)}원`;

function kstParts(iso: string): { date: KstDate; key: string; time: string; weekday: string } {
  const at = new Date(iso);
  const date = toKstDate(at);
  const kst = new Date(at.getTime() + 9 * 3_600_000);
  const time = `${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
  const weekday = WEEKDAYS[new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()];
  return { date, key: formatKstDate(date), time, weekday };
}

/** 지출로 셀 금액: 취소·이체·수입은 0, 더치페이는 내 몫 */
export function spendingOf(tx: AssistantTx): number {
  if (tx.direction !== "expense" || tx.cancelled_at) return 0;
  return tx.my_share ?? tx.amount;
}

function sumBy<K>(items: AssistantTx[], key: (t: AssistantTx) => K, value: (t: AssistantTx) => number) {
  const map = new Map<K, { amount: number; count: number }>();
  for (const t of items) {
    const v = value(t);
    if (v <= 0) continue;
    const k = key(t);
    const cur = map.get(k) ?? { amount: 0, count: 0 };
    cur.amount += v;
    cur.count += 1;
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => b[1].amount - a[1].amount);
}

function monthKey(d: KstDate) {
  return `${d.year}-${String(d.month).padStart(2, "0")}`;
}

function shiftMonth(d: KstDate, delta: number): KstDate {
  const m = d.month - 1 + delta;
  return { year: d.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1, day: 1 };
}

export function buildAssistantContext(input: {
  now: Date;
  budget: BudgetSnapshot | null;
  transactions: AssistantTx[];
  isDemo?: boolean;
  /** 나눠모으기 계획·계좌·할 일 요약 (있으면 월 예산보다 우선) */
  moneyBoard?: string | null;
}): string {
  const { now, budget, isDemo, moneyBoard } = input;
  const today = toKstDate(now);
  const nowParts = kstParts(now.toISOString());
  const txs = [...input.transactions].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const withParts = txs.map((t) => ({ t, p: kstParts(t.occurred_at) }));
  const lines: string[] = [];

  // 시각(분 단위)은 넣지 않음: 매 질문마다 바뀌면 AI 쪽 캐시가 깨짐 → 현재 시각은 chat.ts 에서 따로 전달
  lines.push(`# 기준 날짜`, `${nowParts.key} (${nowParts.weekday}) (한국 시간)`);
  if (isDemo) lines.push(`※ 데모 모드: 아래는 화면 확인용 예시 데이터예요 (실제 결제 아님).`);

  if (moneyBoard) lines.push(``, moneyBoard);

  lines.push(``, `# 이번 달(${today.month}월) 월 예산`);
  if (moneyBoard && !budget) {
    lines.push(`- 월 예산 대신 위의 나눠모으기 계획으로 관리해요`);
  } else if (budget) {
    lines.push(
      `- 월 예산 ${won(budget.totalBudget)} / 저축 목표 ${won(budget.savingsGoal)} / 고정비 ${won(budget.fixedTotal)}`,
      `- 변동 예산(쓸 수 있는 돈 전체) ${won(budget.variableBudget)}`,
      `- 이번 달 변동 지출 ${won(budget.spentThisMonth)} → 남은 예산 ${won(budget.remainingBudget)} (오늘 포함 ${budget.remainingDays}일 남음)`,
      `- 오늘 하루 한도 ${won(budget.dailyLimit)}, 오늘 쓴 돈 ${won(budget.spentToday)}, 오늘 남은 돈 ${won(budget.availableToday)}`,
      budget.overBudget ? `- ⚠️ 이번 달 예산을 이미 초과했어요` : `- 예산 초과 아님`,
    );
  } else {
    lines.push(`- 이번 달 예산이 아직 설정되지 않았어요`);
  }

  // 월별 요약 (최근 3개월)
  lines.push(``, `# 월별 요약 (지출 = 취소·이체 제외, 더치페이는 내 몫만)`);
  for (let i = 0; i < 3; i++) {
    const m = shiftMonth(today, -i);
    const key = monthKey(m);
    const inMonth = withParts.filter(({ p }) => monthKey(p.date) === key).map(({ t }) => t);
    const spent = inMonth.reduce((s, t) => s + spendingOf(t), 0);
    const spentCount = inMonth.filter((t) => spendingOf(t) > 0).length;
    const income = inMonth.filter((t) => t.direction === "income" && !t.cancelled_at).reduce((s, t) => s + t.amount, 0);
    lines.push(`- ${key}${i === 0 ? " (이번 달, 진행 중)" : ""}: 지출 ${won(spent)} (${spentCount}건), 수입 ${won(income)}`);
    const cats = sumBy(inMonth, (t) => t.category as Category, spendingOf);
    if (cats.length) {
      lines.push(`  카테고리별: ${cats.map(([c, v]) => `${c} ${won(v.amount)}(${v.count}건)`).join(", ")}`);
    }
  }

  // 최근 14일 일별 지출
  lines.push(``, `# 최근 14일 일별 지출`);
  const daily = new Map<string, number>();
  for (const { t, p } of withParts) daily.set(p.key, (daily.get(p.key) ?? 0) + spendingOf(t));
  for (let i = 0; i < 14; i++) {
    const d = toKstDate(new Date(now.getTime() - i * 86_400_000));
    const key = formatKstDate(d);
    const wd = WEEKDAYS[new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()];
    lines.push(`- ${key} (${wd}) ${won(daily.get(key) ?? 0)}`);
  }

  // 최근 90일 가맹점 순위
  const since90 = now.getTime() - 90 * 86_400_000;
  const recent90 = txs.filter((t) => new Date(t.occurred_at).getTime() >= since90);
  const merchants = sumBy(recent90, (t) => t.merchant ?? "(가맹점 미상)", spendingOf).slice(0, 15);
  lines.push(``, `# 최근 90일 가맹점별 지출 TOP ${merchants.length}`);
  for (const [m, v] of merchants) lines.push(`- ${m}: ${won(v.amount)} (${v.count}건)`);

  // 요일별 (최근 90일)
  const byWeekday = sumBy(recent90, (t) => kstParts(t.occurred_at).weekday, spendingOf);
  if (byWeekday.length) {
    lines.push(``, `# 최근 90일 요일별 지출`);
    lines.push(byWeekday.map(([w, v]) => `${w} ${won(v.amount)}(${v.count}건)`).join(", "));
  }

  // 거래 목록
  const listed = withParts.slice(0, MAX_LISTED_TX);
  lines.push(
    ``,
    `# 거래 목록 (최근순 ${listed.length}건${withParts.length > listed.length ? `, 전체 ${withParts.length}건 중` : ""})`,
    `날짜 | 시각 | 가맹점/상대 | 카테고리 | 구분 | 금액 | 비고`,
  );
  for (const { t, p } of listed) {
    const kind = t.direction === "expense" ? "지출" : t.direction === "income" ? "수입" : "이체";
    const notes: string[] = [];
    if (t.cancelled_at) notes.push("취소됨(지출 아님)");
    if (t.my_share != null) notes.push(`${t.split_people}명 더치페이, 내 몫 ${won(t.my_share)}`);
    if (t.is_fixed) notes.push("고정비");
    if (t.bank) notes.push(t.bank);
    lines.push(`${p.key}(${p.weekday}) | ${p.time} | ${t.merchant ?? "-"} | ${t.category} | ${kind} | ${won(t.amount)} | ${notes.join(", ")}`);
  }
  if (listed.length === 0) lines.push(`(기록된 거래 없음)`);

  return lines.join("\n");
}

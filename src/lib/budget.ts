/**
 * 일일 가용 예산("오늘 쓸 수 있는 돈") 계산 — 순수 함수, 외부 의존성 없음.
 *
 *   변동 예산      = 월 총 예산 − 목표 저축액 − 고정 지출 합계
 *   오늘 한도      = (변동 예산 − 어제까지의 변동 지출) ÷ 오늘 포함 남은 일수
 *   오늘 남은 금액 = 오늘 한도 − 오늘 쓴 돈
 *
 * 오늘 한도는 "어제까지" 지출로 계산해서 하루 동안 고정됩니다.
 * (오늘 쓴 돈까지 넣으면 쓸수록 한도가 같이 움직여서 헷갈림)
 * 오늘 덜 쓰면 내일 한도가 늘고, 더 쓰면 내일 한도가 줄어듭니다.
 */

export const KST_TIMEZONE = "Asia/Seoul";

export interface KstDate {
  year: number;
  month: number; // 1-12
  day: number;
}

/** 임의의 시각을 한국 날짜로 변환 */
export function toKstDate(at: Date): KstDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: KST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 'YYYY-MM-DD' 형식 (DB date 컬럼용) */
export function formatKstDate(d: KstDate): string {
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000; // 한국은 서머타임 없음

/** 해당 KST 날짜 00:00 의 실제 시각(UTC Date) — DB 조회 범위용 */
export function kstStartOfDay(d: KstDate): Date {
  return new Date(Date.UTC(d.year, d.month - 1, d.day) - KST_OFFSET_MS);
}

/** 해당 KST 월 1일 00:00 의 실제 시각 */
export function kstStartOfMonth(d: KstDate): Date {
  return kstStartOfDay({ ...d, day: 1 });
}

/** 다음 달 1일 00:00 (KST) — 월 범위의 끝(미포함) */
export function kstStartOfNextMonth(d: KstDate): Date {
  return new Date(Date.UTC(d.year, d.month, 1) - KST_OFFSET_MS);
}

export interface BudgetInput {
  totalBudget: number;
  savingsGoal: number;
  fixedExpensesTotal: number;
  /** 이번 달 1일 ~ 어제까지의 변동 지출 합계 */
  spentBeforeToday: number;
  /** 오늘(KST) 변동 지출 합계 */
  spentToday: number;
  today: KstDate;
}

export interface BudgetResult {
  variableBudget: number;
  /** 오늘 포함 남은 일수 */
  remainingDays: number;
  /** 이번 달 남은 변동 예산 (오늘 쓴 돈까지 반영) */
  remainingBudget: number;
  /** 오늘 하루 한도 (음수가 되면 0) */
  dailyLimit: number;
  /** 오늘 한도에서 남은 금액 (초과 시 음수) */
  availableToday: number;
  /** 이번 달 예산을 이미 초과했는지 */
  overBudget: boolean;
}

export function calculateDailyBudget(input: BudgetInput): BudgetResult {
  const { totalBudget, savingsGoal, fixedExpensesTotal, spentBeforeToday, spentToday, today } = input;

  const variableBudget = totalBudget - savingsGoal - fixedExpensesTotal;
  const remainingDays = daysInMonth(today.year, today.month) - today.day + 1;
  const remainingAtStartOfDay = variableBudget - spentBeforeToday;

  // 원 단위 내림: 한도를 살짝 보수적으로 잡음
  const dailyLimit = Math.max(0, Math.floor(remainingAtStartOfDay / remainingDays));

  return {
    variableBudget,
    remainingDays,
    remainingBudget: remainingAtStartOfDay - spentToday,
    dailyLimit,
    availableToday: dailyLimit - spentToday,
    overBudget: remainingAtStartOfDay - spentToday < 0,
  };
}

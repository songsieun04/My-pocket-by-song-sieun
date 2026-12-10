/**
 * 더치페이 계산 — 순수 함수, 외부 의존성 없음.
 *
 * 기본(인원수만 입력):
 *   1인당 = 총액 ÷ 인원수 를 올림 단위(1/10/100원)로 올림
 *   내 몫 = 총액 − 1인당 × (인원수 − 1)      ← 올림으로 생긴 차액만큼 내가 덜 냄
 * 내 부담 금액 직접 입력:
 *   1인당 = (총액 − 내 몫) ÷ (인원수 − 1) 를 올림
 */

export type RoundingUnit = 1 | 10 | 100;

export interface SplitInput {
  total: number;
  people: number;
  unit: RoundingUnit;
  /** 내 부담 금액을 직접 정할 때 */
  myShare?: number | null;
}

export interface SplitResult {
  /** 친구 한 명이 보낼 금액 */
  perPerson: number;
  /** 내가 실제로 부담하는 금액 (= 내 지출로 계산되는 금액) */
  myShare: number;
  /** 친구들에게 받을 총액 */
  toCollect: number;
  people: number;
}

export class SplitInputError extends Error {}

export function roundUp(value: number, unit: RoundingUnit): number {
  return Math.ceil(value / unit) * unit;
}

export function splitBill({ total, people, unit, myShare }: SplitInput): SplitResult {
  if (!Number.isInteger(total) || total <= 0) throw new SplitInputError("결제 금액이 올바르지 않아요");
  if (!Number.isInteger(people) || people < 2 || people > 50) throw new SplitInputError("인원수는 2~50명으로 입력해 주세요");

  const others = people - 1;

  if (myShare != null) {
    if (!Number.isInteger(myShare) || myShare < 0 || myShare > total) {
      throw new SplitInputError("내 부담 금액은 0원 이상, 결제 금액 이하로 입력해 주세요");
    }
    const perPerson = roundUp((total - myShare) / others, unit);
    return { perPerson, myShare, toCollect: perPerson * others, people };
  }

  const perPerson = roundUp(total / people, unit);
  // 올림 때문에 친구들 몫 합계가 총액을 넘으면 내 몫은 0원으로
  const mine = Math.max(0, total - perPerson * others);
  return { perPerson, myShare: mine, toCollect: perPerson * others, people };
}

/** 지출 계산에 쓰는 금액: 더치페이를 했으면 내 몫, 아니면 전체 금액 */
export function effectiveAmount(tx: { amount: number; my_share?: number | null }): number {
  return tx.my_share ?? tx.amount;
}

function formatWon(n: number): string {
  return `${new Intl.NumberFormat("ko-KR").format(n)}원`;
}

/** "오늘 [스타벅스] 총 30,000원 / 3명 정산 → 1인당 10,000원입니다! (카카오뱅크 3333-01-1234567)" */
export function buildSettlementMessage(opts: {
  dayLabel: string; // "오늘" | "어제" | "12월 8일"
  merchant: string | null;
  total: number;
  result: SplitResult;
  account?: string | null;
}): string {
  const where = opts.merchant ? `[${opts.merchant}]` : "";
  const account = opts.account?.trim() ? ` (${opts.account.trim()})` : "";
  return `${opts.dayLabel} ${where} 총 ${formatWon(opts.total)} / ${opts.result.people}명 정산 → 1인당 ${formatWon(opts.result.perPerson)}입니다!${account}`
    .replace(/\s{2,}/g, " ");
}

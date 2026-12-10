/**
 * 결제 취소·환불 알림 → 취소할 원래 결제 찾기. 순수 함수.
 *
 * 규칙 (보수적으로: 애매하면 아무것도 취소하지 않음)
 *  - 같은 금액, 아직 취소 안 된 지출, 최근 30일 안 (조회는 호출하는 쪽에서)
 *  - 가맹점 이름이 비슷하면 (공백·접미사 무시 후 포함 관계, 또는 앞 4글자 같음) 그중 가장 최근 것
 *  - 취소 알림에 가맹점이 없을 때만, 같은 금액 후보가 딱 하나면 그걸 취소
 *  - 입금(환불로 보이는 돈)은 가맹점이 맞을 때만 — 월급 같은 입금을 환불로 착각하지 않도록
 */

export interface CancelCandidate {
  id: string;
  merchant: string | null;
  occurred_at: string;
}

export function normalizeMerchant(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/\(\d+\)/g, "")
    .replace(/[_\s]*가승인$/, "")
    .replace(/_\d+$/, "")
    .replace(/[\s_\-.·()]/g, "");
}

export function merchantsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeMerchant(a);
  const y = normalizeMerchant(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  return x.length >= 4 && y.length >= 4 && x.slice(0, 4) === y.slice(0, 4);
}

export function pickCancellationTarget(
  candidates: CancelCandidate[],
  merchant: string | null,
  opts: { requireMerchantMatch?: boolean } = {},
): CancelCandidate | null {
  const newestFirst = [...candidates].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  if (merchant) {
    const matched = newestFirst.find((c) => merchantsMatch(c.merchant, merchant));
    if (matched) return matched;
    return null; // 가맹점이 다르면 금액이 같아도 취소하지 않음
  }
  if (opts.requireMerchantMatch) return null;
  return newestFirst.length === 1 ? newestFirst[0] : null;
}

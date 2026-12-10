/**
 * 파일(스크린샷·영수증·거래내역서)에서 읽은 거래를 "어떻게 반영할지" 정하기 — 순수 함수.
 *
 *  - add       새 거래로 추가
 *  - cancel    결제 취소·환불 → 이미 있는 원래 결제에 취소 표시
 *  - duplicate 이미 가계부에 있는 거래 (알림으로 이미 들어온 것 등) → 건너뜀
 *  - skip      반영할 수 없음 (날짜 오류, 취소할 원래 결제 없음 등)
 *
 * 중복 판단: 같은 금액·같은 구분이고, 시각이 있으면 10분 안, 없으면 같은 날.
 * 이미 있는 거래 하나는 한 번만 짝지어서, 같은 날 같은 금액을 두 번 산 경우도 구분합니다.
 */
import { pickCancellationTarget, type CancelCandidate } from "../cancel.ts";
import { isOwnerName } from "../parse/rule-parser.ts";
import type { Category, TransactionDirection } from "../../types/db.ts";

export interface ExtractedTx {
  /** YYYY-MM-DD (한국 날짜) */
  date: string;
  /** HH:MM (없으면 null) */
  time: string | null;
  amount: number;
  direction: TransactionDirection;
  isCancellation: boolean;
  merchant: string | null;
  category: Category;
  bank: string | null;
}

export interface ExistingTx {
  id: string;
  occurred_at: string;
  amount: number;
  direction: TransactionDirection;
  merchant: string | null;
  cancelled_at: string | null;
}

export type PlanAction = "add" | "cancel" | "duplicate" | "skip";

export interface PlannedItem extends ExtractedTx {
  /** 파일 안에서의 순서 (0부터) — 저장 시 중복 방지 키에 사용 */
  index: number;
  occurredAt: string;
  action: PlanAction;
  reason?: string;
  target?: { id: string; merchant: string | null; occurred_at: string };
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const CANCEL_LOOKBACK_MS = 31 * 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 3_600_000;

/** 한국 날짜·시각 → ISO. 시각을 모르면 그날 정오로 */
export function kstToIso(date: string, time: string | null): string | null {
  const d = DATE_RE.exec(date);
  if (!d) return null;
  const t = time ? TIME_RE.exec(time) : null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const utc = Date.UTC(y, m - 1, day, t ? Number(t[1]) : 12, t ? Number(t[2]) : 0) - KST_OFFSET_MS;
  const check = new Date(utc + KST_OFFSET_MS);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) return null;
  return new Date(utc).toISOString();
}

const kstDay = (iso: string) => new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);

export function planImport(
  extracted: ExtractedTx[],
  existing: ExistingTx[],
  opts: { now: Date; ownerNames?: string[] },
): PlannedItem[] {
  const used = new Set<string>();
  const items: PlannedItem[] = extracted.map((raw, index) => {
    const base = { ...raw, index, occurredAt: "" };
    const occurredAt = kstToIso(raw.date, raw.time);
    if (!occurredAt) return { ...base, action: "skip", reason: "날짜를 읽지 못했어요" };
    if (!Number.isInteger(raw.amount) || raw.amount <= 0) return { ...base, occurredAt, action: "skip", reason: "금액이 올바르지 않아요" };
    if (new Date(occurredAt).getTime() > opts.now.getTime() + 24 * 3_600_000) {
      return { ...base, occurredAt, action: "skip", reason: "미래 날짜예요" };
    }
    // 내 이름으로 오간 돈 = 내 계좌끼리 이동
    if (!raw.isCancellation && raw.direction !== "transfer" && isOwnerName(raw.merchant, opts.ownerNames ?? [])) {
      return { ...base, occurredAt, direction: "transfer", category: "이체", action: "add" };
    }
    return { ...base, occurredAt, action: "add" };
  });

  // 1) 같은 파일 안에서 결제 → 취소 짝 (거래내역서에 둘 다 있는 경우): 둘 다 반영하지 않음
  for (const c of items) {
    if (!c.isCancellation || c.action !== "add") continue;
    const pair = items.find(
      (o) =>
        o !== c && o.action === "add" && !o.isCancellation && o.direction === "expense" && o.amount === c.amount &&
        o.occurredAt <= c.occurredAt &&
        pickCancellationTarget([{ id: String(o.index), merchant: o.merchant, occurred_at: o.occurredAt }], c.merchant) !== null,
    );
    if (pair) {
      pair.action = "skip";
      pair.reason = "같은 파일 안에서 취소된 결제";
      c.action = "skip";
      c.reason = "같은 파일 안의 결제를 취소한 내역";
    }
  }

  // 2) 이미 가계부에 있는 거래와 중복인지
  for (const it of items) {
    if (it.action !== "add" || it.isCancellation) continue;
    const at = new Date(it.occurredAt).getTime();
    const match = existing.find((e) => {
      if (used.has(e.id) || e.amount !== it.amount || e.direction !== it.direction) return false;
      if (it.time) return Math.abs(new Date(e.occurred_at).getTime() - at) <= DUPLICATE_WINDOW_MS;
      return kstDay(e.occurred_at) === it.date;
    });
    if (match) {
      used.add(match.id);
      it.action = "duplicate";
      it.reason = "이미 가계부에 있어요";
    }
  }

  // 3) 취소·환불 → 원래 결제 찾기 (가맹점에서 들어온 입금은 같은 가맹점 결제가 있을 때만 환불로 봄)
  for (const it of items) {
    const maybeRefund = it.direction === "income" && Boolean(it.merchant);
    if (it.action !== "add" || !(it.isCancellation || maybeRefund)) continue;
    const at = new Date(it.occurredAt).getTime();
    const candidates: CancelCandidate[] = existing.filter((e) => {
      const t = new Date(e.occurred_at).getTime();
      return !used.has(e.id) && !e.cancelled_at && e.direction === "expense" && e.amount === it.amount &&
        t <= at + 24 * 3_600_000 && t >= at - CANCEL_LOOKBACK_MS;
    });
    const target = pickCancellationTarget(candidates, it.merchant, { requireMerchantMatch: !it.isCancellation });
    if (target) {
      used.add(target.id);
      it.action = "cancel";
      it.target = { id: target.id, merchant: target.merchant, occurred_at: target.occurred_at };
    } else if (it.isCancellation) {
      // 이미 취소 처리된 결제면 중복, 아니면 원래 결제를 못 찾은 것
      const already = existing.some((e) => e.cancelled_at && e.amount === it.amount && e.direction === "expense");
      it.action = already ? "duplicate" : "skip";
      it.reason = already ? "이미 취소 처리돼 있어요" : "취소할 원래 결제를 찾지 못했어요";
    }
  }

  return items;
}

export function summarizePlan(items: PlannedItem[]) {
  const count = (a: PlanAction) => items.filter((i) => i.action === a).length;
  return { add: count("add"), cancel: count("cancel"), duplicate: count("duplicate"), skip: count("skip") };
}

import "server-only";
import { createHash } from "node:crypto";
import { pickCancellationTarget, type CancelCandidate } from "@/lib/cancel";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { parseNotification, type ParsedNotification } from "@/lib/parse";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Transaction } from "@/types/db";

export const MAX_TEXT_LENGTH = 1000;
/** 같은 알림이 이 시간 안에 다시 오면 중복으로 보고 무시 (단축어/MacroDroid 중복 실행 대비) */
const DUPLICATE_WINDOW_MS = 3 * 60 * 1000;
/** 취소·환불 알림은 최근 30일 안의 결제만 찾아서 취소 */
const CANCEL_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

export interface IngestInput {
  text: string;
  /** 알림을 보낸 앱 이름 (MacroDroid 의 [not_app_name] 등) */
  app?: string | null;
  /** 알림 수신 시각. 없으면 서버 현재 시각 */
  receivedAt?: Date;
  /** true 면 해석만 하고 저장하지 않음 */
  dryRun?: boolean;
}

export type IngestResult =
  | { status: "saved"; parsed: ParsedNotification; transaction: Transaction }
  | { status: "preview"; parsed: ParsedNotification; reason: "dry-run" | "demo-mode" }
  | { status: "skipped"; parsed: ParsedNotification; reason: string }
  | { status: "duplicate"; parsed: ParsedNotification; existingId: string | null }
  /** 결제 취소·환불 알림 → 원래 결제를 찾아 취소 처리 (새 행은 만들지 않음) */
  | { status: "cancelled"; parsed: ParsedNotification; cancelled: Pick<Transaction, "id" | "merchant" | "occurred_at"> };

export class IngestInputError extends Error {}

export function normalizeText(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim();
}

export async function ingestNotification(input: IngestInput): Promise<IngestResult> {
  const text = normalizeText(input.text ?? "");
  if (!text) throw new IngestInputError("알림 텍스트가 비어 있어요");
  if (text.length > MAX_TEXT_LENGTH) throw new IngestInputError(`알림 텍스트가 너무 길어요 (최대 ${MAX_TEXT_LENGTH}자)`);

  const receivedAt = input.receivedAt ?? new Date();
  const parsed = await parseNotification(text, input.app);

  if (!parsed.isTransaction) {
    return { status: "skipped", parsed, reason: parsed.note ?? "결제/입금 알림이 아니에요" };
  }
  if (input.dryRun) return { status: "preview", parsed, reason: "dry-run" };
  if (!isSupabaseConfigured()) return { status: "preview", parsed, reason: "demo-mode" };

  const db = getSupabaseAdmin();

  // 1차 중복 확인: 최근 3분 안에 같은 원문이 저장됐는지
  const since = new Date(receivedAt.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  const dup = await db.from("transactions").select("id").eq("raw_text", text).gte("occurred_at", since).limit(1);
  if (dup.error) throw new Error(`중복 확인 실패: ${dup.error.message}`);
  if (dup.data.length > 0) return { status: "duplicate", parsed, existingId: dup.data[0].id };

  // 결제 취소·환불: 원래 결제에 취소 표시 (가맹점에서 온 입금은 환불일 수 있어 먼저 확인)
  const maybeRefund = parsed.direction === "income" && Boolean(parsed.merchant);
  if (parsed.isCancellation || maybeRefund) {
    const dupCancel = await db.from("transactions").select("id").eq("cancel_raw_text", text).gte("cancelled_at", since).limit(1);
    if (dupCancel.error) throw new Error(`중복 확인 실패: ${dupCancel.error.message}`);
    if (dupCancel.data.length > 0) return { status: "duplicate", parsed, existingId: dupCancel.data[0].id };

    const found = await db
      .from("transactions")
      .select("id, merchant, occurred_at")
      .eq("direction", "expense")
      .is("cancelled_at", null)
      .eq("amount", parsed.amount)
      .gte("occurred_at", new Date(receivedAt.getTime() - CANCEL_LOOKBACK_MS).toISOString())
      .lte("occurred_at", receivedAt.toISOString())
      .order("occurred_at", { ascending: false })
      .limit(20);
    if (found.error) throw new Error(`취소 대상 조회 실패: ${found.error.message}`);

    const target = pickCancellationTarget((found.data ?? []) as CancelCandidate[], parsed.merchant, {
      requireMerchantMatch: !parsed.isCancellation,
    });
    if (target) {
      const upd = await db
        .from("transactions")
        .update({ cancelled_at: receivedAt.toISOString(), cancel_raw_text: text })
        .eq("id", target.id)
        .is("cancelled_at", null); // 동시에 두 번 와도 한 번만
      if (upd.error) throw new Error(`취소 처리 실패: ${upd.error.message}`);
      return { status: "cancelled", parsed, cancelled: target };
    }
    if (parsed.isCancellation) {
      return { status: "skipped", parsed, reason: "취소할 원래 결제를 찾지 못했어요 (앱 연결 전 결제였을 수 있어요)" };
    }
    // 맞는 결제가 없는 입금 → 일반 입금으로 저장
  }

  // 2차 중복 방지: 같은 원문 + 같은 분(minute) 이면 DB unique 제약으로 차단 (동시에 두 번 온 경우)
  const minuteBucket = Math.floor(receivedAt.getTime() / 60_000);
  const rawHash = createHash("sha256").update(`${text}|${minuteBucket}`).digest("hex");

  const insert = await db
    .from("transactions")
    .insert({
      occurred_at: receivedAt.toISOString(),
      source: parsed.source,
      bank: parsed.bank,
      merchant: parsed.merchant,
      amount: parsed.amount,
      direction: parsed.direction,
      category: parsed.category,
      is_fixed: false,
      raw_text: text,
      raw_hash: rawHash,
      parse_status: parsed.parseStatus,
    })
    .select()
    .single();

  if (insert.error) {
    if (insert.error.code === "23505") return { status: "duplicate", parsed, existingId: null };
    throw new Error(`저장 실패: ${insert.error.message}`);
  }
  return { status: "saved", parsed, transaction: insert.data as Transaction };
}

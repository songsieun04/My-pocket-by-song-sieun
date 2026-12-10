import "server-only";
import { createHash } from "node:crypto";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { parseNotification, type ParsedNotification } from "@/lib/parse";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Transaction } from "@/types/db";

export const MAX_TEXT_LENGTH = 1000;
/** 같은 알림이 이 시간 안에 다시 오면 중복으로 보고 무시 (단축어/MacroDroid 중복 실행 대비) */
const DUPLICATE_WINDOW_MS = 3 * 60 * 1000;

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
  | { status: "duplicate"; parsed: ParsedNotification; existingId: string | null };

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

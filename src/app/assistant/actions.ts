"use server";

import { createHash } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { loadExistingForImport } from "@/lib/assistant/data";
import { MAX_EXTRACTED } from "@/lib/assistant/extract";
import { planImport, type ExtractedTx } from "@/lib/assistant/import-plan";
import { requireSession } from "@/lib/auth/server";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { detectSource, parseOwnerNames } from "@/lib/parse/rule-parser";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { CATEGORIES } from "@/types/db";

const ItemSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  amount: z.number().int().positive().max(1_000_000_000),
  direction: z.enum(["expense", "income", "transfer"]),
  isCancellation: z.boolean(),
  merchant: z.string().max(60).nullable(),
  category: z.enum(CATEGORIES),
  bank: z.string().max(30).nullable(),
});

const CommitSchema = z.object({
  fileSha: z.string().regex(/^[0-9a-f]{64}$/),
  fileName: z.string().max(120),
  items: z.array(ItemSchema).max(MAX_EXTRACTED),
  /** 사용자가 체크한 항목의 index */
  selected: z.array(z.number().int().min(0)).max(MAX_EXTRACTED),
});

export type CommitResult =
  | { ok: true; added: number; cancelled: number; skipped: number }
  | { ok: false; error: string };

/**
 * 파일 가져오기 미리보기에서 [반영하기] → 저장.
 * 브라우저가 보낸 판단(추가/취소)은 믿지 않고, 지금 DB 상태로 다시 계획을 세워서 그대로 실행합니다.
 */
export async function commitImport(input: z.input<typeof CommitSchema>): Promise<CommitResult> {
  await requireSession();
  const parsed = CommitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "요청 형식이 올바르지 않아요" };
  if (!isSupabaseConfigured()) return { ok: false, error: "데모 모드에서는 저장할 수 없어요 (Supabase 연결 후 사용)" };

  const { fileSha, fileName, items, selected } = parsed.data;
  const chosen = new Set(selected);
  const now = new Date();
  const dates = items.map((i) => i.date).sort();
  if (dates.length === 0) return { ok: true, added: 0, cancelled: 0, skipped: 0 };

  try {
    const existing = await loadExistingForImport(
      new Date(Date.parse(`${dates[0]}T00:00:00+09:00`) - 32 * 86_400_000).toISOString(),
      new Date(Date.parse(`${dates[dates.length - 1]}T00:00:00+09:00`) + 2 * 86_400_000).toISOString(),
    );
    const plan = planImport(items as ExtractedTx[], existing, { now, ownerNames: parseOwnerNames(process.env.OWNER_NAMES) });
    const db = getSupabaseAdmin();

    const rows = plan
      .filter((p) => chosen.has(p.index) && p.action === "add")
      .map((p) => {
        const label = `${p.date}${p.time ? ` ${p.time}` : ""} ${p.merchant ?? ""} ${p.amount}원`.trim();
        return {
          occurred_at: p.occurredAt,
          source: detectSource(p.bank ?? "", null),
          bank: p.bank,
          merchant: p.merchant,
          amount: p.amount,
          direction: p.direction,
          category: p.category,
          is_fixed: false,
          raw_text: `[파일 가져오기] ${fileName} · ${label}`,
          // 같은 파일을 두 번 올려도 같은 키 → DB unique 제약으로 한 번만 저장
          raw_hash: createHash("sha256").update(`import|${fileSha}|${p.index}|${label}`).digest("hex"),
          parse_status: "parsed" as const,
        };
      });

    let added = 0;
    if (rows.length) {
      const ins = await db.from("transactions").upsert(rows, { onConflict: "raw_hash", ignoreDuplicates: true }).select("id");
      if (ins.error) throw new Error(`저장 실패: ${ins.error.message}`);
      added = ins.data?.length ?? 0;
    }

    let cancelled = 0;
    for (const p of plan) {
      if (!chosen.has(p.index) || p.action !== "cancel" || !p.target) continue;
      const upd = await db
        .from("transactions")
        .update({ cancelled_at: p.occurredAt, cancel_raw_text: `[파일 가져오기] ${fileName} · ${p.date} ${p.merchant ?? ""} ${p.amount}원 취소` })
        .eq("id", p.target.id)
        .is("cancelled_at", null)
        .select("id");
      if (upd.error) throw new Error(`취소 처리 실패: ${upd.error.message}`);
      cancelled += upd.data?.length ?? 0;
    }

    if (added || cancelled) refresh();
    return { ok: true, added, cancelled, skipped: chosen.size - added - cancelled };
  } catch (error) {
    console.error("[assistant] 가져오기 저장 실패:", error);
    return { ok: false, error: "저장 중 오류가 났어요. 잠시 후 다시 해 주세요" };
  }
}

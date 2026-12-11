"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/server";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type PlanActionResult = { ok: true } | { ok: false; error: string };

const DEMO_ERROR: PlanActionResult = { ok: false, error: "데모 모드에서는 저장할 수 없어요" };
const Uuid = z.string().uuid();

/** 결제를 어느 칸으로 셀지: 칸 id / "auto"(자동 분류로 되돌리기) / "none"(칸에 안 셈) */
export async function setTransactionEnvelope(transactionId: string, choice: string): Promise<PlanActionResult> {
  await requireSession();
  if (!isSupabaseConfigured()) return DEMO_ERROR;
  if (!Uuid.safeParse(transactionId).success) return { ok: false, error: "잘못된 요청이에요" };

  const db = getSupabaseAdmin();
  let patch: { envelope_id: string | null; envelope_manual: boolean };
  if (choice === "auto") patch = { envelope_id: null, envelope_manual: false };
  else if (choice === "none") patch = { envelope_id: null, envelope_manual: true };
  else {
    if (!Uuid.safeParse(choice).success) return { ok: false, error: "잘못된 칸이에요" };
    const env = await db.from("plan_envelopes").select("id").eq("id", choice).maybeSingle();
    if (env.error || !env.data) return { ok: false, error: "칸을 찾을 수 없어요" };
    patch = { envelope_id: choice, envelope_manual: true };
  }

  const upd = await db.from("transactions").update(patch).eq("id", transactionId);
  if (upd.error) return { ok: false, error: "저장하지 못했어요" };
  refresh();
  return { ok: true };
}

const BalanceSchema = z.object({
  accountId: Uuid,
  balance: z.number().int().min(-100_000_000).max(10_000_000_000),
});

export async function updateAccountBalance(input: { accountId: string; balance: number }): Promise<PlanActionResult> {
  await requireSession();
  if (!isSupabaseConfigured()) return DEMO_ERROR;
  const parsed = BalanceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "금액을 다시 확인해 주세요" };

  const upd = await getSupabaseAdmin()
    .from("accounts")
    .update({ balance: parsed.data.balance })
    .eq("id", parsed.data.accountId);
  if (upd.error) return { ok: false, error: "저장하지 못했어요" };
  refresh();
  return { ok: true };
}

export async function setTodoDone(todoId: string, done: boolean): Promise<PlanActionResult> {
  await requireSession();
  if (!isSupabaseConfigured()) return DEMO_ERROR;
  if (!Uuid.safeParse(todoId).success) return { ok: false, error: "잘못된 요청이에요" };

  const upd = await getSupabaseAdmin()
    .from("money_todos")
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq("id", todoId);
  if (upd.error) return { ok: false, error: "저장하지 못했어요" };
  refresh();
  return { ok: true };
}

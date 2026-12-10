"use server";

import { refresh } from "next/cache";
import { requireSession } from "@/lib/auth/server";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { SplitInputError, splitBill, type RoundingUnit } from "@/lib/split";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type SplitActionResult = { ok: true; myShare: number | null } | { ok: false; error: string };

function parseUnit(v: unknown): RoundingUnit {
  return v === 10 || v === 100 ? v : 1;
}

/** 더치페이 적용: 금액은 브라우저 값이 아니라 DB 의 실제 결제 금액으로 다시 계산 */
export async function applySplit(input: {
  transactionId: string;
  people: number;
  unit: number;
  myShare: number | null;
}): Promise<SplitActionResult> {
  await requireSession();
  if (!isSupabaseConfigured()) return { ok: false, error: "데모 모드에서는 저장할 수 없어요" };

  const db = getSupabaseAdmin();
  const tx = await db.from("transactions").select("id, amount, direction, cancelled_at").eq("id", input.transactionId).maybeSingle();
  if (tx.error) return { ok: false, error: "결제 내역을 불러오지 못했어요" };
  if (!tx.data) return { ok: false, error: "결제 내역을 찾을 수 없어요" };
  if (tx.data.direction !== "expense") return { ok: false, error: "지출 내역만 더치페이할 수 있어요" };
  if (tx.data.cancelled_at) return { ok: false, error: "취소된 결제는 더치페이할 수 없어요" };

  let result;
  try {
    result = splitBill({ total: tx.data.amount, people: input.people, unit: parseUnit(input.unit), myShare: input.myShare });
  } catch (error) {
    if (error instanceof SplitInputError) return { ok: false, error: error.message };
    throw error;
  }

  const upd = await db
    .from("transactions")
    .update({ split_people: result.people, my_share: result.myShare })
    .eq("id", input.transactionId);
  if (upd.error) return { ok: false, error: "저장하지 못했어요" };

  refresh();
  return { ok: true, myShare: result.myShare };
}

export async function clearSplit(transactionId: string): Promise<SplitActionResult> {
  await requireSession();
  if (!isSupabaseConfigured()) return { ok: false, error: "데모 모드에서는 저장할 수 없어요" };

  const upd = await getSupabaseAdmin()
    .from("transactions")
    .update({ split_people: null, my_share: null })
    .eq("id", transactionId);
  if (upd.error) return { ok: false, error: "해제하지 못했어요" };

  refresh();
  return { ok: true, myShare: null };
}

"use server";

import { refresh } from "next/cache";
import { requireSession } from "@/lib/auth/server";
import { IngestInputError, ingestNotification, type IngestResult } from "@/lib/ingest";

export type ManualIngestState =
  | { kind: "idle" }
  | { kind: "error"; message: string }
  | { kind: "result"; result: IngestResult; text: string };

/** 대시보드의 '수동 테스트 입력창' — 웹훅과 같은 처리 로직을 그대로 사용 */
export async function submitManualNotification(
  _prev: ManualIngestState,
  formData: FormData,
): Promise<ManualIngestState> {
  await requireSession();
  const text = String(formData.get("text") ?? "");
  const dryRun = formData.get("dryRun") === "on";

  try {
    const result = await ingestNotification({ text, app: "manual", dryRun });
    if (result.status === "saved") refresh(); // 대시보드 숫자/목록 즉시 갱신
    return { kind: "result", result, text };
  } catch (error) {
    if (error instanceof IngestInputError) return { kind: "error", message: error.message };
    console.error("[manual] 처리 실패:", error);
    return { kind: "error", message: "처리 중 오류가 발생했어요. 서버 로그를 확인해 주세요." };
  }
}

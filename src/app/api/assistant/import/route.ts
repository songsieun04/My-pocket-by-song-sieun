import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { describeAiError, isAssistantConfigured } from "@/lib/assistant/chat";
import { loadExistingForImport } from "@/lib/assistant/data";
import { ExtractError, MAX_FILE_BYTES, classifyFile, extractFromFile } from "@/lib/assistant/extract";
import { planImport } from "@/lib/assistant/import-plan";
import { rejectIfNoSession } from "@/lib/assistant/session";
import type { ImportPreview } from "@/lib/assistant/types";
import { isSupabaseConfigured } from "@/lib/dashboard";
import { parseOwnerNames } from "@/lib/parse/rule-parser";

// 파일 읽기(AI)가 끝날 때까지 기다림
export const maxDuration = 60;

/**
 * 파일 → 거래 미리보기 (아직 저장 안 함)
 * POST /api/assistant/import  (multipart: file, hint?)
 * 사용자가 화면에서 확인하고 [반영하기] 를 누르면 서버 액션 commitImport 가 저장합니다.
 */
export async function POST(req: NextRequest) {
  const denied = rejectIfNoSession(req);
  if (denied) return denied;
  if (!isAssistantConfigured()) {
    return NextResponse.json({ error: "AI 키(ANTHROPIC_API_KEY)를 넣으면 파일을 읽을 수 있어요" }, { status: 503 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "파일이 없어요" }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "파일이 너무 커요 (최대 4MB)" }, { status: 413 });

  const fileName = file.name.slice(0, 120) || "파일";
  const fileKind = classifyFile(file.type, fileName);
  if (!fileKind) {
    return NextResponse.json(
      { error: "사진(JPG·PNG), PDF, CSV 파일만 올릴 수 있어요. 엑셀은 PDF나 CSV로 저장해서 올려 주세요" },
      { status: 415 },
    );
  }
  const hint = String(form?.get("hint") ?? "").slice(0, 300);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const now = new Date();

  try {
    const extracted = await extractFromFile({ bytes, mediaType: file.type, fileKind, fileName, hint, now });

    // 중복·취소 확인용으로 파일 속 날짜 범위(앞뒤 여유 포함)의 기존 거래를 불러옴
    const dates = extracted.transactions.map((t) => t.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const existing = dates.length
      ? await loadExistingForImport(
          new Date(Date.parse(`${dates[0]}T00:00:00+09:00`) - 32 * 86_400_000).toISOString(),
          new Date(Date.parse(`${dates[dates.length - 1]}T00:00:00+09:00`) + 2 * 86_400_000).toISOString(),
        )
      : [];

    const preview: ImportPreview = {
      fileSha: createHash("sha256").update(bytes).digest("hex"),
      fileName,
      kind: extracted.kind,
      note: extracted.note,
      items: planImport(extracted.transactions, existing, { now, ownerNames: parseOwnerNames(process.env.OWNER_NAMES) }),
      isDemo: !isSupabaseConfigured(),
    };
    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof ExtractError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("[assistant] 파일 읽기 실패:", error);
    return NextResponse.json({ error: describeAiError(error) }, { status: 502 });
  }
}

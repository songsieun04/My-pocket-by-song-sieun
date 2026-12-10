import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { IngestInputError, ingestNotification } from "@/lib/ingest";

// AI 알림 해석(최대 20초 + 재시도 1회)을 기다릴 수 있도록
export const maxDuration = 60;

/**
 * 스마트폰 자동화(iOS 단축어 / MacroDroid)가 결제 알림을 보내는 웹훅.
 *
 * POST /api/webhook/transaction
 * 헤더: x-api-key: <WEBHOOK_SECRET>
 * 본문 (둘 중 하나):
 *   - JSON: { "text": "알림 내용", "app": "토스", "received_at": "2026-12-10T12:30:00+09:00", "dry_run": false }
 *   - 일반 텍스트: 알림 내용 그대로 (Content-Type: text/plain)
 *
 * 응답: { ok, status: "saved" | "preview" | "skipped" | "duplicate", ... }
 */

function isAuthorized(req: NextRequest): boolean | "misconfigured" {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return "misconfigured";
  const given = req.headers.get("x-api-key") ?? "";
  // 길이와 무관하게 비교 시간이 같도록 해시끼리 비교
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

interface WebhookBody {
  text: string;
  app?: string | null;
  receivedAt?: Date;
  dryRun?: boolean;
}

async function readBody(req: NextRequest): Promise<WebhookBody> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return { text: await req.text(), app: req.nextUrl.searchParams.get("app") };
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new IngestInputError("JSON 형식이 올바르지 않아요");
  }
  if (typeof json !== "object" || json === null) throw new IngestInputError("JSON 객체를 보내주세요");
  const body = json as Record<string, unknown>;
  // 단축어/MacroDroid 에서 키 이름을 다르게 넣는 경우도 받아줌
  const text = body.text ?? body.message ?? body.notification ?? body.body;
  if (typeof text !== "string") throw new IngestInputError('"text" 필드에 알림 내용을 넣어주세요');

  let receivedAt: Date | undefined;
  if (typeof body.received_at === "string" && body.received_at) {
    const d = new Date(body.received_at);
    if (Number.isNaN(d.getTime())) throw new IngestInputError('"received_at" 날짜 형식이 올바르지 않아요');
    // 기기 시계 오류 방지: 미래 시각이나 7일보다 오래된 값은 무시하고 서버 시각 사용
    const now = Date.now();
    if (d.getTime() <= now + 5 * 60_000 && d.getTime() >= now - 7 * 86_400_000) receivedAt = d;
  }

  return {
    text,
    app: typeof body.app === "string" ? body.app : null,
    receivedAt,
    dryRun: body.dry_run === true,
  };
}

export async function POST(req: NextRequest) {
  const auth = isAuthorized(req);
  if (auth === "misconfigured") {
    console.error("[webhook] WEBHOOK_SECRET 이 설정되지 않아 모든 요청을 거부합니다");
    return NextResponse.json({ ok: false, error: "server misconfigured" }, { status: 500 });
  }
  if (!auth) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  try {
    const body = await readBody(req);
    const result = await ingestNotification(body);
    return NextResponse.json({ ok: true, ...result }, { status: result.status === "saved" ? 201 : 200 });
  } catch (error) {
    if (error instanceof IngestInputError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    console.error("[webhook] 처리 실패:", error);
    return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}

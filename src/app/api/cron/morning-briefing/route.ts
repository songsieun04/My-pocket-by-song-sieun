import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runMorningBriefing } from "@/lib/briefing";

// AI 코칭(최대 45초 + 재시도)을 기다릴 수 있도록 최대 실행 시간 60초
export const maxDuration = 60;

/**
 * 매일 08:00 KST 아침 브리핑 (Vercel Cron → vercel.json 참고)
 *
 * GET /api/cron/morning-briefing
 * 헤더: Authorization: Bearer <CRON_SECRET>   (Vercel Cron 이 자동으로 붙여 보냄)
 * 쿼리(수동 실행용):
 *   ?dry_run=1  메시지만 만들어 응답으로 돌려줌 (저장·전송 안 함)
 *   ?force=1    오늘 이미 보냈어도 다시 보냄
 */
function isAuthorized(req: NextRequest): boolean | "misconfigured" {
  const secret = process.env.CRON_SECRET;
  if (!secret) return "misconfigured";
  const given = req.headers.get("authorization") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const auth = isAuthorized(req);
  if (auth === "misconfigured") {
    console.error("[cron] CRON_SECRET 이 설정되지 않아 실행을 거부합니다");
    return NextResponse.json({ ok: false, error: "server misconfigured" }, { status: 500 });
  }
  if (!auth) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const q = req.nextUrl.searchParams;
  try {
    const result = await runMorningBriefing({
      dryRun: q.get("dry_run") === "1",
      force: q.get("force") === "1",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron] 아침 브리핑 실패:", error);
    // 500 을 돌려줘야 Vercel 대시보드에서 실패로 표시됨
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}

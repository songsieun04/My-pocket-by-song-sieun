import { NextResponse, type NextRequest } from "next/server";
import { ChatRequestSchema, describeAiError, isAssistantConfigured, streamAnswer } from "@/lib/assistant/chat";
import { loadAssistantData } from "@/lib/assistant/data";
import { rejectIfNoSession } from "@/lib/assistant/session";
import { buildAssistantContext } from "@/lib/assistant/summary";

// 답변이 끝날 때까지 스트리밍 (최대 60초)
export const maxDuration = 60;

/**
 * AI 비서 질문 → 답변을 글자 단위로 스트리밍 (text/plain)
 * POST /api/assistant/chat  { messages: [{ role: "user" | "assistant", content }] }
 */
export async function POST(req: NextRequest) {
  const denied = rejectIfNoSession(req);
  if (denied) return denied;

  if (!isAssistantConfigured()) {
    return NextResponse.json(
      { error: "AI 키(ANTHROPIC_API_KEY)를 Vercel 환경변수에 넣으면 질문에 답할 수 있어요" },
      { status: 503 },
    );
  }

  const parsed = ChatRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "요청 형식이 올바르지 않아요" }, { status: 400 });
  }

  let context: string;
  try {
    const now = new Date();
    context = buildAssistantContext({ now, ...(await loadAssistantData(now)) });
  } catch (error) {
    console.error("[assistant] 데이터 조회 실패:", error);
    return NextResponse.json({ error: "가계부 데이터를 불러오지 못했어요" }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const answer = streamAnswer(parsed.data, context);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await answer.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(value));
      } catch (error) {
        console.error("[assistant] 답변 생성 실패:", error);
        controller.enqueue(encoder.encode(`\n\n⚠️ ${describeAiError(error)}`));
        controller.close();
      }
    },
    async cancel() {
      await answer.return(undefined); // 사용자가 화면을 닫으면 AI 호출도 중단
    },
  });

  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORIES } from "@/types/db";
import type { ParsedNotification } from "./types";

const ParsedSchema = z.object({
  is_transaction: z
    .boolean()
    .describe("실제 돈이 오간 결제/입금/이체 알림이면 true. 광고, 혜택 안내, 인증번호, 잔액 알림만 있는 경우는 false"),
  direction: z
    .enum(["expense", "income", "transfer"])
    .describe("expense=결제/출금/카드승인, income=입금/결제취소/환불, transfer=다른 사람이나 내 다른 계좌로 송금·이체"),
  is_cancellation: z.boolean().describe("결제 취소나 환불 알림이면 true"),
  amount: z.number().int().describe("거래 금액(원). 잔액·누적·포인트 금액이 아니라 이번 거래 금액. 거래가 아니면 0"),
  merchant: z.string().nullable().describe("가맹점 또는 상대방 이름. 지점명은 유지 (예: '스타벅스 강남점'). 알 수 없으면 null"),
  bank: z.string().nullable().describe("알림에 표시된 은행/카드/페이 이름 (예: '토스뱅크', '카카오뱅크'). 없으면 null"),
  category: z.enum(CATEGORIES).describe("가맹점으로 판단한 소비 카테고리. 입금은 '수입', 송금/이체는 '이체'"),
});

const SYSTEM_PROMPT = `너는 한국 은행·카드 앱(토스, 카카오뱅크 등)의 푸시 알림 문장을 가계부 데이터로 바꾸는 파서야.
알림 원문만 보고 판단하고, 원문에 없는 정보는 지어내지 마.
금액은 반드시 원문에 적힌 이번 거래 금액이어야 해. "잔액", "누적", "포인트" 뒤의 금액은 거래 금액이 아니야.
카테고리 기준: 배달앱(배민, 요기요, 쿠팡이츠)=배달, 커피·디저트·베이커리=카페/간식, 편의점·대형마트·다이소=편의점/마트,
일반 음식점=식비, 택시·대중교통·주유=교통, 온라인쇼핑·의류·화장품=쇼핑, 영화·공연·게임·도서=문화/여가,
병원·약국·운동=의료/건강, 월세·관리비·통신요금=주거/통신, 정기결제(OTT·음악·멤버십)=구독. 애매하면 기타.`;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  // 아이폰 단축어가 응답을 기다리므로 짧게: 20초, 재시도 1회
  client ??= new Anthropic({ timeout: 20_000, maxRetries: 1 });
  return client;
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export class AiParseError extends Error {}

export async function parseWithAi(text: string, appHint?: string | null): Promise<ParsedNotification> {
  const model = process.env.ANTHROPIC_PARSE_MODEL || "claude-haiku-5-5";
  const userContent = appHint ? `알림을 보낸 앱: ${appHint}\n알림 원문:\n${text}` : `알림 원문:\n${text}`;

  let response;
  try {
    response = await getClient().messages.parse({
      model,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
      output_config: {
        effort: "low", // 단순 추출이라 낮은 effort 로 빠르고 저렴하게
        format: zodOutputFormat(ParsedSchema),
      },
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new AiParseError("Anthropic API 키가 올바르지 않음");
    if (error instanceof Anthropic.RateLimitError) throw new AiParseError("Anthropic API 요청 한도 초과");
    if (error instanceof Anthropic.APIError) throw new AiParseError(`Anthropic API 오류 (${error.status}): ${error.message}`);
    throw new AiParseError(`Anthropic API 호출 실패: ${(error as Error).message}`);
  }

  if (response.stop_reason === "refusal") throw new AiParseError("모델이 응답을 거절함");
  if (response.stop_reason === "max_tokens") throw new AiParseError("응답이 잘림 (max_tokens)");
  const out = response.parsed_output;
  if (!out) throw new AiParseError("AI 응답을 해석하지 못함");

  const notes: string[] = [];
  if (out.is_cancellation) notes.push("결제 취소/환불 알림 — 확인 필요");

  return {
    isTransaction: out.is_transaction && out.amount > 0,
    direction: out.direction,
    amount: out.amount,
    merchant: out.merchant,
    bank: out.bank,
    source: "other", // 호출하는 쪽에서 원문/앱 이름으로 판별
    category: out.category,
    parseStatus: notes.length ? "needs_review" : "parsed",
    parser: "ai",
    note: notes.join(", ") || undefined,
  };
}

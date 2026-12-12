import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORIES } from "@/types/db";
import { cleanMerchant } from "./rule-parser";
import type { ParsedNotification } from "./types";

const ParsedSchema = z.object({
  is_transaction: z
    .boolean()
    .describe("실제 돈이 오간 결제/입금/이체 알림이면 true. 광고, 혜택 안내, 인증번호, 잔액 알림만 있는 경우는 false"),
  direction: z
    .enum(["expense", "income", "transfer"])
    .describe("expense=결제/출금/카드승인 (취소 알림이면 취소된 원래 거래의 방향), income=입금, transfer=다른 사람에게 송금 또는 내 계좌끼리 이동"),
  is_cancellation: z.boolean().describe("결제 취소·환불·가승인 취소 알림이면 true"),
  amount: z.number().int().describe("거래 금액(원). 잔액·누적·포인트 금액이 아니라 이번 거래 금액. 거래가 아니면 0"),
  merchant: z.string().nullable().describe("가맹점 또는 상대방 이름. 지점명은 유지 (예: '스타벅스 강남점'). 알 수 없으면 null"),
  bank: z.string().nullable().describe("알림에 표시된 은행/카드/페이 이름 (예: '토스뱅크', '카카오뱅크'). 없으면 null"),
  category: z.enum(CATEGORIES).describe("가맹점으로 판단한 소비 카테고리. 입금은 '수입', 송금/이체는 '이체'"),
});

/** 카테고리 분류 기준 (알림 해석·파일 가져오기에서 같이 사용) */
export const CATEGORY_GUIDE = `카테고리 기준: 배달앱(배민, 요기요, 쿠팡이츠)=배달, 커피·디저트·베이커리=카페/간식, 편의점·대형마트·다이소=편의점/마트,
일반 음식점=식비, 택시·대중교통·주유=교통, 온라인쇼핑·의류·화장품=쇼핑, 영화·공연·게임·도서=문화/여가,
병원·약국·운동=의료/건강, 월세·관리비·통신요금=주거/통신, 정기결제(OTT·음악·멤버십)=구독. 애매하면 기타.
입금은 '수입', 송금·내 계좌끼리 이동은 '이체'.`;

const SYSTEM_PROMPT = `너는 한국 은행·카드 앱(토스, 카카오뱅크 등)의 푸시 알림 문장을 가계부 데이터로 바꾸는 파서야.
알림 원문만 보고 판단하고, 원문에 없는 정보는 지어내지 마.
금액은 반드시 원문에 적힌 이번 거래 금액이어야 해. "잔액", "누적", "포인트" 뒤의 금액은 거래 금액이 아니야.
알림은 보통 "앱 이름 / 제목 / 본문" 순서로 줄바꿈되어 와. 예) 카카오뱅크:
- "카드 결제 4,300원 / 체크카드(1300) | 카카오T일반택시_0" → 지출, 가맹점은 '|' 뒤
- "카드 결제 취소 4,600원 / 체크카드(1300) | 카카오T택시_가승인" → is_cancellation=true (택시 가승인 취소)
- "입금 62,800원 / 쿠팡 → 입출금통장(7393)" → 입금, 상대방은 화살표 왼쪽(보낸 쪽)
- "출금 58,900원 / 입출금통장(7393) → 쿠팡" → 지출, 상대방은 화살표 오른쪽(받는 쪽)
'입출금통장(1234)', '세이프박스', '저금통' 등은 내 계좌야. 내 계좌끼리 이동은 transfer. 사람 이름으로 보내는 출금도 transfer.
토스: "212,800원 입금 / 홍길동 → 내 토스뱅크 통장" → 입금, 상대방은 홍길동. '내 ○○ 통장' 은 내 계좌야.
"내 계좌 이체" 라는 제목, 또는 "카카오뱅크 → 카카오뱅크", "토스뱅크 → 카카오뱅크", "카카오페이 머니 → 카카오뱅크" 처럼 양쪽이 은행·페이 이름뿐이면 내 계좌끼리 이동(transfer). '택시비', '저녁비' 같은 모으기 통장도 내 계좌야.
"자동 이자", "이자 바로 받기" 는 수입(가맹점 '이자'). 금액 앞에 '+' 가 있으면 입금.
"프렌즈 체크카드_MC_후불교통_…" 같은 줄은 카드 상품 이름이라 가맹점·카테고리 판단에 쓰지 마 (후불교통 ≠ 교통).
"정경미(신락원)" 처럼 '이름(가게)' 로 보낸 돈은 가게(신락원)에 낸 지출이야.
"(광고)" 가 붙은 알림, 걸음 수·이자율 안내 같은 알림은 is_transaction=false.
가맹점 이름 끝의 '_0', '_가승인', 카드 끝자리 '(1300)' 은 빼고 적어.
${CATEGORY_GUIDE}`;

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

  return {
    isTransaction: out.is_transaction && out.amount > 0,
    direction: out.direction,
    isCancellation: out.is_cancellation,
    amount: out.amount,
    merchant: cleanMerchant(out.merchant),
    bank: out.bank,
    source: "other", // 호출하는 쪽에서 원문/앱 이름으로 판별
    category: out.category,
    parseStatus: "parsed",
    parser: "ai",
  };
}

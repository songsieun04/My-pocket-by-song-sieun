import "server-only";
import { AiParseError, isAiConfigured, parseWithAi } from "./ai-parser";
import { applySelfTransfer, detectSource, extractAmounts, parseOwnerNames, parseWithRules } from "./rule-parser";
import type { ParsedNotification } from "./types";

export type { ParsedNotification } from "./types";

/**
 * 알림 원문 → 거래 데이터.
 * 1) AI 키가 있으면 Claude 로 해석하고, 금액이 원문에 실제로 있는지 규칙 해석기로 검증
 * 2) AI 키가 없거나 AI 호출이 실패하면 규칙 해석기 결과를 사용 (실패 시에는 '확인 필요' 표시)
 */
export async function parseNotification(text: string, appHint?: string | null): Promise<ParsedNotification> {
  return applySelfTransfer(await parse(text, appHint), parseOwnerNames(process.env.OWNER_NAMES));
}

async function parse(text: string, appHint?: string | null): Promise<ParsedNotification> {
  const source = detectSource(text, appHint);
  // 광고는 AI 를 부르지 않고 바로 거름 (비용 절약)
  const rule = parseWithRules(text, appHint);
  if (!isAiConfigured() || rule.note === "광고 알림") return rule;

  try {
    const ai = await parseWithAi(text, appHint);
    if (!ai.isTransaction) return { ...ai, source };

    // 환각 방지: AI가 말한 금액이 원문 금액 후보 중에 없으면 확인 필요
    if (!extractAmounts(text).includes(ai.amount)) {
      return {
        ...ai,
        source,
        parseStatus: "needs_review",
        note: [ai.note, `AI가 읽은 금액(${ai.amount})이 원문에 없음`].filter(Boolean).join(", "),
      };
    }
    return { ...ai, source };
  } catch (error) {
    if (!(error instanceof AiParseError)) throw error;
    console.error("[parse] AI 해석 실패, 규칙 해석기로 대체:", error.message);
    const fallback = parseWithRules(text, appHint);
    return {
      ...fallback,
      parseStatus: fallback.isTransaction ? "needs_review" : fallback.parseStatus,
      note: [fallback.note, `AI 해석 실패: ${error.message}`].filter(Boolean).join(", "),
    };
  }
}

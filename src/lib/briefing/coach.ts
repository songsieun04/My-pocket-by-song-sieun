import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Coaching } from "./message";
import type { BriefingStats } from "./stats";

const CoachingSchema = z.object({
  comment: z.string().describe("어제 소비와 최근 패턴에 대한 2~3문장 코멘트. 친근하지만 따끔하게, 반말 섞인 친구 말투"),
  missions: z
    .array(
      z.object({
        title: z.string().describe("오늘 바로 실천할 미션 한 줄 (20자 안팎)"),
        detail: z.string().describe("왜 이 미션인지, 데이터 근거 한 문장"),
      }),
    )
    .describe("오늘의 절약 미션 1~2개"),
});

const SYSTEM_PROMPT = `너는 사용자의 개인 절약 코치야. 매일 아침 텔레그램으로 짧은 코칭을 보내.
규칙:
- 아래 JSON 데이터에 있는 숫자만 사용해. 데이터에 없는 금액·횟수·비율은 절대 지어내지 마.
- 금액은 "12,500원"처럼 쉼표와 '원'을 붙여 써.
- 말투: 친근하지만 따끔하게. 잘한 건 짧게 칭찬하고, 과소비 패턴은 분명히 짚어줘. 훈계조 장문은 금지.
- 미션은 1~2개. "오늘" 하루 안에 실천할 수 있고 구체적이어야 해 (예: "점심은 도시락이나 구내식당", "배달앱 대신 집밥 한 끼").
- 지출 데이터가 거의 없으면 기록 습관을 칭찬하거나 무지출 챌린지를 제안해.
- 한도를 이미 초과했으면(overBudget=true) 남은 기간을 버티는 현실적인 방법을 제안해.`;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ timeout: 45_000, maxRetries: 2 });
  return client;
}

export function isCoachConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** AI 에게 넘길 데이터 (필요한 것만, 원 단위 정수) */
function toPromptData(stats: BriefingStats) {
  return {
    date: `${stats.today.year}-${stats.today.month}-${stats.today.day}`,
    todayDailyLimit: stats.budget.dailyLimit,
    monthRemainingBudget: stats.budget.remainingBudget,
    monthVariableBudget: stats.budget.variableBudget,
    remainingDaysInMonth: stats.budget.remainingDays,
    overBudget: stats.budget.overBudget,
    yesterday: {
      total: stats.yesterday.total,
      count: stats.yesterday.count,
      overTodayLimit: stats.yesterday.overDailyLimit,
      items: stats.yesterday.items.slice(0, 10),
    },
    last7Days: {
      total: stats.last7.total,
      dailyAverage: stats.last7.dailyAverage,
      noSpendDays: stats.last7.noSpendDays,
      byCategory: stats.last7.byCategory.map((c) => ({
        category: c.category,
        amount: c.amount,
        count: c.count,
        sharePercent: Math.round(c.share * 100),
      })),
    },
  };
}

export async function generateCoaching(stats: BriefingStats): Promise<{ coaching: Coaching; model: string }> {
  return requestCoaching(`오늘 아침 브리핑용 데이터야:\n${JSON.stringify(toPromptData(stats), null, 2)}`);
}

const PLAN_RULES = `이 사용자는 월 예산 대신 "나눠모으기" 계획을 써: 생활비를 택시비·저녁비·커피비 같은 칸으로 나누고, 정해진 날(spendDates)에만 칸별 하루 한도만큼 써. 나머지 날은 무지출 날이야.
- 덜 쓰거나 더 쓴 돈은 그 칸의 다음 사용일 한도로 이월돼. todayLimit 은 이월이 반영된 오늘 한도야.
- 오늘이 무지출 날(isSpendDay=false)이면 무지출을 응원하고, 다음 사용일을 짚어줘. 무지출 날에 쓴 돈(noSpendDaySpending)이 있으면 분명히 짚어줘.
- 칸 밖 지출(unassigned)은 계획에 없던 돈이니 주의를 줘.
- 할 일(todos)이 오늘이거나 지났으면 미션으로 챙겨줘.`;

/** 나눠모으기 계획 기준 코칭 */
export async function generatePlanCoaching(data: unknown): Promise<{ coaching: Coaching; model: string }> {
  return requestCoaching(`오늘 아침 브리핑용 데이터야 (나눠모으기 계획):\n${JSON.stringify(data, null, 2)}`, PLAN_RULES);
}

async function requestCoaching(userContent: string, extraRules?: string): Promise<{ coaching: Coaching; model: string }> {
  const model = process.env.ANTHROPIC_COACH_MODEL || "claude-sonnet-5-5";

  const response = await getClient().beta.messages.parse({
    model,
    max_tokens: 8000,
    system: extraRules ? `${SYSTEM_PROMPT}\n\n${extraRules}` : SYSTEM_PROMPT,
    messages: [{ role: "user", content: userContent }],
    output_config: {
      effort: "medium",
      format: betaZodOutputFormat(CoachingSchema),
    },
    // 안전 필터가 요청을 거절하면 서버가 자동으로 다른 모델로 다시 시도
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });

  if (response.stop_reason === "refusal") throw new Error("모델이 응답을 거절함");
  if (response.stop_reason === "max_tokens") throw new Error("응답이 잘림 (max_tokens)");
  const out = response.parsed_output;
  if (!out || !out.comment.trim()) throw new Error("AI 응답을 해석하지 못함");

  return {
    coaching: { comment: out.comment.trim(), missions: out.missions.slice(0, 2) },
    model: response.model,
  };
}

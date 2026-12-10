/**
 * 텔레그램으로 보낼 브리핑 문구 만들기 — 순수 함수.
 * 텔레그램 HTML 모드: <b>, <i> 만 사용하고 나머지 텍스트는 전부 이스케이프.
 */
import type { BriefingStats } from "./stats.ts";

export interface Coaching {
  comment: string;
  missions: { title: string; detail: string }[];
}

const won = (n: number) => `${new Intl.NumberFormat("ko-KR").format(n)}원`;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** AI 를 못 쓸 때의 기본 코칭 (가장 많이 쓴 카테고리 기준) */
export function fallbackCoaching(stats: BriefingStats): Coaching {
  const top = stats.last7.byCategory[0];
  const { budget } = stats;
  const comment = budget.overBudget
    ? "이번 달 변동 예산을 이미 넘었어요. 오늘은 꼭 필요한 지출만 해봐요."
    : stats.yesterday.overDailyLimit
      ? `어제는 ${won(stats.yesterday.total)}을 써서 오늘 한도를 넘었어요. 오늘은 조금 아껴봐요.`
      : "어제도 잘 버텼어요. 오늘도 한도 안에서 써봐요!";
  const missions: Coaching["missions"] = [
    { title: `오늘은 ${won(budget.dailyLimit)} 안에서 쓰기`, detail: "결제 전에 한 번만 더 생각해봐요." },
  ];
  if (top && top.share >= 0.3) {
    missions.push({
      title: `${top.category} 하루 쉬기`,
      detail: `최근 7일 지출의 ${Math.round(top.share * 100)}%가 '${top.category}' 카테고리였어요.`,
    });
  }
  return { comment, missions };
}

export function buildBriefingMessage(stats: BriefingStats, coaching: Coaching): string {
  const { today, budget, yesterday } = stats;
  const weekday = WEEKDAYS[new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()];
  const lines: string[] = [];

  lines.push(`☀️ <b>${today.month}월 ${today.day}일 (${weekday}) 아침 브리핑</b>`, "");
  lines.push(`💰 오늘 쓸 수 있는 돈: <b>${won(budget.dailyLimit)}</b>`);
  lines.push(
    `📅 ${today.month}월 남은 예산: ${budget.remainingBudget < 0 ? `<b>−${won(-budget.remainingBudget)}</b> (초과)` : won(budget.remainingBudget)} · ${budget.remainingDays}일 남음`,
  );
  lines.push(`🧾 어제 지출: ${won(yesterday.total)}${yesterday.count ? ` (${yesterday.count}건)` : ""}`);
  for (const item of yesterday.items.slice(0, 5)) {
    lines.push(`   · ${escapeHtml(item.merchant)} ${won(item.amount)}`);
  }
  if (yesterday.items.length > 5) lines.push(`   · 외 ${yesterday.items.length - 5}건`);

  lines.push("", `🧑‍🏫 ${escapeHtml(coaching.comment)}`);

  if (coaching.missions.length) {
    lines.push("", "🎯 <b>오늘의 절약 미션</b>");
    coaching.missions.slice(0, 2).forEach((m, i) => {
      lines.push(`${i + 1}. <b>${escapeHtml(m.title)}</b>`, `   ${escapeHtml(m.detail)}`);
    });
  }
  return lines.join("\n");
}

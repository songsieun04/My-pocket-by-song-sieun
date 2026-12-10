import { KST_TIMEZONE, formatKstDate, toKstDate, type KstDate } from "@/lib/budget";

const wonFormatter = new Intl.NumberFormat("ko-KR");

/** 12500 → "12,500원" */
export function won(amount: number): string {
  return `${wonFormatter.format(amount)}원`;
}

const timeFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: KST_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 결제 시각을 "오늘 12:20" / "어제 20:45" / "12월 7일 19:30" 형태로 */
export function relativeKstTime(iso: string, today: KstDate): string {
  const at = new Date(iso);
  const d = toKstDate(at);
  const time = timeFormatter.format(at);
  const key = formatKstDate(d);
  if (key === formatKstDate(today)) return `오늘 ${time}`;
  const yesterday = toKstDate(new Date(Date.UTC(today.year, today.month - 1, today.day) - 86_400_000 + 12 * 3_600_000));
  if (key === formatKstDate(yesterday)) return `어제 ${time}`;
  return `${d.month}월 ${d.day}일 ${time}`;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "12월 10일 (목)" */
export function kstDateLabel(d: KstDate): string {
  const weekday = WEEKDAYS[new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()];
  return `${d.month}월 ${d.day}일 (${weekday})`;
}

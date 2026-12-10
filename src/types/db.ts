// supabase/migrations/0001_init.sql 과 1:1로 맞춘 타입
// (나중에 `npx supabase gen types typescript` 로 자동 생성본으로 교체 가능)

export const CATEGORIES = [
  "식비", "카페/간식", "배달", "편의점/마트", "교통", "쇼핑",
  "문화/여가", "의료/건강", "주거/통신", "구독", "이체", "수입", "기타",
] as const;
export type Category = (typeof CATEGORIES)[number];

export type TransactionSource = "toss" | "kakaobank" | "manual" | "other";
export type TransactionDirection = "expense" | "income" | "transfer";
export type ParseStatus = "parsed" | "needs_review" | "failed";

export interface Budget {
  id: string;
  month: string; // 'YYYY-MM-01'
  total_budget: number;
  savings_goal: number;
  memo: string | null;
  created_at: string;
  updated_at: string;
}

export interface FixedExpense {
  id: string;
  budget_id: string;
  name: string;
  amount: number;
  due_day: number | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  occurred_at: string;
  source: TransactionSource;
  bank: string | null;
  merchant: string | null;
  amount: number;
  direction: TransactionDirection;
  category: Category;
  is_fixed: boolean;
  raw_text: string | null;
  raw_hash: string | null;
  parse_status: ParseStatus;
  /** 더치페이 인원수 (안 했으면 null) */
  split_people: number | null;
  /** 더치페이 후 내 몫 — 있으면 지출 계산에 amount 대신 사용 */
  my_share: number | null;
  /** 결제 취소·환불 처리된 시각 (null = 정상) — 취소된 결제는 지출에서 제외 */
  cancelled_at: string | null;
  cancel_raw_text: string | null;
  created_at: string;
}

export interface DailyReport {
  id: string;
  report_date: string;
  available_today: number;
  remaining_budget: number;
  spent_yesterday: number;
  coach_message: string;
  model: string | null;
  sent_at: string | null;
  created_at: string;
}

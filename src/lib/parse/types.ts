import type { Category, ParseStatus, TransactionDirection, TransactionSource } from "@/types/db";

/** 알림 한 건을 해석한 결과 (DB 저장 전 단계) */
export interface ParsedNotification {
  /** 결제/입금/이체 알림이 맞는지 (광고·공지·인증번호 등은 false) */
  isTransaction: boolean;
  direction: TransactionDirection;
  /** 결제 취소·환불 알림이면 true → 새로 저장하지 않고 원래 결제를 찾아 취소 처리 */
  isCancellation: boolean;
  amount: number;
  merchant: string | null;
  bank: string | null;
  source: TransactionSource;
  category: Category;
  parseStatus: ParseStatus;
  /** 어떤 해석기가 처리했는지 */
  parser: "ai" | "rule";
  /** 확인이 필요한 이유 등 (needs_review 일 때) */
  note?: string;
}

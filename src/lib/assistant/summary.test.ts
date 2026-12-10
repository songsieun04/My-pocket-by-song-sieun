import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAssistantContext, spendingOf, type AssistantTx } from "./summary.ts";

const NOW = new Date("2026-12-10T09:00:00Z"); // 12/10 (목) 18:00 KST

const tx = (o: Partial<AssistantTx>): AssistantTx => ({
  occurred_at: "2026-12-10T03:00:00Z",
  merchant: "스타벅스",
  amount: 6_000,
  my_share: null,
  split_people: null,
  direction: "expense",
  category: "카페/간식",
  cancelled_at: null,
  bank: "토스뱅크",
  is_fixed: false,
  ...o,
});

test("지출 금액: 취소·수입·이체는 0, 더치페이는 내 몫", () => {
  assert.equal(spendingOf(tx({})), 6_000);
  assert.equal(spendingOf(tx({ cancelled_at: "2026-12-10T04:00:00Z" })), 0);
  assert.equal(spendingOf(tx({ direction: "income" })), 0);
  assert.equal(spendingOf(tx({ amount: 30_000, my_share: 10_000, split_people: 3 })), 10_000);
});

test("요약: 월별·카테고리·가맹점 합계를 미리 계산하고 취소 건은 빼서 보여줌", () => {
  const text = buildAssistantContext({
    now: NOW,
    budget: null,
    transactions: [
      tx({}),
      tx({ occurred_at: "2026-12-09T11:00:00Z", merchant: "배달의민족", category: "배달", amount: 30_000, my_share: 10_000, split_people: 3 }),
      tx({ occurred_at: "2026-12-09T01:00:00Z", merchant: "카카오T택시", category: "교통", amount: 4_600, cancelled_at: "2026-12-09T01:10:00Z" }),
      tx({ occurred_at: "2026-11-20T03:00:00Z", amount: 5_000 }),
      tx({ occurred_at: "2026-12-01T00:00:00Z", merchant: "회사", direction: "income", category: "수입", amount: 2_500_000 }),
    ],
  });
  assert.match(text, /2026-12-10 \(목\) \(한국 시간\)/);
  assert.doesNotMatch(text, /18:00 \(한국/); // 분 단위 시각은 캐시를 깨므로 넣지 않음
  assert.match(text, /이번 달 예산이 아직 설정되지 않았어요/);
  assert.match(text, /2026-12 \(이번 달, 진행 중\): 지출 16,000원 \(2건\), 수입 2,500,000원/);
  assert.match(text, /카테고리별: 배달 10,000원\(1건\), 카페\/간식 6,000원\(1건\)/);
  assert.match(text, /2026-11: 지출 5,000원 \(1건\)/);
  assert.match(text, /- 스타벅스: 11,000원 \(2건\)/);
  assert.match(text, /2026-12-09 \(수\) 10,000원/);
  assert.match(text, /카카오T택시 \| 교통 \| 지출 \| 4,600원 \| 취소됨\(지출 아님\)/);
  assert.match(text, /3명 더치페이, 내 몫 10,000원/);
});

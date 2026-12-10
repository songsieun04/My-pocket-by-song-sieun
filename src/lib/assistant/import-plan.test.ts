import { test } from "node:test";
import assert from "node:assert/strict";
import { kstToIso, planImport, summarizePlan, type ExistingTx, type ExtractedTx } from "./import-plan.ts";

const NOW = new Date("2026-12-10T09:00:00Z"); // 18:00 KST

const tx = (o: Partial<ExtractedTx>): ExtractedTx => ({
  date: "2026-12-10",
  time: null,
  amount: 10_000,
  direction: "expense",
  isCancellation: false,
  merchant: "스타벅스",
  category: "카페/간식",
  bank: "토스뱅크",
  ...o,
});

const ex = (o: Partial<ExistingTx>): ExistingTx => ({
  id: "e1",
  occurred_at: "2026-12-10T00:30:00Z", // 09:30 KST
  amount: 10_000,
  direction: "expense",
  merchant: "스타벅스",
  cancelled_at: null,
  ...o,
});

test("한국 시각 → ISO, 시각 없으면 정오, 잘못된 날짜는 null", () => {
  assert.equal(kstToIso("2026-12-10", "09:30"), "2026-12-10T00:30:00.000Z");
  assert.equal(kstToIso("2026-12-10", null), "2026-12-10T03:00:00.000Z");
  assert.equal(kstToIso("2026-02-30", null), null);
  assert.equal(kstToIso("12/10", null), null);
});

test("새 거래는 추가, 이미 있는 거래(같은 금액·10분 안)는 중복", () => {
  const plan = planImport(
    [tx({ time: "09:32" }), tx({ time: "13:00", amount: 4_500, merchant: "GS25", category: "편의점/마트" })],
    [ex({})],
    { now: NOW },
  );
  assert.deepEqual(plan.map((p) => p.action), ["duplicate", "add"]);
  assert.deepEqual(summarizePlan(plan), { add: 1, cancel: 0, duplicate: 1, skip: 0 });
});

test("같은 날 같은 금액을 두 번 샀으면, 가계부에 1건만 있을 때 1건은 새로 추가", () => {
  const plan = planImport([tx({}), tx({})], [ex({})], { now: NOW });
  assert.deepEqual(plan.map((p) => p.action), ["duplicate", "add"]);
});

test("결제 취소는 원래 결제를 찾아 취소, 못 찾으면 건너뜀", () => {
  const plan = planImport(
    [tx({ time: "10:00", isCancellation: true, merchant: "스타벅스_가승인" }), tx({ isCancellation: true, amount: 777, merchant: "CU" })],
    [ex({})],
    { now: NOW },
  );
  assert.equal(plan[0].action, "cancel");
  assert.equal(plan[0].target?.id, "e1");
  assert.equal(plan[1].action, "skip");
});

test("같은 파일 안의 결제 → 취소 짝은 둘 다 반영 안 함", () => {
  const plan = planImport(
    [tx({ time: "09:00", merchant: "카카오T택시" }), tx({ time: "09:10", merchant: "카카오T택시_가승인", isCancellation: true })],
    [],
    { now: NOW },
  );
  assert.deepEqual(plan.map((p) => p.action), ["skip", "skip"]);
});

test("가맹점에서 들어온 입금은 같은 가맹점 결제가 있으면 환불(취소)", () => {
  const plan = planImport(
    [tx({ direction: "income", merchant: "쿠팡", category: "수입", amount: 30_000 }), tx({ direction: "income", merchant: "회사", category: "수입", amount: 30_000 })],
    [ex({ id: "c1", merchant: "쿠팡", amount: 30_000 })],
    { now: NOW },
  );
  assert.equal(plan[0].action, "cancel");
  assert.equal(plan[1].action, "add"); // 다른 곳에서 온 입금은 그냥 수입
});

test("내 이름으로 들어온 돈은 이체, 미래 날짜·잘못된 금액은 건너뜀", () => {
  const plan = planImport(
    [
      tx({ direction: "income", merchant: "김토스", category: "수입" }),
      tx({ date: "2027-01-05" }),
      tx({ amount: 0 }),
    ],
    [],
    { now: NOW, ownerNames: ["김토스"] },
  );
  assert.equal(plan[0].action, "add");
  assert.equal(plan[0].direction, "transfer");
  assert.equal(plan[0].category, "이체");
  assert.deepEqual(plan.slice(1).map((p) => p.action), ["skip", "skip"]);
});

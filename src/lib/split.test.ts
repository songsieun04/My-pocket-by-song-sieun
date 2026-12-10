import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSettlementMessage, effectiveAmount, splitBill, SplitInputError } from "./split.ts";

test("나누어 떨어지면 모두 같은 금액", () => {
  assert.deepEqual(splitBill({ total: 30000, people: 3, unit: 1 }), { perPerson: 10000, myShare: 10000, toCollect: 20000, people: 3 });
});

test("100원 단위 올림: 친구는 올림 금액, 차액만큼 내 몫이 줄어듦", () => {
  const r = splitBill({ total: 10000, people: 3, unit: 100 });
  assert.equal(r.perPerson, 3400);
  assert.equal(r.toCollect, 6800);
  assert.equal(r.myShare, 3200);
  assert.equal(r.myShare + r.toCollect, 10000);
});

test("10원 단위 올림", () => {
  const r = splitBill({ total: 25555, people: 4, unit: 10 });
  assert.equal(r.perPerson, 6390);
  assert.equal(r.myShare, 25555 - 6390 * 3);
});

test("올림 없음(1원 단위)", () => {
  const r = splitBill({ total: 10000, people: 3, unit: 1 });
  assert.equal(r.perPerson, 3334);
  assert.equal(r.myShare, 3332);
});

test("내 부담 금액 직접 입력 → 나머지를 친구들이 나눔", () => {
  const r = splitBill({ total: 50000, people: 3, unit: 100, myShare: 20000 });
  assert.equal(r.perPerson, 15000);
  assert.equal(r.myShare, 20000);
  assert.equal(r.toCollect, 30000);
});

test("잘못된 입력은 오류", () => {
  assert.throws(() => splitBill({ total: 10000, people: 1, unit: 1 }), SplitInputError);
  assert.throws(() => splitBill({ total: 0, people: 2, unit: 1 }), SplitInputError);
  assert.throws(() => splitBill({ total: 10000, people: 2, unit: 1, myShare: 20000 }), SplitInputError);
  assert.throws(() => splitBill({ total: 10000, people: 2.5, unit: 1 }), SplitInputError);
});

test("지출 계산 금액: 더치페이 했으면 내 몫", () => {
  assert.equal(effectiveAmount({ amount: 30000, my_share: 10000 }), 10000);
  assert.equal(effectiveAmount({ amount: 30000, my_share: null }), 30000);
  assert.equal(effectiveAmount({ amount: 30000 }), 30000);
});

test("정산 문구", () => {
  const msg = buildSettlementMessage({
    dayLabel: "오늘",
    merchant: "스타벅스",
    total: 30000,
    result: splitBill({ total: 30000, people: 3, unit: 100 }),
    account: "카카오뱅크 3333-01-1234567",
  });
  assert.equal(msg, "오늘 [스타벅스] 총 30,000원 / 3명 정산 → 1인당 10,000원입니다! (카카오뱅크 3333-01-1234567)");
  const noAcct = buildSettlementMessage({ dayLabel: "12월 8일", merchant: null, total: 9000, result: splitBill({ total: 9000, people: 2, unit: 1 }) });
  assert.equal(noAcct, "12월 8일 총 9,000원 / 2명 정산 → 1인당 4,500원입니다!");
});

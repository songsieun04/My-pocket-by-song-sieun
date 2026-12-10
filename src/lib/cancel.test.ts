import { test } from "node:test";
import assert from "node:assert/strict";
import { merchantsMatch, pickCancellationTarget } from "./cancel.ts";

const c = (id: string, merchant: string | null, occurred_at: string) => ({ id, merchant, occurred_at });

test("가승인 취소: '카카오T택시_가승인' 결제를 찾아 취소", () => {
  const target = pickCancellationTarget(
    [c("pre", "카카오T택시", "2026-12-10T00:30:00Z"), c("other", "스타벅스", "2026-12-09T00:00:00Z")],
    "카카오T택시",
  );
  assert.equal(target?.id, "pre");
});

test("가맹점 이름이 조금 달라도 (일반택시 vs 택시) 같은 가맹점으로 봄", () => {
  assert.equal(merchantsMatch("카카오T일반택시_0", "카카오T택시_가승인"), true);
  assert.equal(merchantsMatch("스타벅스 강남역점", "스타벅스"), true);
  assert.equal(merchantsMatch("쿠팡", "쿠팡"), true);
  assert.equal(merchantsMatch("쿠팡", "스타벅스"), false);
});

test("같은 금액이 여러 건이면 가장 최근 것", () => {
  const target = pickCancellationTarget(
    [c("old", "쿠팡", "2026-12-01T00:00:00Z"), c("new", "쿠팡", "2026-12-08T00:00:00Z")],
    "쿠팡",
  );
  assert.equal(target?.id, "new");
});

test("가맹점이 다르면 금액이 같아도 취소하지 않음", () => {
  assert.equal(pickCancellationTarget([c("a", "스타벅스", "2026-12-08T00:00:00Z")], "CU편의점"), null);
});

test("취소 알림에 가맹점이 없으면: 후보가 하나일 때만", () => {
  assert.equal(pickCancellationTarget([c("a", "스타벅스", "2026-12-08T00:00:00Z")], null)?.id, "a");
  assert.equal(
    pickCancellationTarget([c("a", "스타벅스", "2026-12-08T00:00:00Z"), c("b", "CU", "2026-12-09T00:00:00Z")], null),
    null,
  );
});

test("환불 입금은 가맹점이 맞을 때만", () => {
  assert.equal(pickCancellationTarget([c("a", "쿠팡", "2026-12-08T00:00:00Z")], null, { requireMerchantMatch: true }), null);
  assert.equal(pickCancellationTarget([c("a", "쿠팡", "2026-12-08T00:00:00Z")], "쿠팡", { requireMerchantMatch: true })?.id, "a");
});

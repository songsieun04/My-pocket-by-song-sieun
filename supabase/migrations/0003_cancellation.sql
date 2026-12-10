-- =====================================================================
-- 0003: 결제 취소·환불
-- 취소 알림이 오면 새 행을 만들지 않고, 원래 결제에 취소 표시를 합니다.
-- 취소된 결제는 지출 계산에서 빠집니다.
-- =====================================================================

alter table public.transactions
  add column if not exists cancelled_at     timestamptz,  -- 취소 처리된 시각 (null = 정상 결제)
  add column if not exists cancel_raw_text  text;         -- 취소를 일으킨 알림 원문 (중복 취소 방지·확인용)

create index if not exists transactions_cancel_lookup_idx
  on public.transactions (amount, occurred_at desc)
  where direction = 'expense' and cancelled_at is null;

create or replace view public.monthly_variable_spending as
select
  date_trunc('month', occurred_at at time zone 'Asia/Seoul')::date as month,
  sum(coalesce(my_share, amount))::integer                         as variable_spent
from public.transactions
where direction = 'expense' and is_fixed = false and cancelled_at is null
group by 1;

alter view public.monthly_variable_spending set (security_invoker = true);

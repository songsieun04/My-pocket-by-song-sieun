-- =====================================================================
-- 0002: 더치페이 (내 몫만 지출로 계산)
-- my_share 가 있으면 변동 지출 계산에 amount 대신 my_share 를 사용합니다.
-- =====================================================================

alter table public.transactions
  add column if not exists split_people smallint,
  add column if not exists my_share     integer;

alter table public.transactions drop constraint if exists transactions_split_check;
alter table public.transactions add constraint transactions_split_check check (
  (split_people is null and my_share is null)
  or (split_people is not null and my_share is not null
      and split_people between 2 and 50 and my_share between 0 and amount)
);

create or replace view public.monthly_variable_spending as
select
  date_trunc('month', occurred_at at time zone 'Asia/Seoul')::date as month,
  sum(coalesce(my_share, amount))::integer                         as variable_spent
from public.transactions
where direction = 'expense' and is_fixed = false
group by 1;

alter view public.monthly_variable_spending set (security_invoker = true);

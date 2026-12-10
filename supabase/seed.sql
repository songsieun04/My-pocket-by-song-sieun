-- 개발용 예시 데이터 (원하는 금액으로 바꿔서 사용하세요)
insert into public.budgets (month, total_budget, savings_goal, memo)
values ('2026-12-01', 2000000, 500000, '12월 예산')
on conflict (month) do nothing;

insert into public.fixed_expenses (budget_id, name, amount, due_day)
select id, x.name, x.amount, x.due_day
from public.budgets b,
     (values ('월세', 500000, 25), ('통신비', 55000, 15), ('구독(OTT/음악)', 25000, 1))
       as x(name, amount, due_day)
where b.month = '2026-12-01'
  and not exists (select 1 from public.fixed_expenses f where f.budget_id = b.id);

insert into public.transactions (occurred_at, source, bank, merchant, amount, category, raw_text)
values
  ('2026-12-09 12:30+09', 'toss',      '토스뱅크', '김밥천국',  8500, '식비',      '[토스뱅크] 8,500원 결제 김밥천국'),
  ('2026-12-09 15:10+09', 'kakaobank', '카카오뱅크', '스타벅스', 6500, '카페/간식', '카카오뱅크 [출금] 6,500원 스타벅스'),
  ('2026-12-09 20:45+09', 'toss',      '토스뱅크', '배달의민족', 23000, '배달',     '[토스뱅크] 23,000원 결제 배달의민족');

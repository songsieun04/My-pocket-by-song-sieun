-- =====================================================================
-- 일회성 정리: 지출로 잘못 저장된 "내 계좌 이체"·이자 기록 바로잡기 (2026-12)
--
-- 왜: 12월 12일 이전 버전은 토스·카카오뱅크의 내 계좌끼리 이동
--     ("내 계좌 이체", "카카오뱅크 → 카카오뱅크", "카카오페이 머니 → 카카오뱅크")과
--     "자동 이자"·"이자 바로 받기"를 지출로 저장했어요. 그래서 남은 예산이 실제보다 적게 보여요.
--
-- 쓰는 법 (Supabase → SQL Editor):
--   1단계만 먼저 실행해서 바뀔 기록을 눈으로 확인하세요.
--   괜찮으면 2단계를 실행하세요. 바뀌기 전 모습은 transactions_backup_20261212 표에 남아요.
--   되돌리려면 맨 아래 3단계를 실행하세요.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1단계: 미리 보기 (아무것도 바꾸지 않음)
-- ---------------------------------------------------------------------
with rules as (
  select
    '(카카오뱅크|토스뱅크|토스|카카오페이|네이버페이|케이뱅크|국민은행|신한은행|우리은행|하나은행|농협|IBK기업은행)(\s*(머니|통장|계좌|입출금통장))?\s*(\(\d+\))?' as bank
)
select t.id,
       to_char(t.occurred_at at time zone 'Asia/Seoul', 'MM-DD HH24:MI') as 시각,
       t.merchant as 가맹점,
       t.amount as 금액,
       case
         when t.raw_text ~ '자동\s*이자|이자\s*(바로\s*)?받기|이자\s*(지급|입금)' then '이자 → 수입'
         else '내 계좌 이동 → 이체'
       end as 바뀔_내용,
       left(replace(t.raw_text, E'\n', ' / '), 80) as 알림_원문
from public.transactions t, rules r
where t.direction = 'expense'
  and t.cancelled_at is null
  and (
        t.raw_text ~ '내\s*계좌\s*(간\s*)?이체'
     or t.raw_text ~ ('(^|\n)\s*' || r.bank || '\s*(→|->|⇒)\s*' || r.bank || '\s*([+\-−]?\s*[0-9,]+\s*원)?\s*($|\n)')
     or t.raw_text ~ '자동\s*이자|이자\s*(바로\s*)?받기|이자\s*(지급|입금)'
     or t.merchant in ('내 계좌 이체', '카카오뱅크', '토스뱅크', '토스뱅크 통장', '카카오페이 머니')
  )
order by t.occurred_at desc;

-- ---------------------------------------------------------------------
-- 2단계: 백업한 뒤 고치기
-- ---------------------------------------------------------------------
begin;

create table if not exists public.transactions_backup_20261212 as
  select * from public.transactions where false;

with rules as (
  select
    '(카카오뱅크|토스뱅크|토스|카카오페이|네이버페이|케이뱅크|국민은행|신한은행|우리은행|하나은행|농협|IBK기업은행)(\s*(머니|통장|계좌|입출금통장))?\s*(\(\d+\))?' as bank
), targets as (
  select t.id,
         (t.raw_text ~ '자동\s*이자|이자\s*(바로\s*)?받기|이자\s*(지급|입금)') as is_interest
  from public.transactions t, rules r
  where t.direction = 'expense'
    and t.cancelled_at is null
    and (
          t.raw_text ~ '내\s*계좌\s*(간\s*)?이체'
       or t.raw_text ~ ('(^|\n)\s*' || r.bank || '\s*(→|->|⇒)\s*' || r.bank || '\s*([+\-−]?\s*[0-9,]+\s*원)?\s*($|\n)')
       or t.raw_text ~ '자동\s*이자|이자\s*(바로\s*)?받기|이자\s*(지급|입금)'
       or t.merchant in ('내 계좌 이체', '카카오뱅크', '토스뱅크', '토스뱅크 통장', '카카오페이 머니')
    )
), saved as (
  insert into public.transactions_backup_20261212
  select t.* from public.transactions t
  join targets g on g.id = t.id
  where not exists (select 1 from public.transactions_backup_20261212 b where b.id = t.id)
  returning id
)
update public.transactions t
set direction    = case when g.is_interest then 'income' else 'transfer' end,
    category     = case when g.is_interest then '수입' else '이체' end,
    merchant     = case when g.is_interest then '이자' else t.merchant end,
    parse_status = 'parsed'
from targets g
where g.id = t.id
  and (select count(*) from saved) >= 0;  -- 백업(saved)이 먼저 끝나도록 묶어 둠

commit;

-- 결과 확인: 바뀐 건수
-- select count(*) from public.transactions_backup_20261212;

-- ---------------------------------------------------------------------
-- 3단계 (필요할 때만): 되돌리기
-- ---------------------------------------------------------------------
-- begin;
-- update public.transactions t
-- set direction = b.direction, category = b.category, merchant = b.merchant, parse_status = b.parse_status
-- from public.transactions_backup_20261212 b
-- where b.id = t.id;
-- commit;

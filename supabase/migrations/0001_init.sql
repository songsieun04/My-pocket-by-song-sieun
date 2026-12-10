-- =====================================================================
-- AI 가계부 초기 스키마 (Supabase / PostgreSQL)
-- 단일 사용자 앱: 서버(Next.js API)에서 service_role 키로만 접근합니다.
-- 모든 "날짜/월" 판단은 한국 시간(Asia/Seoul) 기준입니다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. budgets: 월별 목표 예산
-- ---------------------------------------------------------------------
create table if not exists public.budgets (
  id            uuid primary key default gen_random_uuid(),
  month         date not null unique,            -- 해당 월 1일 (예: 2026-12-01)
  total_budget  integer not null check (total_budget >= 0),   -- 이번 달 쓸 총액(월급 등에서 배정)
  savings_goal  integer not null default 0 check (savings_goal >= 0), -- 목표 저축액
  memo          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint budgets_month_is_first_day check (extract(day from month) = 1)
);

-- ---------------------------------------------------------------------
-- 2. fixed_expenses: 고정 지출 (월세, 통신비, 구독 등)
--    budgets 에 합계만 두지 않고 항목별로 관리 → AI 코칭/대시보드에서 활용
-- ---------------------------------------------------------------------
create table if not exists public.fixed_expenses (
  id          uuid primary key default gen_random_uuid(),
  budget_id   uuid not null references public.budgets(id) on delete cascade,
  name        text not null,                      -- 예: '월세', '넷플릭스'
  amount      integer not null check (amount >= 0),
  due_day     smallint check (due_day between 1 and 31), -- 결제일(선택)
  created_at  timestamptz not null default now()
);
create index if not exists fixed_expenses_budget_idx on public.fixed_expenses(budget_id);

-- ---------------------------------------------------------------------
-- 3. transactions: 결제/입금 내역 (토스·카카오뱅크 알림 → 웹훅 → AI 파싱)
-- ---------------------------------------------------------------------
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  occurred_at   timestamptz not null default now(),   -- 결제 일시
  source        text not null default 'manual'
                check (source in ('toss', 'kakaobank', 'manual', 'other')),
  bank          text,                                 -- 은행/카드사 표기 (예: '토스뱅크')
  merchant      text,                                 -- 가맹점
  amount        integer not null check (amount >= 0), -- 원 단위, 항상 양수
  direction     text not null default 'expense'
                check (direction in ('expense', 'income', 'transfer')),
  category      text not null default '기타'
                check (category in (
                  '식비', '카페/간식', '배달', '편의점/마트', '교통', '쇼핑',
                  '문화/여가', '의료/건강', '주거/통신', '구독', '이체', '수입', '기타'
                )),
  is_fixed      boolean not null default false,       -- 고정비 결제면 true → 변동 지출 계산에서 제외
  raw_text      text,                                 -- 원본 알림 텍스트
  raw_hash      text unique,                          -- 같은 알림 중복 수신 방지 (sha256)
  parse_status  text not null default 'parsed'
                check (parse_status in ('parsed', 'needs_review', 'failed')),
  created_at    timestamptz not null default now()
);
create index if not exists transactions_occurred_at_idx on public.transactions(occurred_at desc);
create index if not exists transactions_category_idx    on public.transactions(category);

-- ---------------------------------------------------------------------
-- 4. daily_reports: 매일 오전 8시 AI 브리핑 기록
-- ---------------------------------------------------------------------
create table if not exists public.daily_reports (
  id                uuid primary key default gen_random_uuid(),
  report_date       date not null unique,            -- 브리핑 날짜 (KST)
  available_today   integer not null,                -- 오늘 쓸 수 있는 돈
  remaining_budget  integer not null,                -- 이번 달 남은 변동 예산
  spent_yesterday   integer not null default 0,
  coach_message     text not null,                   -- AI 절약 코칭 메시지
  model             text,                            -- 생성에 사용한 모델 ID
  sent_at           timestamptz,                     -- 텔레그램 발송 시각 (null = 미발송)
  created_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. 뷰: 월별 변동 지출 합계 (KST 기준)
-- ---------------------------------------------------------------------
create or replace view public.monthly_variable_spending as
select
  date_trunc('month', occurred_at at time zone 'Asia/Seoul')::date as month,
  sum(amount)::integer                                             as variable_spent
from public.transactions
where direction = 'expense' and is_fixed = false
group by 1;

-- ---------------------------------------------------------------------
-- 6. updated_at 자동 갱신
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists budgets_set_updated_at on public.budgets;
create trigger budgets_set_updated_at
  before update on public.budgets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 7. 보안: RLS 활성화 + 정책 없음
--    → anon 키(브라우저)로는 아무것도 읽거나 쓸 수 없고,
--      서버의 service_role 키만 접근 가능 (service_role 은 RLS 우회)
-- ---------------------------------------------------------------------
alter table public.budgets        enable row level security;
alter table public.fixed_expenses enable row level security;
alter table public.transactions   enable row level security;
alter table public.daily_reports  enable row level security;
alter view  public.monthly_variable_spending set (security_invoker = true);

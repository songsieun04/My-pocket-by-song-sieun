-- =====================================================================
-- 0004: 나눠모으기(봉투) 생활비 계획 + 계좌 현황 + 돈 관련 할 일
--
-- 생활비를 "택시비·저녁비·커피비" 같은 칸으로 나누고, 정해진 날(평일 등)에만
-- 하루 한도만큼 쓰는 방식. 덜 쓰거나 더 쓴 돈은 그 칸의 다음 사용일로 이월됩니다.
-- =====================================================================

-- 1. 생활비 계획 (기간 + 돈 쓰는 날)
create table if not exists public.spending_plans (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  start_date   date not null,                       -- 계획 시작일 (KST)
  end_date     date not null,                       -- 계획 마지막 날 (포함)
  spend_dates  date[] not null default '{}',        -- 돈을 쓰는 날. 나머지 날은 무지출
  memo         text,
  created_at   timestamptz not null default now(),
  constraint spending_plans_range check (end_date >= start_date)
);
create index if not exists spending_plans_range_idx on public.spending_plans(start_date, end_date);

-- 2. 계획의 칸 (봉투)
create table if not exists public.plan_envelopes (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references public.spending_plans(id) on delete cascade,
  name          text not null,                      -- 예: '택시비'
  emoji         text,                               -- 예: '🚕'
  daily_amount  integer not null check (daily_amount >= 0),  -- 돈 쓰는 날 하루 한도
  total_amount  integer not null check (total_amount >= 0),  -- 칸 전체 금액
  categories    text[] not null default '{}',       -- 이 카테고리 결제는 자동으로 이 칸
  keywords      text[] not null default '{}',       -- 가맹점 이름에 이 단어가 있으면 이 칸 (카테고리보다 우선)
  sort          smallint not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists plan_envelopes_plan_idx on public.plan_envelopes(plan_id);

-- 3. 결제를 어느 칸으로 셀지 직접 고른 경우
--    envelope_manual = false → 규칙으로 자동 분류 (envelope_id 무시)
--    envelope_manual = true  → envelope_id 칸으로 (null 이면 "칸에 안 셈")
alter table public.transactions
  add column if not exists envelope_id uuid references public.plan_envelopes(id) on delete set null,
  add column if not exists envelope_manual boolean not null default false;

-- 4. 계좌 현황 (잔액은 직접 입력/수정)
create table if not exists public.accounts (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,                       -- 예: '세이프박스'
  institution  text,                                -- 예: '카카오뱅크'
  balance      integer not null default 0,
  kind         text not null default 'other'
               check (kind in ('spending', 'savings', 'locked', 'piggy', 'other')),
  note         text,                                -- 용도·관리 기준
  sort         smallint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists accounts_set_updated_at on public.accounts;
create trigger accounts_set_updated_at
  before update on public.accounts
  for each row execute function public.set_updated_at();

-- 5. 돈 관련 할 일 (예: 12/20 용돈 들어오면 세이프박스로 이체)
create table if not exists public.money_todos (
  id          uuid primary key default gen_random_uuid(),
  due_date    date,
  title       text not null,
  detail      text,
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);

-- 6. 보안: 0001 과 같이 RLS 켜고 정책 없음 (서버 service_role 만 접근)
alter table public.spending_plans enable row level security;
alter table public.plan_envelopes enable row level security;
alter table public.accounts       enable row level security;
alter table public.money_todos    enable row level security;

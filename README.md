# AI 가계부 (개인용 자산관리 · 절약 코칭)

토스·카카오뱅크 결제 알림을 자동으로 모아서 **오늘 쓸 수 있는 돈**을 계산하고,
매일 **오전 8시(KST)** 에 AI 절약 브리핑을 텔레그램으로 보내주는 개인용 웹앱(PWA)입니다.

## 기술 스택 (확정)

| 영역 | 선택 | 비고 |
|---|---|---|
| 프론트 + 백엔드 | Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 | API Route 로 웹훅/크론 처리 |
| DB | Supabase (PostgreSQL) | 서버에서만 service_role 키로 접근, RLS 로 브라우저 접근 차단 |
| AI | Anthropic SDK (`@anthropic-ai/sdk`) | 파싱: `claude-haiku-5-5`, 코칭: `claude-sonnet-5-5` (환경변수로 변경 가능) |
| 알림 | Telegram Bot API | 무료, 설정 간단 |
| 스케줄러 | Vercel Cron | `0 23 * * *` (UTC) = 매일 08:00 KST |
| 호스팅 | Vercel | 무료 티어 |
| 검증 | zod | 웹훅 입력 / AI 응답 검증 |

## 폴더 구조

```
ai-budget-app/
├── supabase/
│   ├── migrations/0001_init.sql   # DB 스키마 (테이블·뷰·RLS)
│   └── seed.sql                   # 개발용 예시 데이터
├── src/
│   ├── app/
│   │   ├── page.tsx               # 대시보드
│   │   ├── manifest.ts            # PWA 매니페스트 (홈 화면에 추가)
│   │   ├── actions.ts             # 수동 테스트 입력 (서버 액션)
│   │   └── api/
│   │       ├── webhook/transaction/route.ts   # 결제 알림 수신
│   │       └── cron/morning-briefing/route.ts # 오전 8시 브리핑 (다음 단계)
│   ├── components/
│   │   ├── dashboard.tsx          # 대시보드 카드 UI
│   │   └── manual-input.tsx       # 알림 수동 테스트 입력창
│   ├── lib/
│   │   ├── dashboard.ts           # 대시보드 데이터 조회 (env 없으면 데모 데이터)
│   │   ├── format.ts              # 원화·KST 시간 표기
│   │   ├── ingest.ts              # 알림 → 해석 → 중복 확인 → 저장
│   │   ├── parse/                 # 알림 해석기 (Claude AI + 규칙 기반 대체)
│   │   ├── budget.ts              # 일일 가용 예산 계산 (순수 함수)
│   │   ├── budget.test.ts         # 계산 로직 테스트
│   │   └── supabase/server.ts     # 서버 전용 Supabase 클라이언트
│   └── types/db.ts                # DB 테이블 타입
└── .env.example                   # 필요한 환경변수 목록
```

## 오늘 쓸 수 있는 돈 계산

```
변동 예산      = 월 총 예산 − 목표 저축액 − 고정 지출 합계
오늘 한도      = (변동 예산 − 어제까지 변동 지출) ÷ 오늘 포함 남은 일수
오늘 남은 금액 = 오늘 한도 − 오늘 쓴 돈
```

오늘 한도는 하루 동안 고정되고, 덜 쓰면 내일 한도가 늘고 더 쓰면 줄어듭니다.
`is_fixed = true` 인 결제(월세 자동이체 등)는 변동 지출에서 빠집니다.

## 시작하기

```bash
npm install
cp .env.example .env.local   # 값 채우기
npm test                     # 예산 계산 테스트
npm run dev
```

**DB 만들기:** Supabase 대시보드 → SQL Editor 에서 `supabase/migrations/0001_init.sql` 을 실행하고,
원하면 `supabase/seed.sql` 로 예시 데이터를 넣습니다.

## 결제 알림 웹훅

```
POST /api/webhook/transaction
x-api-key: <WEBHOOK_SECRET>
Content-Type: application/json

{ "text": "[토스뱅크] 15,000원 결제 CU편의점", "app": "토스", "received_at": "(선택) ISO 시각", "dry_run": false }
```

`Content-Type: text/plain` 으로 알림 내용만 보내도 됩니다. 응답의 `status`:
`saved`(저장) · `preview`(해석만/데모 모드) · `skipped`(결제 알림 아님) · `duplicate`(3분 내 같은 알림).

- `ANTHROPIC_API_KEY` 가 있으면 Claude 로 해석하고, 금액이 원문에 실제로 있는지 다시 확인합니다.
- 키가 없거나 AI 호출이 실패하면 규칙 기반 해석기로 저장하고 `확인 필요`로 표시합니다.

```bash
curl -X POST http://localhost:3000/api/webhook/transaction \
  -H "x-api-key: $WEBHOOK_SECRET" -H "content-type: application/json" \
  -d '{"text":"[토스뱅크] 15,000원 결제 CU편의점","dry_run":true}'
```

## 로드맵

- [x] Step 0. 프로젝트 세팅, 기술 스택, DB 스키마, 예산 계산 로직
- [x] Step 1. 대시보드 UI + PWA (오늘 쓸 수 있는 돈 / 남은 예산 / 최근 결제)
- [x] Step 2. `/api/webhook/transaction` — 알림 텍스트 → AI 파싱 → 저장 (+ 수동 테스트 입력창)
- [ ] Step 3. `/api/cron/morning-briefing` — 오전 8시 AI 코칭 → 텔레그램 발송
- [ ] Step 4. Vercel 배포 + 아이폰 단축어 / MacroDroid 연동

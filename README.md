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
│   ├── migrations/0002_dutch_pay.sql # 더치페이 컬럼
│   ├── migrations/0003_cancellation.sql # 결제 취소·환불 처리
│   ├── migrations/0004_spending_plan.sql # 나눠모으기 생활비 계획·계좌·할 일
│   └── seed.sql                   # 개발용 예시 데이터
├── vercel.json                    # 크론: 매일 08:00 KST
├── src/
│   ├── app/
│   │   ├── page.tsx               # 대시보드
│   │   ├── manifest.ts            # PWA 매니페스트 (홈 화면에 추가)
│   │   ├── actions.ts             # 수동 테스트 입력 (서버 액션)
│   │   └── api/
│   │       ├── webhook/transaction/route.ts   # 결제 알림 수신
│   │       └── cron/morning-briefing/route.ts # 오전 8시 브리핑
│   │   ├── login/                 # 비밀번호 로그인 화면
│   │   └── split-actions.ts       # 더치페이 저장/해제
│   ├── components/
│   │   ├── dashboard.tsx          # 대시보드 카드 UI
│   │   ├── manual-input.tsx       # 알림 수동 테스트 입력창
│   │   └── split-sheet.tsx        # 더치페이 계산·공유 시트
│   ├── lib/
│   │   ├── dashboard.ts           # 대시보드 데이터 조회 (env 없으면 데모 데이터)
│   │   ├── format.ts              # 원화·KST 시간 표기
│   │   ├── ingest.ts              # 알림 → 해석 → 중복 확인 → 저장
│   │   ├── parse/                 # 알림 해석기 (Claude AI + 규칙 기반 대체)
│   │   ├── briefing/              # 아침 브리핑 (통계·AI 코칭·텔레그램)
│   │   ├── split.ts               # 더치페이 계산·정산 문구
│   │   ├── auth/                  # 로그인 세션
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

**DB 만들기:** Supabase 대시보드 → SQL Editor 에서 `supabase/migrations/` 의 SQL 을 번호 순서대로(0001 → 0002 → 0003 → 0004) 실행하고,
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

### 지원하는 알림 형식 · 결제 취소

| 은행 | 예시 | 처리 |
|---|---|---|
| 토스 | `토스뱅크 체크카드 12,500원 결제 \| 스타벅스` | 지출 |
| 카카오뱅크 | `카드 결제 4,300원 / 체크카드(1300) \| 카카오T일반택시_0` | 지출 (`_0`·`(1300)` 제거) |
| 카카오뱅크 | `출금 58,900원 / 입출금통장(7393) → 쿠팡` | 지출 (화살표 오른쪽 = 가맹점) |
| 카카오뱅크 | `입금 62,800원 / 쿠팡 → 입출금통장(7393)` | 같은 금액·가맹점 결제가 있으면 **환불**(원 결제 취소), 없으면 수입 |
| 카카오뱅크 | `카드 결제 취소 4,600원 / … \| 카카오T택시_가승인` | 30일 안 같은 금액 결제를 찾아 **취소 처리** |
| 토스 | `212,800원 입금 / 홍길동 → 내 토스뱅크 통장` | 수입. 보낸 사람이 `OWNER_NAMES`(내 이름)면 **이체** |
| 토스 | `(광고) … 확정 이율 4.4%…`, `0 걸음` | 거래 아님 (저장 안 함) |
| 공통 | `입출금통장 → 세이프박스` | 내 계좌끼리 이동 = 이체 (지출 아님) |

취소된 결제는 목록에 `취소됨` 으로 남고 지출 합계·브리핑에서 빠집니다.

## 로그인

`APP_PASSWORD`(비밀번호)와 `SESSION_SECRET`(32자 이상 무작위 값)을 설정하면 대시보드는 로그인해야 볼 수 있어요.
- 로그인 쿠키는 30일 유지, 자바스크립트로 읽을 수 없고(httpOnly) 배포 환경에선 HTTPS 전용
- 비밀번호를 바꾸면 모든 기기에서 자동 로그아웃
- 웹훅/크론 API 는 로그인 대신 각자의 비밀키(`WEBHOOK_SECRET`, `CRON_SECRET`)로 보호
- 로컬 개발에서 두 값을 비워두면 로그인 없이 열림. **배포 환경에서 비어 있으면 아무도 못 들어감** (안전한 쪽으로 실패)

## 아침 8시 브리핑

`vercel.json` 의 크론이 매일 23:00 UTC(= 08:00 KST)에 `/api/cron/morning-briefing` 을 호출합니다.
숫자(오늘 한도·남은 예산·어제 지출·7일 패턴)는 코드가 계산하고, Claude 는 그 숫자로 코칭 문장과 미션만 씁니다.
AI 가 실패해도 기본 코칭으로 브리핑은 꼭 보내고, 같은 날 두 번 보내지 않습니다.

수동 실행 (메시지만 미리보기):
```bash
curl -H "authorization: Bearer $CRON_SECRET" "https://내도메인/api/cron/morning-briefing?dry_run=1"
```
`?force=1` 은 오늘 이미 보냈어도 다시 보냅니다.

**텔레그램 설정:** @BotFather 에게 `/newbot` → 토큰을 `TELEGRAM_BOT_TOKEN` 에 → 만든 봇에게 아무 메시지나 보낸 뒤
브라우저로 `https://api.telegram.org/bot<토큰>/getUpdates` 를 열어 `chat.id` 값을 `TELEGRAM_CHAT_ID` 에.

## 더치페이

최근 결제 내역의 **[더치페이]** 버튼 → 인원수(나 포함), 올림 단위(안 함/10원/100원), 필요하면 내 부담 금액 직접 입력.
- 친구 1인당 금액은 올림, 올림으로 생긴 차액만큼 내 몫이 줄어듭니다 (예: 10,000원 3명, 100원 올림 → 친구 3,400원 × 2, 내 몫 3,200원)
- **[내 지출에 반영]** 하면 전체 금액 대신 내 몫만 오늘 한도·남은 예산·아침 브리핑에 계산됩니다
- **[카톡/메시지로 보내기]** 는 폰의 공유 시트(카카오톡·문자 등)를 열고, 지원하지 않는 브라우저에선 문자 앱으로 연결합니다
- 계좌번호는 서버에 저장하지 않고 이 폰 브라우저에만 저장됩니다

## AI 비서 (질문 답변 · 파일로 기록 넣기)

대시보드 오른쪽 위 **🤖 AI 비서** → 채팅 화면.

- **질문하기**: "이번 달 어디에 제일 많이 썼어?", "지난달이랑 비교해줘" 처럼 물으면 내 결제 기록을 보고 답합니다.
  - 서버가 월별·카테고리별·가맹점별 합계를 먼저 계산해서 넘기고(`src/lib/assistant/summary.ts`), AI 는 그 숫자로 설명만 합니다 → 계산 실수 방지
  - 지난 두 달 1일부터 지금까지의 거래(최대 3,000건)를 봅니다. 취소된 결제·이체는 지출에서 빠지고 더치페이는 내 몫만 셉니다
  - 답변은 글자 단위로 바로바로 표시(스트리밍), 대화 기록은 이 기기 브라우저에만 저장
- **📎 파일 올리기**: 결제 알림 캡처, 영수증 사진, 거래내역서(PDF·CSV) → AI 가 거래를 뽑아 미리보기로 보여줌 → 확인하고 **[반영]** 누르면 저장
  - 이미 가계부에 있는 결제(같은 금액, 10분 안 / 시각 없으면 같은 날)는 자동으로 빼고, 결제 취소·환불은 원래 결제를 찾아 취소 처리
  - 같은 파일을 두 번 올려도 한 번만 저장 (파일 내용 기반 키 + DB unique 제약)
  - 사진은 폰에서 줄여서 보냄 (아이폰 HEIC 도 JPG 로 변환), 파일은 최대 4MB. 엑셀은 PDF 나 CSV 로 저장해서 올리기
  - 미리보기 후 저장하는 이유: AI 가 잘못 읽은 금액이 그대로 들어가는 걸 막기 위해 (한 번 누르면 바로 반영)
- 모델: `ANTHROPIC_CHAT_MODEL` (기본 `claude-opus-5-5`). 거절 시 서버 측 자동 대체(fallback) 사용

## 로드맵

- [x] Step 0. 프로젝트 세팅, 기술 스택, DB 스키마, 예산 계산 로직
- [x] Step 1. 대시보드 UI + PWA (오늘 쓸 수 있는 돈 / 남은 예산 / 최근 결제)
- [x] Step 2. `/api/webhook/transaction` — 알림 텍스트 → AI 파싱 → 저장 (+ 수동 테스트 입력창)
- [x] 로그인 (비밀번호 1개, 30일 유지)
- [x] Step 3. `/api/cron/morning-briefing` — 오전 8시 AI 코칭 → 텔레그램 발송
- [x] AI 비서 — 질문 답변 + 📎 파일(캡처·영수증·거래내역서)로 기록 넣기
- [ ] Step 4. Vercel 배포 + 갤럭시 MacroDroid 연동 → **[배포 가이드](docs/DEPLOY.md)**

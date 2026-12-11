# Step 4 배포 가이드 (Vercel + Supabase + 갤럭시 MacroDroid)

위에서부터 순서대로 하면 됩니다. 대부분 **폰 브라우저로도** 할 수 있어요.
⚠️ 표시는 제가 공식 문서를 직접 확인하지 못한 부분이라, 화면에서 한 번 확인해 주세요.

| 단계 | 할 일 | 걸리는 시간 |
|---|---|---|
| 0 | 코드를 GitHub 에 올리기 | 5분 |
| 1 | Supabase: DB 만들기 | 10분 |
| 2 | 키 준비 (Anthropic · 텔레그램 · 비밀값 4개) | 15분 |
| 3 | Vercel: 배포 + 환경변수 | 10분 |
| 4 | 배포 확인 | 5분 |
| 5 | 갤럭시: 홈 화면 앱 설치 | 1분 |
| 6 | 갤럭시: MacroDroid 로 결제 알림 자동 전송 | 15분 |

---

## 0. 코드를 GitHub 에 올리기

Vercel 은 GitHub 저장소에서 코드를 가져와 배포합니다. 먼저 `My-pocket-by-song-sieun` 저장소에 코드가 올라가 있어야 해요.

- **새 Claude Code 세션** 에서 이 저장소를 선택하고, 백업 zip 을 첨부해서 "zip 안의 git 기록 그대로 main 에 올려줘" 라고 하면 됩니다.
- 올린 뒤 GitHub 에서 `package.json` 이 **저장소 맨 위(루트)** 에 있는지 확인하세요.
  `ai-budget-app/` 폴더 안에 들어가 있다면 3단계에서 Root Directory 를 `ai-budget-app` 으로 지정해야 합니다.

---

## 1. Supabase: DB 만들기

1. https://supabase.com → **New project**
   - Region: **Northeast Asia (Seoul)** 추천 (한국에서 가장 빠름)
   - Database Password 는 안전한 곳에 저장 (이 앱에서는 직접 안 씀)
2. 왼쪽 메뉴 **SQL Editor** → New query → 아래 파일 내용을 **순서대로** 붙여넣고 Run
   1. `supabase/migrations/0001_init.sql`
   2. `supabase/migrations/0002_dutch_pay.sql`
   3. `supabase/migrations/0003_cancellation.sql` — 결제 취소·환불 처리
   4. `supabase/migrations/0004_spending_plan.sql` — 나눠모으기 생활비 계획·계좌 현황·할 일
   4. (선택) `supabase/seed.sql` — 12월 예산 200만 원 + 예시 결제 3건.
      **실제로 쓸 거면** 실행 전에 금액을 내 예산으로 바꾸고, 예시 결제(`insert into public.transactions ...` 부분)는 지우세요.
3. **Project Settings → API** (⚠️ 메뉴 이름은 "API Keys" 일 수 있음) 에서 두 값을 복사
   - Project URL → `SUPABASE_URL`
   - **service_role** 키 (secret) → `SUPABASE_SERVICE_ROLE_KEY`
   - ❗ `anon`/`publishable` 키가 아니라 **service_role(secret)** 키입니다. 이 키는 DB 전체 권한이라 절대 공유·캡처 금지.

### 매달 예산 넣기 (예산 설정 화면은 아직 없음)

매월 1일쯤 SQL Editor 에서 실행 (금액만 바꿔서):

```sql
insert into public.budgets (month, total_budget, savings_goal)
values ('2027-01-01', 2000000, 500000);

insert into public.fixed_expenses (budget_id, name, amount, due_day)
select id, x.name, x.amount, x.due_day
from public.budgets b,
     (values ('월세', 500000, 25), ('통신비', 55000, 15)) as x(name, amount, due_day)
where b.month = '2027-01-01';
```

---

## 2. 키 준비

### 2-1. Anthropic API 키 (AI 알림 해석 + 아침 코칭)
1. https://console.anthropic.com → **API Keys** → Create Key → `ANTHROPIC_API_KEY`
2. **Billing** 에서 소액 충전 (이 앱 사용량은 한 달에 아주 적은 편이에요)
3. 키가 없으면: 알림 해석은 규칙 기반으로, 아침 코칭은 기본 문구로 동작합니다 (앱은 멈추지 않음)

### 2-2. 텔레그램 봇 (아침 브리핑 받을 곳)
1. 텔레그램에서 **@BotFather** 검색 → `/newbot` → 봇 이름, 아이디(`..._bot` 으로 끝나야 함) 입력
2. 받은 토큰 → `TELEGRAM_BOT_TOKEN`
3. **방금 만든 봇과의 대화방을 열고 아무 메시지나 보내기** (이걸 안 하면 봇이 나에게 메시지를 못 보냄)
4. 폰 브라우저 주소창에 `https://api.telegram.org/bot<토큰>/getUpdates` 입력 (`<토큰>` 자리에 토큰, `bot` 바로 뒤에 붙여서)
5. 결과에서 `"chat":{"id":123456789,...` 의 숫자 → `TELEGRAM_CHAT_ID`
   (결과가 `"result":[]` 로 비어 있으면 3번을 다시 하고 새로고침)

### 2-3. 비밀값 4개 직접 만들기

| 이름 | 용도 | 만드는 법 |
|---|---|---|
| `APP_PASSWORD` | 대시보드 로그인 비밀번호 | 내가 외울 수 있는 **긴 문장형** 비밀번호 (예: 단어 4개 이상) |
| `SESSION_SECRET` | 로그인 쿠키 서명 | **32자 이상** 무작위 문자열 |
| `WEBHOOK_SECRET` | MacroDroid → 서버 인증 | 32자 이상 무작위 문자열 |
| `CRON_SECRET` | 아침 브리핑 실행 인증 | 32자 이상 무작위 문자열 |

- 무작위 문자열은 **삼성 패스 / Google 비밀번호 관리자의 "비밀번호 생성"** 으로 만들면 편해요 (특수문자 없이 영문+숫자 40자 정도 추천 — 복사·붙여넣기 실수가 적음).
- 노트북이 있으면: `openssl rand -hex 32`
- 네 값은 **모두 서로 다르게**. 메모 앱이 아니라 비밀번호 관리자에 저장하세요.

---

## 3. Vercel: 배포

1. https://vercel.com → **GitHub 으로 로그인** → **Add New… → Project**
2. `My-pocket-by-song-sieun` 저장소 **Import**
   - 목록에 안 보이면: "Adjust GitHub App Permissions" 에서 이 저장소 접근 허용
3. 설정 화면
   - Framework Preset: **Next.js** (자동 인식)
   - Root Directory: 기본값(루트). 0단계에서 하위 폴더에 올라갔다면 `ai-budget-app`
   - Build / Install 명령: 기본값 그대로
4. **Environment Variables** 에 아래를 전부 추가 (이름 철자 정확히, 앞뒤 공백 없이)

   | 이름 | 값 | 필수 |
   |---|---|---|
   | `SUPABASE_URL` | 1단계 Project URL | ✅ |
   | `SUPABASE_SERVICE_ROLE_KEY` | 1단계 service_role 키 | ✅ |
   | `APP_PASSWORD` | 2-3 | ✅ (없으면 아무도 로그인 못 함) |
   | `SESSION_SECRET` | 2-3 (32자 이상) | ✅ |
   | `WEBHOOK_SECRET` | 2-3 | ✅ (없으면 알림 수신 거부) |
   | `CRON_SECRET` | 2-3 | ✅ (없으면 브리핑 실행 거부) |
   | `ANTHROPIC_API_KEY` | 2-1 | 권장 |
   | `TELEGRAM_BOT_TOKEN` | 2-2 | 권장 |
   | `TELEGRAM_CHAT_ID` | 2-2 | 권장 |
   | `ANTHROPIC_PARSE_MODEL` | `claude-haiku-5-5` | 선택 (기본값 같음) |
   | `ANTHROPIC_COACH_MODEL` | `claude-sonnet-5-5` | 선택 (기본값 같음) |
   | `ANTHROPIC_CHAT_MODEL` | `claude-opus-5-5` | 선택 (AI 비서용, 기본값 같음) |
   | `OWNER_NAMES` | 내 이름 (알림에 뜨는 그대로, 여러 개면 쉼표) | 권장 — 없으면 내 다른 계좌에서 옮긴 돈이 **수입**으로 잡힘 |

5. **Deploy** → 1~2분 뒤 `https://<프로젝트명>.vercel.app` 주소가 나옵니다. 이 주소를 "내 도메인" 이라고 부를게요.

> 환경변수를 나중에 바꾸면 **Deployments → 최신 배포 → ⋯ → Redeploy** 를 해야 반영됩니다.

### 아침 8시 크론에 대해

- `vercel.json` 에 `0 23 * * *` (UTC 23시 = 한국 08시) 로 등록돼 있어서, 배포하면 자동으로 크론이 잡힙니다.
- Vercel 은 `CRON_SECRET` 환경변수가 있으면 크론 호출에 `Authorization: Bearer <CRON_SECRET>` 를 붙여 보내고, 서버는 이 값을 확인합니다 (⚠️ 확인: Settings → Cron Jobs 화면 설명).
- ⚠️ **무료(Hobby) 플랜은 지정 시각 정각이 아니라 그 1시간 안 어느 때에 실행될 수 있다**고 알고 있어요. 8시~9시 사이에 오면 정상입니다.
  정각이 꼭 필요하면 알려주세요 — Supabase 예약 실행(pg_cron)이나 외부 크론 서비스로 바꿀 수 있어요.
- 크론은 **Production 배포에서만** 동작합니다 (⚠️ 확인).

---

## 4. 배포 확인 (폰으로 가능)

1. **로그인**: `https://내도메인` → 로그인 화면 → `APP_PASSWORD` 입력 → 대시보드가 보이면 성공
   - 상단에 "데모 모드" 배너가 보이면 → Supabase 환경변수가 빠졌거나 오타 → 3단계 확인 후 Redeploy
   - "서버 설정 오류" → `APP_PASSWORD` / `SESSION_SECRET` 누락, 또는 `SESSION_SECRET` 이 32자 미만
2. **알림 해석**: 대시보드 맨 아래 **🧪 알림 수동 테스트** → 예시 문구 하나 누르고 **해석하기**
   - "✅ 저장했어요" + 해석기가 **Claude AI** 로 나오면 성공 (목록에 바로 추가됨)
   - 해석기가 "규칙 기반" 이면 → `ANTHROPIC_API_KEY` 확인 (오류 내용이 결과 아래에 나옴)
   - 테스트로 넣은 내역은 Supabase → Table Editor → `transactions` 에서 지울 수 있어요
3. **아침 브리핑**: Vercel → 프로젝트 → **Settings → Cron Jobs** → `/api/cron/morning-briefing` 옆 **Run** (⚠️ 버튼 위치 확인)
   - 텔레그램으로 브리핑이 오면 성공. 이미 보낸 날엔 다시 안 보냅니다 (같은 날 중복 방지).
   - 같은 날 다시 받아보려면 노트북에서:
     `curl -H "authorization: Bearer <CRON_SECRET>" "https://내도메인/api/cron/morning-briefing?force=1"`
   - 저장·전송 없이 내용만 보려면 `?dry_run=1`
4. **더치페이**: 최근 결제 내역의 **[더치페이]** → 인원 설정 → **[카톡/메시지로 보내기]** 누르면 갤럭시 공유 창(카카오톡 등)이 떠야 합니다

---

## 5. 갤럭시: 홈 화면 앱으로 설치

- **Chrome**: `https://내도메인` 접속 → 오른쪽 위 ⋮ → **앱 설치** 또는 **홈 화면에 추가**
- **삼성 인터넷**: 아래 메뉴 ☰ → **현재 페이지 추가 → 홈 화면**
- 홈 화면의 초록 ₩ 아이콘으로 열면 주소창 없이 앱처럼 열립니다. 로그인은 30일 유지돼요.

---

## 6. 갤럭시: MacroDroid 로 결제 알림 자동 전송

토스·카카오뱅크 알림이 뜨면 MacroDroid 가 알림 내용을 서버로 보내고, 서버가 AI 로 해석해서 저장합니다.

### 6-1. 설치와 권한
1. Play 스토어에서 **MacroDroid** 설치
2. 처음 실행할 때 요청하는 **알림 접근 권한** 허용
   (안 떴으면: 설정 → 애플리케이션 → 특수 접근 → **기기 및 앱 알림** (⚠️ 메뉴 이름은 기기마다 다를 수 있음) → MacroDroid 켜기)
3. **배터리 최적화 해제** — 갤럭시는 이걸 안 하면 MacroDroid 가 잠들어서 알림을 놓칩니다
   - 설정 → 애플리케이션 → MacroDroid → 배터리 → **제한 없음**
   - 설정 → 배터리 → 백그라운드 사용 한도 → **절대 사용 안 함 앱**/잠자는 앱 목록에 MacroDroid 가 없게
4. ⚠️ 무료 버전은 매크로 개수 제한(5개 정도로 알고 있음)이 있지만, 이 작업은 매크로 1개면 됩니다

### 6-2. 매크로 만들기

**매크로 추가 (+)** → 이름: `가계부 결제 알림`

**① 트리거 (Trigger)**
- **기기 이벤트 → 알림** (영문: Notification) → **알림 수신** (Notification Received)
- 앱 선택: **토스**, **카카오뱅크** (카드 앱 알림도 받으려면 그 앱도 추가)
- 텍스트 조건: 처음엔 **모든 알림** 으로 두세요. 광고 알림은 서버가 알아서 걸러요 ("결제 알림이 아님"으로 건너뜀)
- ⚠️ "진행 중 알림 무시"(ignore ongoing) 같은 옵션이 있으면 켜기

**② 액션 (Action)**
- **연결 → HTTP 요청** (영문: Connectivity → HTTP Request)
- 방법(Method): **POST**
- URL: `https://내도메인/api/webhook/transaction`
- 헤더(Header) 추가: 이름 `x-api-key`, 값 = `WEBHOOK_SECRET` 값
- 본문(Body / Content):
  - 콘텐츠 유형: **text/plain** (JSON 이 아니라 일반 텍스트로! 알림에 따옴표가 있어도 깨지지 않음)
  - 내용: **앱 이름**, 알림 **제목**, **본문** 매직 텍스트를 한 줄씩 넣기
    ```
    [not_app_name]
    [not_title]
    [notification]
    ```
    ⚠️ 매직 텍스트 이름은 직접 타이핑하지 말고, 입력칸 옆 **…(매직 텍스트) 버튼 → 알림 앱 이름 / 알림 제목 / 알림 텍스트** 를 골라서 넣으세요. 버전마다 이름이 다를 수 있어요.
    **앱 이름 줄이 꼭 필요해요.** 카카오뱅크 알림은 본문에 "카카오뱅크"가 안 들어가서("카드 결제 4,300원 / 체크카드(1300) | 카카오T일반택시_0"), 앱 이름이 없으면 어느 은행인지 모릅니다.

**③ 조건 (Constraints)**: 없음

저장(✓) 후 매크로가 **켜져 있는지** 확인.

### 6-3. 테스트
1. 실제 결제를 하거나, 토스/카카오뱅크에서 소액 이체 등으로 알림을 받아보세요
2. MacroDroid → **시스템 로그** 에서 HTTP 요청 결과 확인
   - `201` 저장됨 · `200` 건너뜀/중복 (정상) · `401` 비밀키 불일치 · `400` 본문 비어 있음
3. 대시보드를 새로고침하면 결제 내역이 보입니다

**알림 문구가 이상하게 해석되면** 그 알림 내용을 그대로 복사해서 보내주세요. 규칙과 테스트에 추가할게요.

---

## 문제 해결

| 증상 | 원인 / 해결 |
|---|---|
| 대시보드에 "데모 모드" | `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` 누락·오타 → 수정 후 Redeploy |
| 로그인 화면에 "서버 설정 오류" | `APP_PASSWORD` 또는 `SESSION_SECRET` 누락, `SESSION_SECRET` 32자 미만 |
| "이번 달 예산이 아직 없어요" | 1단계의 "매달 예산 넣기" SQL 실행 (month 는 그 달 **1일**) |
| MacroDroid 로그에 401 | 헤더 이름 `x-api-key` 철자, 값과 `WEBHOOK_SECRET` 이 정확히 같은지 (앞뒤 공백) |
| 알림이 가끔 안 들어옴 | 배터리 최적화 해제 (6-1 의 3번), MacroDroid 알림 접근 권한 |
| 같은 결제가 두 번 저장됨 | 같은 문구가 3분 안에 오면 자동으로 막아요. 그래도 생기면 알림 문구를 보내주세요 |
| AI 비서가 "AI 키를 넣으면…" 이라고만 함 | `ANTHROPIC_API_KEY` 누락 → 넣고 **Redeploy** |
| 파일 올리기가 "너무 커요" | 4MB 넘는 PDF → 기간을 나눠서 내려받기. 사진은 자동으로 줄여서 보냄 |
| 해석기가 계속 "규칙 기반" | `ANTHROPIC_API_KEY` 누락, 또는 Anthropic 콘솔 잔액 부족 |
| 텔레그램이 안 옴 | 봇에게 먼저 메시지를 보냈는지, `TELEGRAM_CHAT_ID` 숫자 확인. Vercel → Logs 에서 `[cron]` 오류 확인 |
| 8시 정각에 안 옴 | 무료 플랜은 1시간 안에서 실행될 수 있음 (3단계 참고) |
| 브리핑이 "AI 코칭 실패" 경고와 함께 기본 문구로 옴 | `ANTHROPIC_API_KEY`, 잔액 확인. 브리핑 자체는 기본 코칭으로 정상 발송됨 |

## 보안 체크리스트

- [ ] `SUPABASE_SERVICE_ROLE_KEY`, `WEBHOOK_SECRET` 등은 Vercel 환경변수와 비밀번호 관리자에만. 캡처·카톡 전송 금지
- [ ] 키가 유출된 것 같으면: 해당 서비스에서 새 키 발급 → Vercel 환경변수 교체 → Redeploy
      (`APP_PASSWORD`/`SESSION_SECRET` 을 바꾸면 모든 기기가 자동 로그아웃됨)
- [ ] GitHub 저장소가 **Public** 이어도 비밀값은 코드에 없으니 괜찮지만, 결제 내역 등 개인 데이터는 커밋하지 않기
- [ ] Vercel 프로젝트의 Preview 배포에도 같은 환경변수가 들어가면 그 주소도 로그인으로 보호됩니다

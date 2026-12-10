/**
 * 규칙(정규식) 기반 알림 해석기 — 외부 의존성 없는 순수 함수.
 * - AI 키가 없을 때의 기본 해석기
 * - AI 호출이 실패했을 때의 대체 해석기
 * - AI 결과의 금액 검증용 (알림 원문에 실제로 있는 금액인지)
 */
import type { Category, TransactionDirection, TransactionSource } from "../../types/db.ts";
import type { ParsedNotification } from "./types.ts";

/** "잔액 1,234,000원" / "누적 50,000원" 같은 금액은 결제 금액 후보에서 제외 */
const NON_PAYMENT_AMOUNT = /(잔액|누적|한도|포인트|적립)\s*:?\s*[\d,]+\s*원/g;
const AMOUNT = /(\d{1,3}(?:,\d{3})+|\d+)\s*원/g;

/** 알림 원문에서 결제 금액 후보들을 순서대로 추출 */
export function extractAmounts(text: string): number[] {
  const cleaned = text.replace(NON_PAYMENT_AMOUNT, " ");
  return [...cleaned.matchAll(AMOUNT)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => n > 0);
}

export function detectSource(text: string, appHint?: string | null): TransactionSource {
  const s = `${appHint ?? ""} ${text}`;
  if (/카카오\s*뱅크|kakaobank/i.test(s)) return "kakaobank";
  if (/토스|toss/i.test(s)) return "toss";
  return "other";
}

const BANK_NAMES = ["토스뱅크", "토스페이", "토스", "카카오뱅크", "카카오페이"];
export function detectBank(text: string): string | null {
  const compact = text.replace(/\s+/g, "");
  return BANK_NAMES.find((b) => compact.includes(b)) ?? null;
}

/** 내 계좌 표기: "입출금통장(7393)", "세이프박스", "저금통" 등 */
const OWN_ACCOUNT = /(입출금통장|세이프박스|저금통|비상금|모임통장|적금|예금|[가-힣A-Za-z]*통장)\s*(\(\d+\))?/;

/** "쿠팡 → 입출금통장(7393)" 같은 화살표 줄을 보내는 쪽/받는 쪽으로 나눔 */
export function splitArrow(text: string): { from: string; to: string } | null {
  for (const line of text.split("\n")) {
    const m = line.split(/\s*(?:→|->|⇒)\s*/);
    if (m.length === 2 && m[0].trim() && m[1].trim()) return { from: m[0].trim(), to: m[1].trim() };
  }
  return null;
}

export function isOwnAccount(name: string): boolean {
  // 토스: "내 토스뱅크 통장" 처럼 '내 ' 로 시작하면 내 계좌
  if (/^내\s/.test(name.trim())) return true;
  return OWN_ACCOUNT.test(name) && name.replace(OWN_ACCOUNT, "").trim() === "";
}

/** "(광고)" 표시가 붙은 홍보 알림 — 금액이 있어도 거래가 아님 */
export function isAdvertisement(text: string): boolean {
  return /\(광고\)|\[광고\]|^\s*광고\s*[:|]/m.test(text);
}

const normalizeName = (s: string) => s.replace(/[\s*·]/g, "").toLowerCase();

/**
 * 보낸/받은 사람이 '나'(OWNER_NAMES)면 다른 은행에서 내 계좌로 옮긴 돈 → 이체.
 * 예) "송OO → 내 토스뱅크 통장" 은 수입이 아니라 내 돈 이동.
 */
export function isOwnerName(name: string | null | undefined, ownerNames: string[]): boolean {
  if (!name) return false;
  const m = normalizeName(name);
  return Boolean(m) && ownerNames.some((n) => n.trim() && normalizeName(n) === m);
}

export function applySelfTransfer(parsed: ParsedNotification, ownerNames: string[]): ParsedNotification {
  if (!parsed.isTransaction || parsed.isCancellation || !parsed.merchant || parsed.direction === "transfer") return parsed;
  if (!isOwnerName(parsed.merchant, ownerNames)) return parsed;
  return { ...parsed, direction: "transfer", category: "이체", note: [parsed.note, "본인 명의 계좌 간 이동"].filter(Boolean).join(", ") };
}

/** 환경변수 OWNER_NAMES="홍길동,Hong Gildong" → ["홍길동", "Hong Gildong"] */
export function parseOwnerNames(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export interface DirectionInfo {
  direction: TransactionDirection;
  /** 결제 취소·환불 알림 (원래 결제를 찾아서 취소 처리) */
  isCancellation: boolean;
  /** 화살표 형식일 때 상대방 (입금: 보낸 쪽, 출금: 받는 쪽) */
  counterparty: string | null;
}

export function detectDirection(text: string): DirectionInfo {
  // "입출금통장" 안의 '출금' 글자에 속지 않도록 계좌 표기를 지우고 판단
  const t = text.replace(new RegExp(OWN_ACCOUNT.source, "g"), " ");
  const arrow = splitArrow(text);

  if (/취소|환불/.test(t)) {
    return { direction: "expense", isCancellation: true, counterparty: arrow ? arrow.from : null };
  }
  if (arrow) {
    const fromOwn = isOwnAccount(arrow.from);
    const toOwn = isOwnAccount(arrow.to);
    if (fromOwn && toOwn) return { direction: "transfer", isCancellation: false, counterparty: arrow.to };
    if (toOwn || /입금/.test(t)) return { direction: "income", isCancellation: false, counterparty: arrow.from };
    // 내 통장 → 상대방: 가맹점인지 사람인지는 글자만으로 알 수 없어 지출로 봄 (AI 가 이체로 판단할 수 있음)
    return { direction: "expense", isCancellation: false, counterparty: arrow.to };
  }
  if (/입금|받았|들어왔/.test(t)) return { direction: "income", isCancellation: false, counterparty: null };
  if (/이체|송금|보냈/.test(t) && !/결제|승인/.test(t)) return { direction: "transfer", isCancellation: false, counterparty: null };
  return { direction: "expense", isCancellation: false, counterparty: null };
}

const CATEGORY_KEYWORDS: [Category, RegExp][] = [
  ["배달", /배달의민족|배민|요기요|쿠팡이츠|땡겨요/],
  ["카페/간식", /스타벅스|커피|카페|이디야|메가MGC|컴포즈|투썸|빽다방|폴바셋|베이커리|파리바게뜨|뚜레쥬르|배스킨|설빙/i],
  ["편의점/마트", /GS25|\bCU\b|편의점|세븐일레븐|7-?ELEVEN|이마트24|미니스톱|이마트|홈플러스|롯데마트|코스트코|다이소|마트/i],
  ["교통", /택시|카카오T|티머니|지하철|버스|코레일|KTX|SRT|주유|주차|하이패스/i],
  ["구독", /넷플릭스|NETFLIX|유튜브|YOUTUBE|멜론|스포티파이|SPOTIFY|디즈니|티빙|웨이브|쿠팡와우|APPLE\.COM|애플/i],
  ["쇼핑", /쿠팡|무신사|11번가|G마켓|옥션|SSG|올리브영|지그재그|29CM|에이블리|네이버페이/i],
  ["문화/여가", /CGV|메가박스|롯데시네마|넷마블|PC방|노래|볼링|yes24|교보문고|인터파크/i],
  ["의료/건강", /약국|병원|의원|치과|한의원|헬스|필라테스/],
  ["주거/통신", /SKT|KT\b|LG\s*U\+|관리비|가스|전기|수도/i],
  ["식비", /김밥|식당|분식|치킨|피자|버거|맥도날드|롯데리아|맘스터치|서브웨이|국밥|순대|고기|초밥|돈까스|반찬/],
];

export function guessCategory(text: string, direction: TransactionDirection): Category {
  if (direction === "income") return "수입";
  if (direction === "transfer") return "이체";
  for (const [category, re] of CATEGORY_KEYWORDS) if (re.test(text)) return category;
  return "기타";
}

/** 가맹점 이름 다듬기: "카카오T일반택시_0" → "카카오T일반택시", "카카오T택시_가승인" → "카카오T택시" */
export function cleanMerchant(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw
    .replace(/\(\d{2,6}\)/g, " ") // (1300) 카드·계좌 끝자리
    .replace(/[_\s]*가승인$/, "")
    .replace(/_\d+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length >= 1 && s.length <= 40 ? s : null;
}

/** 알림에서 금액·은행·키워드 등을 지우고 남는 부분을 가맹점으로 추정 */
const NOISE = [
  NON_PAYMENT_AMOUNT,
  AMOUNT,
  /\[[^\]]*\]/g, // [토스뱅크]
  /\(\d{2,6}\)/g, // (1300)
  /\d{1,2}[/.-]\d{1,2}(\s+\d{1,2}:\d{2})?/g, // 12/09 14:32
  /\d{1,2}:\d{2}/g,
  /\S*님[,]?/g,
  /토스뱅크|토스페이|토스|카카오뱅크|카카오페이|체크카드|신용카드|체크|카드|일시불|할부|\d+개월/g,
  /결제(?:가)?(?:\s*완료)?(?:됐어요|되었습니다|했어요)?|승인|출금|입금|사용|이체|송금|취소/g,
  /[|·,:()]/g,
];

export function guessMerchant(text: string, counterparty: string | null = null): string | null {
  if (counterparty) return cleanMerchant(counterparty);
  // "… | 가맹점" 형식이면 마지막 '|' 뒤가 가맹점
  const pipeLine = text.split("\n").find((l) => l.includes("|"));
  if (pipeLine) {
    const last = pipeLine.split("|").pop()!.trim();
    if (last && extractAmounts(last).length === 0) return cleanMerchant(last);
  }
  let s = text;
  for (const re of NOISE) s = s.replace(re, " ");
  return cleanMerchant(s);
}

export function parseWithRules(text: string, appHint?: string | null): ParsedNotification {
  if (isAdvertisement(text)) {
    return {
      isTransaction: false, direction: "expense", isCancellation: false, amount: 0, merchant: null,
      bank: detectBank(`${appHint ?? ""} ${text}`), source: detectSource(text, appHint), category: "기타",
      parseStatus: "parsed", parser: "rule", note: "광고 알림",
    };
  }
  const amounts = extractAmounts(text);
  const { direction, isCancellation, counterparty } = detectDirection(text);
  const merchant = guessMerchant(text, counterparty);
  const base = {
    direction,
    isCancellation,
    bank: detectBank(`${appHint ?? ""} ${text}`),
    source: detectSource(text, appHint),
    merchant,
    category: guessCategory(merchant ?? text, direction),
    parser: "rule" as const,
  };

  if (amounts.length === 0) {
    return { ...base, isTransaction: false, amount: 0, parseStatus: "failed", note: "금액을 찾지 못함" };
  }

  const notes: string[] = [];
  if (!merchant && direction === "expense" && !isCancellation) notes.push("가맹점을 찾지 못함");

  return {
    ...base,
    isTransaction: true,
    amount: amounts[0],
    parseStatus: notes.length ? "needs_review" : "parsed",
    note: notes.join(", ") || undefined,
  };
}

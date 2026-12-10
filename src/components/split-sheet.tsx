"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { applySplit, clearSplit } from "@/app/split-actions";
import { won } from "@/lib/format";
import { SplitInputError, buildSettlementMessage, splitBill, type RoundingUnit, type SplitResult } from "@/lib/split";

export interface SplitTarget {
  id: string;
  amount: number;
  merchant: string | null;
  /** "오늘" / "어제" / "12월 8일" */
  dayLabel: string;
  splitPeople: number | null;
  myShare: number | null;
}

const ACCOUNT_KEY = "dutchpay.account";
const UNIT_KEY = "dutchpay.unit";
const UNITS: RoundingUnit[] = [1, 10, 100];

export function SplitButton({ target, isDemo }: { target: SplitTarget; isDemo: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          dialogRef.current?.showModal();
        }}
        className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
          target.splitPeople
            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
            : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
        }`}
      >
        {target.splitPeople ? `${target.splitPeople}명 정산` : "더치페이"}
      </button>
      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()} // 바깥 영역 누르면 닫기
        className="m-0 mt-auto w-full max-w-none bg-transparent p-0 backdrop:bg-black/40 sm:m-auto sm:max-w-md"
      >
        {open && <SplitSheet target={target} isDemo={isDemo} onClose={() => dialogRef.current?.close()} />}
      </dialog>
    </>
  );
}

function SplitSheet({ target, isDemo, onClose }: { target: SplitTarget; isDemo: boolean; onClose: () => void }) {
  const [people, setPeople] = useState(target.splitPeople ?? 2);
  const [unit, setUnit] = useState<RoundingUnit>(10);
  const [customMode, setCustomMode] = useState(false);
  const [customShare, setCustomShare] = useState("");
  const [account, setAccount] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // 계좌번호·올림 단위는 이 기기 브라우저에만 저장 (서버로 안 보냄)
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- localStorage 는 브라우저에서만 읽을 수 있어 마운트 후 1회 동기화 */
    setAccount(localStorage.getItem(ACCOUNT_KEY) ?? "");
    const u = Number(localStorage.getItem(UNIT_KEY));
    if (u === 1 || u === 10 || u === 100) setUnit(u);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const { result, error } = useMemo((): { result: SplitResult | null; error: string | null } => {
    try {
      const myShare = customMode ? (customShare === "" ? null : Number(customShare)) : null;
      if (customMode && myShare === null) return { result: null, error: "내 부담 금액을 입력해 주세요" };
      return { result: splitBill({ total: target.amount, people, unit, myShare }), error: null };
    } catch (e) {
      if (e instanceof SplitInputError) return { result: null, error: e.message };
      throw e;
    }
  }, [customMode, customShare, people, unit, target.amount]);

  const message = result
    ? buildSettlementMessage({ dayLabel: target.dayLabel, merchant: target.merchant, total: target.amount, result, account })
    : "";

  const share = async () => {
    if (!message) return;
    if (navigator.share) {
      try {
        await navigator.share({ text: message }); // 갤럭시: 카카오톡·문자 등 공유 시트가 뜸
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return; // 사용자가 취소
      }
    }
    window.location.href = smsHref(message); // 공유 기능이 없는 브라우저 → 문자 앱
  };

  const copy = async () => {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      // http 환경 등 clipboard API 를 못 쓸 때
      const ta = document.createElement("textarea");
      ta.value = message;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setToast("정산 문구를 복사했어요");
  };

  const save = () =>
    startTransition(async () => {
      if (!result) return;
      const res = await applySplit({
        transactionId: target.id,
        people,
        unit,
        myShare: customMode ? result.myShare : null,
      });
      setToast(res.ok ? `내 지출을 ${won(res.myShare ?? target.amount)}으로 반영했어요` : res.error);
    });

  const unsplit = () =>
    startTransition(async () => {
      const res = await clearSplit(target.id);
      setToast(res.ok ? "더치페이를 해제했어요" : res.error);
    });

  return (
    <div className="max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-white px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-zinc-900 sm:rounded-3xl dark:bg-zinc-900 dark:text-zinc-100">
      <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700" aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">더치페이</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {target.dayLabel} · {target.merchant ?? "알 수 없는 가맹점"} · <b className="text-zinc-900 dark:text-zinc-100">{won(target.amount)}</b>
          </p>
        </div>
        <button type="button" onClick={onClose} className="-mr-1 p-1 text-xl text-zinc-400" aria-label="닫기">
          ✕
        </button>
      </div>

      {/* 인원수 */}
      <div className="mt-5 flex items-center justify-between">
        <span className="text-sm font-medium">총 인원 (나 포함)</span>
        <div className="flex items-center gap-3">
          <StepButton label="인원 줄이기" onClick={() => setPeople((p) => Math.max(2, p - 1))}>
            −
          </StepButton>
          <span className="w-10 text-center text-lg font-bold tabular-nums">{people}명</span>
          <StepButton label="인원 늘리기" onClick={() => setPeople((p) => Math.min(50, p + 1))}>
            +
          </StepButton>
        </div>
      </div>

      {/* 올림 단위 */}
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm font-medium">1인당 금액 올림</span>
        <div className="flex rounded-full bg-zinc-100 p-1 dark:bg-zinc-800">
          {UNITS.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => {
                setUnit(u);
                localStorage.setItem(UNIT_KEY, String(u));
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                unit === u ? "bg-white shadow-sm dark:bg-zinc-600" : "text-zinc-500 dark:text-zinc-400"
              }`}
            >
              {u === 1 ? "안 함" : `${u}원`}
            </button>
          ))}
        </div>
      </div>

      {/* 내 부담 금액 직접 입력 */}
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={customMode} onChange={(e) => setCustomMode(e.target.checked)} className="size-4 accent-emerald-600" />
        내 부담 금액 직접 입력
      </label>
      {customMode && (
        <input
          inputMode="numeric"
          placeholder="예: 20000"
          value={customShare}
          onChange={(e) => setCustomShare(e.target.value.replace(/[^\d]/g, ""))}
          className="mt-2 w-full rounded-2xl bg-zinc-50 px-4 py-3 text-base ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-zinc-800 dark:ring-zinc-700"
        />
      )}

      {/* 결과 */}
      {!result ? (
        <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">{error}</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-emerald-50 px-4 py-3 dark:bg-emerald-950/60">
            <p className="text-xs text-emerald-700 dark:text-emerald-300">친구 1인당</p>
            <p className="text-xl font-bold tabular-nums">{won(result.perPerson)}</p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {people - 1}명 · 받을 돈 <span className="whitespace-nowrap">{won(result.toCollect)}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-zinc-50 px-4 py-3 dark:bg-zinc-800/60">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">내 몫 (지출로 계산)</p>
            <p className="text-xl font-bold tabular-nums">{won(result.myShare)}</p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">전체 {won(target.amount)} 중</p>
          </div>
        </div>
      )}

      {/* 계좌번호 */}
      <label htmlFor={`acct-${target.id}`} className="mt-4 block text-xs text-zinc-500 dark:text-zinc-400">
        받을 계좌 (이 폰에만 저장돼요)
      </label>
      <input
        id={`acct-${target.id}`}
        value={account}
        onChange={(e) => {
          setAccount(e.target.value);
          localStorage.setItem(ACCOUNT_KEY, e.target.value);
        }}
        placeholder="예: 카카오뱅크 3333-01-1234567"
        className="mt-1 w-full rounded-2xl bg-zinc-50 px-4 py-3 text-base ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-zinc-800 dark:ring-zinc-700"
      />

      {/* 정산 문구 + 공유 */}
      {message && (
        <>
          <p className="mt-4 rounded-2xl bg-zinc-50 px-4 py-3 text-sm leading-relaxed dark:bg-zinc-800/60">{message}</p>
          <div className="mt-3 flex flex-col gap-2">
            <button type="button" onClick={share} className="rounded-2xl bg-[#FEE500] py-3 text-sm font-semibold text-[#191919]">
              💬 카톡/메시지로 보내기
            </button>
            <button type="button" onClick={copy} className="rounded-2xl bg-zinc-100 py-3 text-sm font-semibold dark:bg-zinc-800">
              📋 정산 문구 복사
            </button>
          </div>
          <a href={smsHref(message)} className="mt-2 block text-center text-xs text-zinc-500 underline dark:text-zinc-400">
            문자 앱으로 바로 열기
          </a>
        </>
      )}

      {/* 내 지출에 반영 */}
      <div className="mt-5 border-t border-zinc-100 pt-4 dark:border-zinc-800">
        <button
          type="button"
          onClick={save}
          disabled={pending || isDemo || !result}
          className="w-full rounded-2xl bg-emerald-600 py-3 font-semibold text-white disabled:opacity-50"
        >
          {pending ? "저장 중…" : result ? `내 지출을 ${won(result.myShare)}으로 반영` : "내 지출에 반영"}
        </button>
        {target.splitPeople && !isDemo && (
          <button type="button" onClick={unsplit} disabled={pending} className="mt-2 w-full py-2 text-sm text-zinc-500 dark:text-zinc-400">
            더치페이 해제 (전체 {won(target.amount)}을 내 지출로)
          </button>
        )}
        {isDemo && <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">데모 모드에서는 계산·공유만 돼요 (저장 안 됨)</p>}
      </div>

      {toast && (
        <p role="status" className="fixed inset-x-6 bottom-8 z-10 rounded-2xl bg-zinc-900 px-4 py-3 text-center text-sm text-white shadow-lg dark:bg-white dark:text-zinc-900">
          {toast}
        </p>
      )}
    </div>
  );
}

function StepButton({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="grid size-9 place-items-center rounded-full bg-zinc-100 text-lg font-semibold dark:bg-zinc-800"
    >
      {children}
    </button>
  );
}

/** 문자 앱 링크 — 아이폰은 '&body=', 안드로이드는 '?body=' */
function smsHref(message: string): string {
  const isApple = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
  return `sms:${isApple ? "&" : "?"}body=${encodeURIComponent(message)}`;
}

"use client";

import { useState, useTransition } from "react";
import { setTodoDone, setTransactionEnvelope, updateAccountBalance } from "@/app/plan-actions";
import { won } from "@/lib/format";

export interface EnvelopeOption {
  id: string;
  name: string;
  emoji: string | null;
}

/** 결제가 들어갈 칸 고르기 (칩 모양 select) */
export function EnvelopeSelect({
  transactionId,
  current,
  manual,
  envelopes,
  isDemo,
}: {
  transactionId: string;
  /** 지금 계산에 쓰는 칸 id (null = 칸 밖) */
  current: string | null;
  manual: boolean;
  envelopes: EnvelopeOption[];
  isDemo: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const label = envelopes.find((e) => e.id === current);

  return (
    <span className="relative inline-flex flex-col items-end">
      <span
        className={`pointer-events-none rounded-full px-2.5 py-1 text-[11px] font-medium ${
          label
            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
            : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
        } ${pending ? "opacity-50" : ""}`}
      >
        {label ? `${label.emoji ?? ""} ${label.name}`.trim() : "칸 밖"} ▾
      </span>
      <select
        aria-label="어느 칸으로 셀지 고르기"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={current ?? "none"}
        disabled={pending}
        onChange={(e) => {
          const choice = e.target.value;
          setError(null);
          if (isDemo) {
            setError("데모에선 저장 안 돼요");
            return;
          }
          start(async () => {
            const r = await setTransactionEnvelope(transactionId, choice);
            if (!r.ok) setError(r.error);
          });
        }}
      >
        {envelopes.map((env) => (
          <option key={env.id} value={env.id}>
            {`${env.emoji ?? ""} ${env.name}`.trim()}
          </option>
        ))}
        <option value="none">칸 밖 지출 (계획에 안 셈)</option>
        {manual && <option value="auto">자동 분류로 되돌리기</option>}
      </select>
      {error && <span className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{error}</span>}
    </span>
  );
}

/** 계좌 잔액 바로 고치기 */
export function BalanceEditor({ accountId, balance, isDemo }: { accountId: string; balance: number; isDemo: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(balance));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(String(balance));
          setError(null);
          setEditing(true);
        }}
        className="font-semibold tabular-nums underline decoration-zinc-300 decoration-dotted underline-offset-4 dark:decoration-zinc-600"
        aria-label={`잔액 ${won(balance)} 고치기`}
      >
        {won(balance)}
      </button>
    );
  }

  const save = () => {
    const n = Number(value.replace(/[^\d-]/g, ""));
    if (!Number.isInteger(n) || value.trim() === "") {
      setError("숫자만 입력해 주세요");
      return;
    }
    if (isDemo) {
      setError("데모에선 저장 안 돼요");
      return;
    }
    start(async () => {
      const r = await updateAccountBalance({ accountId, balance: n });
      if (r.ok) setEditing(false);
      else setError(r.error);
    });
  };

  return (
    <form
      className="flex flex-col items-end gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-28 rounded-lg bg-zinc-100 px-2 py-1 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-zinc-800"
          aria-label="새 잔액"
        />
        <button type="submit" disabled={pending} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">
          저장
        </button>
        <button type="button" onClick={() => setEditing(false)} className="px-1 text-xs text-zinc-500">
          취소
        </button>
      </div>
      {error && <span className="text-[11px] text-rose-600 dark:text-rose-400">{error}</span>}
    </form>
  );
}

/** 할 일 체크 */
export function TodoCheck({ todoId, done, isDemo, label }: { todoId: string; done: boolean; isDemo: boolean; label: string }) {
  const [pending, start] = useTransition();
  const [optimistic, setOptimistic] = useState(done);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="flex flex-col">
      <input
        type="checkbox"
        aria-label={label}
        checked={optimistic}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setError(null);
          if (isDemo) {
            setError("데모에선 저장 안 돼요");
            return;
          }
          setOptimistic(next);
          start(async () => {
            const r = await setTodoDone(todoId, next);
            if (!r.ok) {
              setOptimistic(!next);
              setError(r.error);
            }
          });
        }}
        className="size-5 accent-emerald-600"
      />
      {error && <span className="mt-1 text-[10px] whitespace-nowrap text-rose-600 dark:text-rose-400">{error}</span>}
    </span>
  );
}

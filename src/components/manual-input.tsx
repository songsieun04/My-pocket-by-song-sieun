"use client";

import { useActionState } from "react";
import { submitManualNotification, type ManualIngestState } from "@/app/actions";
import { won } from "@/lib/format";

const EXAMPLES = [
  "[토스뱅크] 15,000원 결제 CU편의점",
  "카카오뱅크 [출금] 12,500원 스타벅스 잔액 1,234,567원",
  "토스뱅크 체크카드 | 23,000원 결제 | 배달의민족",
];

const DIRECTION_LABEL = { expense: "지출", income: "입금", transfer: "이체" } as const;

export function ManualInput() {
  const [state, action, pending] = useActionState<ManualIngestState, FormData>(submitManualNotification, {
    kind: "idle",
  });

  return (
    <details className="group rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-zinc-500 dark:text-zinc-400">
        <span>🧪 알림 수동 테스트</span>
        <span className="transition-transform group-open:rotate-180" aria-hidden>
          ▾
        </span>
      </summary>

      <form action={action} className="mt-4 flex flex-col gap-3">
        <label htmlFor="manual-text" className="text-xs text-zinc-500 dark:text-zinc-400">
          결제 알림 문구를 그대로 붙여넣어 보세요
        </label>
        <textarea
          id="manual-text"
          name="text"
          required
          rows={3}
          maxLength={1000}
          placeholder={EXAMPLES[0]}
          defaultValue={state.kind === "result" && state.result.status !== "saved" ? state.text : ""}
          key={state.kind === "result" && state.result.status === "saved" ? state.result.transaction.id : "form"}
          className="w-full resize-none rounded-2xl bg-zinc-50 px-4 py-3 text-base ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-zinc-800 dark:ring-zinc-700"
        />

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={(e) => {
                const ta = e.currentTarget.form?.elements.namedItem("text") as HTMLTextAreaElement | null;
                if (ta) ta.value = ex;
              }}
              className="max-w-full truncate rounded-full bg-zinc-100 px-3 py-1 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
            <input type="checkbox" name="dryRun" className="size-4 accent-emerald-600" />
            저장하지 않고 해석만
          </label>
          <button
            type="submit"
            disabled={pending}
            className="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? "해석 중…" : "해석하기"}
          </button>
        </div>
      </form>

      <ResultView state={state} />
    </details>
  );
}

function ResultView({ state }: { state: ManualIngestState }) {
  if (state.kind === "idle") return null;
  if (state.kind === "error") {
    return <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">{state.message}</p>;
  }

  const { result } = state;
  const p = result.parsed;
  const headline = {
    saved: "✅ 저장했어요",
    preview: result.status === "preview" && result.reason === "demo-mode" ? "👀 데모 모드라 저장하지 않았어요" : "👀 해석 결과 (저장 안 함)",
    skipped: "⏭️ 결제 알림이 아니라서 건너뛰었어요",
    duplicate: "♻️ 방금 들어온 알림과 같아서 저장하지 않았어요",
  }[result.status];

  return (
    <div className="mt-4 rounded-2xl bg-zinc-50 px-4 py-3 text-sm dark:bg-zinc-800/60">
      <p className="font-semibold">{headline}</p>
      {p.isTransaction && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-zinc-500 dark:text-zinc-400">금액</dt>
          <dd className="font-semibold tabular-nums">{won(p.amount)}</dd>
          <dt className="text-zinc-500 dark:text-zinc-400">가맹점</dt>
          <dd>{p.merchant ?? "—"}</dd>
          <dt className="text-zinc-500 dark:text-zinc-400">구분</dt>
          <dd>
            {DIRECTION_LABEL[p.direction]} · {p.category}
          </dd>
          <dt className="text-zinc-500 dark:text-zinc-400">은행</dt>
          <dd>{p.bank ?? "—"}</dd>
        </dl>
      )}
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        해석기: {p.parser === "ai" ? "Claude AI" : "규칙 기반 (AI 키 없음 또는 AI 실패)"}
        {p.parseStatus === "needs_review" && " · ⚠️ 확인 필요"}
        {p.note && ` · ${p.note}`}
      </p>
    </div>
  );
}

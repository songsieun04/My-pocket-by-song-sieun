"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { commitImport } from "@/app/assistant/actions";
import type { ImportPreview } from "@/lib/assistant/types";
import { ImportCard, prepareFile, readError, type ImportMsg } from "./assistant";

const ACCEPT = "image/*,application/pdf,.pdf,.csv,text/csv,text/plain";

/**
 * 첫 화면의 파일 넣는 칸: 결제 캡처·영수증·거래내역서(PDF/CSV)를 올리면
 * AI 가 거래를 찾아서 보여주고, 고른 것만 가계부에 반영.
 */
export function FileDrop() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [job, setJob] = useState<ImportMsg | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = job?.state === "reading" || job?.state === "saving";

  async function upload(file: File) {
    setJob({ id: "file", role: "import", fileName: file.name, state: "reading", selected: [] });
    try {
      const prepared = await prepareFile(file);
      const fd = new FormData();
      fd.append("file", prepared, prepared.name);
      const res = await fetch("/api/assistant/import", { method: "POST", body: fd });
      if (!res.ok || res.redirected) throw new Error(await readError(res));
      const preview = (await res.json()) as ImportPreview;
      setJob((j) =>
        j && {
          ...j,
          state: "ready",
          preview,
          selected: preview.items.filter((i) => i.action === "add" || i.action === "cancel").map((i) => i.index),
        },
      );
    } catch (error) {
      setJob((j) => j && { ...j, state: "error", message: (error as Error).message || "파일을 읽지 못했어요" });
    }
  }

  async function save() {
    if (!job?.preview) return;
    const { preview, selected } = job;
    setJob({ ...job, state: "saving", message: undefined });
    const result = await commitImport({
      fileSha: preview.fileSha,
      fileName: preview.fileName,
      items: preview.items.map(({ date, time, amount, direction, isCancellation, merchant, category, bank }) => ({
        date, time, amount, direction, isCancellation, merchant, category, bank,
      })),
      selected,
    }).catch(() => ({ ok: false as const, error: "서버와 연결이 끊겼어요. 다시 해 주세요" }));

    if (!result.ok) {
      setJob((j) => j && { ...j, state: "ready", message: result.error });
      return;
    }
    const parts = [
      result.added && `${result.added}건 추가`,
      result.cancelled && `${result.cancelled}건 취소 처리`,
      result.skipped && `${result.skipped}건은 이미 있어서 건너뜀`,
    ].filter(Boolean);
    setJob((j) => j && { ...j, state: "done", message: `✅ ${parts.join(" · ") || "바뀐 내용이 없어요"}` });
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file && !busy) void upload(file);
        }}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-3xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
          dragging
            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40"
            : "border-zinc-300 bg-white hover:border-emerald-400 dark:border-zinc-700 dark:bg-zinc-900"
        } ${busy ? "pointer-events-none opacity-60" : ""}`}
      >
        <span className="text-2xl" aria-hidden>
          📎
        </span>
        <span className="font-semibold">파일 넣기</span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          결제 캡처 · 영수증 사진 · 거래내역서(PDF/CSV)를 올리면 AI가 읽어서 가계부에 반영해요
        </span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // 같은 파일을 다시 골라도 동작하게
            if (file) void upload(file);
          }}
        />
      </label>
      {job && (
        <ImportCard
          m={job}
          onToggle={(index) =>
            setJob((j) => j && { ...j, selected: j.selected.includes(index) ? j.selected.filter((i) => i !== index) : [...j.selected, index] })
          }
          onSave={() => void save()}
          onDismiss={() => setJob(null)}
        />
      )}
      {job && (job.state === "error" || job.state === "done") && (
        <button type="button" onClick={() => setJob(null)} className="self-center text-xs text-zinc-500 underline underline-offset-2">
          닫기
        </button>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { commitImport } from "@/app/assistant/actions";
import type { PlannedItem } from "@/lib/assistant/import-plan";
import type { ImportPreview } from "@/lib/assistant/types";
import { won } from "@/lib/format";

type TextMsg = { id: string; role: "user" | "assistant"; text: string; streaming?: boolean; error?: boolean };
export type ImportMsg = {
  id: string;
  role: "import";
  fileName: string;
  state: "reading" | "ready" | "saving" | "done" | "error";
  preview?: ImportPreview;
  selected: number[];
  message?: string;
};
type Msg = TextMsg | ImportMsg;

const STORAGE_KEY = "assistant.history.v1";
const MAX_SAVED = 60;
const MAX_TURNS = 20;
const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_IMAGE_SIDE = 1568; // AI 가 읽는 최대 해상도 — 더 크면 줄여서 보냄 (빠르고 용량도 작음)

const SUGGESTIONS = [
  "오늘 얼마 더 쓸 수 있어?",
  "이번 달 어디에 제일 많이 썼어?",
  "지난달이랑 비교해줘",
  "배달 줄이면 한 달에 얼마 아껴?",
];

const KIND_LABEL: Record<string, string> = {
  notification: "결제 알림 캡처",
  receipt: "영수증",
  statement: "거래내역서",
  other: "파일",
};

const uid = () => Math.random().toString(36).slice(2, 10);

/** 화면 대화 → API 대화 (질문·답변이 번갈아 오게, 최근 것만) */
function toApiMessages(msgs: Msg[]): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of msgs) {
    if (m.role === "import" || m.error || !m.text.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${m.text}`;
    else out.push({ role: m.role, content: m.text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  const recent = out.slice(-MAX_TURNS * 2);
  while (recent.length && recent[0].role !== "user") recent.shift();
  return recent;
}

/** **굵게** 만 지원하는 아주 작은 렌더러 (HTML 은 그대로 글자로 보임) */
function RichText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <strong key={i}>{p}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

/** 사진은 줄여서 JPG 로 (아이폰 HEIC 도 Safari 가 열 수 있으면 JPG 로 바뀜) */
export async function prepareFile(file: File): Promise<File> {
  const isImage = file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name);
  if (!isImage) {
    if (file.size > MAX_UPLOAD) throw new Error("파일이 너무 커요 (최대 4MB). 기간을 나눠서 올려 주세요");
    return file;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (!blob) throw new Error("toBlob");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) && file.size <= MAX_UPLOAD) return file;
    throw new Error("이 사진 형식은 열 수 없어요. 스크린샷(PNG/JPG)으로 올려 주세요");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readError(res: Response): Promise<string> {
  if (res.redirected && res.url.includes("/login")) return "로그인이 풀렸어요. 새로고침 후 다시 로그인해 주세요";
  const j = (await res.json().catch(() => null)) as { error?: string } | null;
  return j?.error ?? `오류가 났어요 (${res.status})`;
}

export function Assistant() {
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 대화 기록은 이 기기에만 저장
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as TextMsg[];
      if (Array.isArray(saved)) setMsgs(saved.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string"));
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      const keep = msgs.filter((m): m is TextMsg => m.role !== "import" && !m.streaming && !m.error).slice(-MAX_SAVED);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(keep));
    } catch {}
  }, [msgs, loaded]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  const patch = (id: string, f: (m: Msg) => Msg) => setMsgs((all) => all.map((m) => (m.id === id ? f(m) : m)));

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const userMsg: TextMsg = { id: uid(), role: "user", text: q };
    const botId = uid();
    const history = toApiMessages([...msgs, userMsg]);
    setMsgs((all) => [...all, userMsg, { id: botId, role: "assistant", text: "", streaming: true }]);
    setInput("");
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body || res.redirected) throw new Error(await readError(res));
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        patch(botId, (m) => (m.role === "assistant" ? { ...m, text: m.text + chunk } : m));
      }
      patch(botId, (m) => ({ ...m, streaming: false }));
    } catch (error) {
      const stopped = (error as Error).name === "AbortError";
      patch(botId, (m) =>
        m.role === "assistant"
          ? stopped
            ? { ...m, streaming: false, text: m.text ? `${m.text}\n\n(여기서 멈췄어요)` : "멈췄어요", error: !m.text }
            : { ...m, streaming: false, error: true, text: (error as Error).message || "답을 받지 못했어요" }
          : m,
      );
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function upload(file: File) {
    const hint = input.trim();
    const id = uid();
    setMsgs((all) => [
      ...all,
      { id: uid(), role: "user", text: `📎 ${file.name}${hint ? `\n${hint}` : ""}` },
      { id, role: "import", fileName: file.name, state: "reading", selected: [] },
    ]);
    setInput("");
    setBusy(true);
    try {
      const prepared = await prepareFile(file);
      const fd = new FormData();
      fd.append("file", prepared, prepared.name);
      if (hint) fd.append("hint", hint);
      const res = await fetch("/api/assistant/import", { method: "POST", body: fd });
      if (!res.ok || res.redirected) throw new Error(await readError(res));
      const preview = (await res.json()) as ImportPreview;
      patch(id, (m) => ({
        ...m,
        state: "ready",
        preview,
        selected: preview.items.filter((i) => i.action === "add" || i.action === "cancel").map((i) => i.index),
      }));
    } catch (error) {
      patch(id, (m) => ({ ...m, state: "error", message: (error as Error).message || "파일을 읽지 못했어요" }));
    } finally {
      setBusy(false);
    }
  }

  async function save(m: ImportMsg) {
    if (!m.preview) return;
    patch(m.id, (x) => ({ ...x, state: "saving" }));
    const { preview } = m;
    const result = await commitImport({
      fileSha: preview.fileSha,
      fileName: preview.fileName,
      items: preview.items.map(({ date, time, amount, direction, isCancellation, merchant, category, bank }) => ({
        date, time, amount, direction, isCancellation, merchant, category, bank,
      })),
      selected: m.selected,
    }).catch(() => ({ ok: false as const, error: "서버와 연결이 끊겼어요. 다시 해 주세요" }));

    if (!result.ok) {
      patch(m.id, (x) => ({ ...x, state: "ready", message: result.error }));
      return;
    }
    const parts = [
      result.added && `${result.added}건 추가`,
      result.cancelled && `${result.cancelled}건 취소 처리`,
      result.skipped && `${result.skipped}건은 이미 있어서 건너뜀`,
    ].filter(Boolean);
    const summary = `📎 ${preview.fileName} → ${parts.join(", ") || "바뀐 내용 없음"}`;
    patch(m.id, (x) => ({ ...x, state: "done", message: `✅ ${parts.join(" · ") || "바뀐 내용이 없어요"}` }));
    setMsgs((all) => [...all, { id: uid(), role: "assistant", text: `${summary}했어요. 대시보드에 바로 반영됐어요.` }]);
    router.refresh();
  }

  const toggle = (m: ImportMsg, index: number) =>
    patch(m.id, (x) =>
      x.role === "import"
        ? { ...x, selected: x.selected.includes(index) ? x.selected.filter((i) => i !== index) : [...x.selected, index] }
        : x,
    );

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 space-y-3 pb-4">
        {msgs.length === 0 ? (
          <Welcome onPick={ask} />
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => !busy && setMsgs([])}
              className="text-xs text-zinc-400 underline underline-offset-2"
            >
              대화 지우기
            </button>
          </div>
        )}
        {msgs.map((m) =>
          m.role === "import" ? (
            <ImportCard key={m.id} m={m} onToggle={(i) => toggle(m, i)} onSave={() => save(m)} onDismiss={() => patch(m.id, (x) => ({ ...x, state: "done", message: "반영하지 않았어요" }))} />
          ) : (
            <Bubble key={m.id} m={m} />
          ),
        )}
        <div ref={endRef} className="scroll-mb-24" />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="sticky bottom-0 -mx-4 border-t border-zinc-200 bg-background/95 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-zinc-800"
      >
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            aria-label="파일 올리기 (결제 캡처, 영수증, 거래내역서)"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-xl ring-1 ring-zinc-200 disabled:opacity-50 dark:bg-zinc-900 dark:ring-zinc-700"
          >
            📎
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf,.pdf,.csv,text/csv,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload(f);
            }}
          />
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            maxLength={2000}
            enterKeyHint="send"
            placeholder="무엇이든 물어보세요"
            aria-label="질문 입력"
            className="max-h-32 min-h-11 flex-1 resize-none rounded-3xl bg-white px-4 py-2.5 text-base ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-zinc-900 dark:ring-zinc-700"
          />
          {busy && abortRef.current ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              aria-label="답변 멈추기"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-zinc-700 text-white"
            >
              ■
            </button>
          ) : (
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="보내기"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-600 text-lg font-bold text-white disabled:opacity-40"
            >
              ↑
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="space-y-4 pt-2">
      <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-lg font-semibold">무엇이 궁금하세요?</p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">내 결제 기록을 보고 답해 드려요.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onPick(s)}
              className="rounded-full bg-emerald-50 px-3.5 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-3xl bg-white p-5 text-sm shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10">
        <p className="font-semibold">📎 파일로 한 번에 넣기</p>
        <p className="mt-1 text-zinc-500 dark:text-zinc-400">
          결제 알림 캡처, 영수증 사진, 은행 거래내역서(PDF·CSV)를 올리면 읽어서 보여드려요. 확인하고 누르면 바로 가계부에 들어가요.
          이미 들어온 결제는 알아서 빼요.
        </p>
      </div>
    </div>
  );
}

function Bubble({ m }: { m: TextMsg }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-3xl rounded-br-lg bg-emerald-600 px-4 py-2.5 whitespace-pre-wrap text-white">{m.text}</p>
      </div>
    );
  }
  return (
    <div className="flex">
      <div
        className={`max-w-[92%] rounded-3xl rounded-bl-lg px-4 py-3 leading-relaxed whitespace-pre-wrap shadow-sm ring-1 ${
          m.error
            ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:ring-rose-900"
            : "bg-white ring-black/5 dark:bg-zinc-900 dark:ring-white/10"
        }`}
      >
        {m.text ? <RichText text={m.text} /> : <span className="animate-pulse text-zinc-400">생각하는 중…</span>}
      </div>
    </div>
  );
}

const ACTION_BADGE: Record<PlannedItem["action"], string> = {
  add: "",
  cancel: "text-rose-600 dark:text-rose-400",
  duplicate: "text-zinc-400",
  skip: "text-amber-600 dark:text-amber-400",
};

function badgeText(it: PlannedItem): string {
  if (it.action === "add") return it.direction === "expense" ? "새 지출" : it.direction === "income" ? "새 수입" : "이체 (지출 아님)";
  if (it.action === "cancel" && it.target) {
    const d = new Date(new Date(it.target.occurred_at).getTime() + 9 * 3_600_000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${it.target.merchant ?? "결제"} 취소 처리`;
  }
  return it.reason ?? (it.action === "duplicate" ? "이미 있어요" : "건너뜀");
}

export function ImportCard({
  m,
  onToggle,
  onSave,
  onDismiss,
}: {
  m: ImportMsg;
  onToggle: (index: number) => void;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const card = "rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10";
  if (m.state === "reading") {
    return (
      <div className={card}>
        <p className="animate-pulse text-sm text-zinc-500 dark:text-zinc-400">📄 {m.fileName} 읽는 중… (보통 10~30초)</p>
      </div>
    );
  }
  if (m.state === "error" || !m.preview) {
    return (
      <div className="rounded-3xl bg-rose-50 p-4 text-sm text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:ring-rose-900">
        {m.message ?? "파일을 읽지 못했어요"}
      </div>
    );
  }

  const { preview } = m;
  const actionable = preview.items.filter((i) => i.action === "add" || i.action === "cancel");
  const chosen = m.selected.length;
  const locked = m.state !== "ready";

  let body: ReactNode;
  if (preview.items.length === 0) {
    body = <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">거래를 찾지 못했어요.</p>;
  } else {
    body = (
      <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
        {preview.items.map((it) => {
          const can = it.action === "add" || it.action === "cancel";
          const sign = it.isCancellation || it.direction === "income" ? "+" : it.direction === "transfer" ? "" : "−";
          return (
            <li key={it.index}>
              <label className={`flex items-center gap-3 py-2.5 ${can ? "" : "opacity-60"}`}>
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-emerald-600"
                  checked={m.selected.includes(it.index)}
                  disabled={!can || locked}
                  onChange={() => onToggle(it.index)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{it.merchant ?? "가맹점 미상"}</span>
                  <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">
                    {Number(it.date.slice(5, 7))}/{Number(it.date.slice(8, 10))}
                    {it.time ? ` ${it.time}` : ""} · {it.category} · <span className={ACTION_BADGE[it.action]}>{badgeText(it)}</span>
                  </span>
                </span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    it.direction === "income" && !it.isCancellation ? "text-emerald-600 dark:text-emerald-400" : ""
                  }`}
                >
                  {sign}
                  {won(it.amount)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className={card}>
      <p className="text-sm font-semibold">
        {KIND_LABEL[preview.kind] ?? "파일"}에서 거래 {preview.items.length}건을 찾았어요
      </p>
      {preview.note && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{preview.note}</p>}
      {body}
      {m.state === "done" ? (
        <p className="mt-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          {m.message}{" "}
          {m.message?.startsWith("✅") && (
            <Link href="/" className="underline underline-offset-2">
              대시보드 보기
            </Link>
          )}
        </p>
      ) : actionable.length === 0 ? (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">새로 넣을 거래가 없어요.</p>
          <button type="button" onClick={onDismiss} className="text-sm text-zinc-500 underline underline-offset-2">
            닫기
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {preview.isDemo && <p className="text-xs text-amber-600 dark:text-amber-400">데모 모드라 저장은 안 돼요 (Supabase 연결 후 사용)</p>}
          {m.message && !preview.isDemo && <p className="text-xs text-rose-600 dark:text-rose-400">{m.message}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={chosen === 0 || locked || preview.isDemo}
              className="flex-1 rounded-2xl bg-emerald-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {m.state === "saving" ? "반영하는 중…" : `선택한 ${chosen}건 가계부에 반영`}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              disabled={locked}
              className="rounded-2xl bg-zinc-100 px-4 py-3 text-sm font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              안 할래요
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

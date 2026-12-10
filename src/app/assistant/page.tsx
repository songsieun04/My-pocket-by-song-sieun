import type { Metadata } from "next";
import Link from "next/link";
import { Assistant } from "@/components/assistant";

export const metadata: Metadata = { title: "AI 비서 · AI 가계부" };

// 파일 반영(서버 액션) 최대 실행 시간
export const maxDuration = 60;

export default function AssistantPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="sticky top-0 z-10 -mx-4 mb-3 flex items-center justify-between bg-background/95 px-5 py-3 backdrop-blur">
        <Link href="/" className="text-sm text-zinc-500 dark:text-zinc-400">
          ← 가계부
        </Link>
        <h1 className="text-base font-bold">🤖 AI 비서</h1>
        <span className="w-12" aria-hidden />
      </header>
      <Assistant />
    </main>
  );
}

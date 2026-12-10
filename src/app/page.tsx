import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Dashboard, DashboardSkeleton } from "@/components/dashboard";
import { ManualInput } from "@/components/manual-input";
import { requireSession } from "@/lib/auth/server";
import { getDashboardData } from "@/lib/dashboard";
import { logout } from "./login/actions";

// 이 페이지의 서버 액션(수동 테스트의 AI 해석 등) 최대 실행 시간
export const maxDuration = 60;

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="mb-4 flex items-center justify-between px-1">
        <h1 className="text-xl font-bold">AI 가계부</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/assistant"
            className="rounded-full bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white"
          >
            🤖 AI 비서
          </Link>
          <form action={logout}>
            <button type="submit" className="text-sm text-zinc-500 dark:text-zinc-400">
              로그아웃
            </button>
          </form>
        </div>
      </header>
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardSection />
      </Suspense>
      <div className="mt-4">
        <ManualInput />
      </div>
    </main>
  );
}

async function DashboardSection() {
  await connection(); // 매 요청마다 최신 데이터로 계산 (빌드 시 미리 만들지 않음)
  await requireSession();
  const data = await getDashboardData(new Date());
  return <Dashboard data={data} />;
}

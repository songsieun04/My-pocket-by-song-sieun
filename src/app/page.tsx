import { Suspense } from "react";
import { connection } from "next/server";
import { Dashboard, DashboardSkeleton } from "@/components/dashboard";
import { ManualInput } from "@/components/manual-input";
import { getDashboardData } from "@/lib/dashboard";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="mb-4 px-1">
        <h1 className="text-xl font-bold">AI 가계부</h1>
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
  const data = await getDashboardData(new Date());
  return <Dashboard data={data} />;
}

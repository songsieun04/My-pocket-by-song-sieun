import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "로그인 · AI 가계부" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-12">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-emerald-500 text-3xl font-bold text-white">
          ₩
        </div>
        <h1 className="text-xl font-bold">AI 가계부</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">나만 볼 수 있는 가계부예요</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}

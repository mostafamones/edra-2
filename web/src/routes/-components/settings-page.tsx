import type { ReactNode } from "react";

/** The shell of one management page: its single heading over its sections. */
export function SettingsPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="page-shell min-w-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}

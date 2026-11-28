import { ComingSoon } from "@/components/shared/coming-soon";

import type { PagePlaceholder } from "../manifest";

/** A reserved management page: the heading and its unbuilt sections. */
export function PlaceholderPage({ placeholder }: { placeholder: PagePlaceholder }) {
  return (
    <main className="page-shell min-w-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="text-2xl font-bold tracking-tight">{placeholder.title}</h1>
        {placeholder.sections.map((section) => <ComingSoon key={section.title} title={section.title} actions={section.actions} />)}
      </div>
    </main>
  );
}

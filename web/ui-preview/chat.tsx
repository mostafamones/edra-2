import { ConcernLauncher, ConcernPanelProvider } from "../src/modules/concerns/components/panel";

/** The real staff concerns panel and its header launcher, over the in-memory concerns fixture. */
export function ConcernsExample() {
  return <ConcernPanelProvider>
    <main className="page-shell"><div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Concerns</h1><ConcernLauncher />
    </div></main>
  </ConcernPanelProvider>;
}

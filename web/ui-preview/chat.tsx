import { ConcernLauncher, ConcernPanelProvider } from "../src/modules/concerns/components/panel";
// Pre-warm the lazy panel chunk in the UI-preview Vite dev server so the first test click doesn't wait on cold dep optimization.
import "../src/modules/concerns/components/panel-sheet";

/** The real staff concerns panel and its header launcher, over the in-memory concerns fixture. */
export function ConcernsExample() {
  return <ConcernPanelProvider>
    <main className="page-shell"><div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Concerns</h1><ConcernLauncher />
    </div></main>
  </ConcernPanelProvider>;
}

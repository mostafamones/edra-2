/** A shell-owned model a destination reads on open. */
export type Warmable = Readonly<{ state: Readonly<{ kind: string }>; load: () => Promise<unknown> }>

/**
 * Data read ahead for destinations whose screens have not loaded yet: each model that has never been read starts its
 * first read. This is data only (no screen code), so the inbox and the lesson catalog are as ready as when every tab
 * mounted at launch. A failed read is the model's own state, shown with Retry when its page opens.
 */
export function warmUnread(models: readonly (Warmable | null | undefined)[]): void {
  for (const model of models) {
    if (model?.state.kind === 'idle') model.load().catch(() => {})
  }
}

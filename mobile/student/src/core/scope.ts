/**
 * Ownership tokens for asynchronous work. Cancellation is best effort; correctness comes from checking
 * these after every await, before committing state, navigating or signing out.
 */

/**
 * One signed-in account's lifetime. It ends (sign-out, rejected session or another account) before any
 * state is cleared, so work started under it can no longer commit. `signal` aborts the scope's requests.
 */
export class AccountScope {
  readonly userId: string;
  private readonly controller = new AbortController();

  constructor(userId: string) {
    this.userId = userId;
  }

  get isActive(): boolean {
    return !this.controller.signal.aborted;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  end(): void {
    this.controller.abort();
  }
}

export type RequestTicket = Readonly<{ signal: AbortSignal; isCurrent: () => boolean }>;

/**
 * Newest-request ownership for one load slot. `begin()` supersedes the previous ticket: its signal aborts
 * and `isCurrent()` turns false, so only the latest ticket may commit. `cancel()` does the same without
 * starting a new request (context change, screen closed). A ticket never becomes current again.
 * Still check `isCurrent()` after every await: aborting is best effort and a response may already be read.
 */
export class LatestRequest {
  private current: AbortController | null = null;

  begin(): RequestTicket {
    this.current?.abort();
    const controller = new AbortController();
    this.current = controller;
    return { signal: controller.signal, isCurrent: () => this.current === controller && !controller.signal.aborted };
  }

  cancel(): void {
    this.current?.abort();
    this.current = null;
  }
}

/**
 * Aborts when any input aborts (with that input's reason). Call `dispose()` once the linked work settles:
 * it detaches every listener so long-lived inputs (an account scope) don't accumulate them.
 */
export function linkSignals(...signals: (AbortSignal | undefined)[]): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const sources = signals.filter((s): s is AbortSignal => s !== undefined);
  const listeners: [AbortSignal, () => void][] = [];
  const dispose = () => {
    for (const [source, listener] of listeners.splice(0)) source.removeEventListener("abort", listener);
  };
  for (const source of sources) {
    if (source.aborted) {
      dispose();
      controller.abort(source.reason);
      return { signal: controller.signal, dispose };
    }
    const listener = () => {
      dispose();
      controller.abort(source.reason);
    };
    listeners.push([source, listener]);
    source.addEventListener("abort", listener, { once: true });
  }
  return { signal: controller.signal, dispose };
}

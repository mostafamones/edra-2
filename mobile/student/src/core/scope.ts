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
 * Newest-request ownership for one load slot: only the latest `begin()` may commit. `cancel()` aborts every
 * outstanding request when the owner goes away (context change, screen closed).
 */
export class LatestRequest {
  private generation = 0;
  private controller = new AbortController();

  begin(): RequestTicket {
    this.generation += 1;
    const owner = this.generation;
    const signal = this.controller.signal;
    return { signal, isCurrent: () => owner === this.generation && !signal.aborted };
  }

  cancel(): void {
    this.generation += 1;
    this.controller.abort();
    this.controller = new AbortController();
  }
}

/** Aborts when any input aborts. Returns a disposer that detaches the listeners. */
export function linkSignals(...signals: (AbortSignal | undefined)[]): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const sources = signals.filter((s): s is AbortSignal => s !== undefined);
  const abort = () => controller.abort();
  for (const source of sources) {
    if (source.aborted) {
      controller.abort();
      break;
    }
    source.addEventListener("abort", abort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const source of sources) source.removeEventListener("abort", abort);
    },
  };
}

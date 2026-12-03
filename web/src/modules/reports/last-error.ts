/** The browser's most recent server-function failure, attached to an issue report. */
export type FunctionFailure = { message: string; sealed?: string; at: number };

let last: FunctionFailure | null = null;

export function rememberFunctionError(error: unknown) {
  if (!(error instanceof Error)) return;
  const sealed = (error as { reportDetail?: unknown }).reportDetail;
  last = { message: error.message.slice(0, 500), sealed: typeof sealed === "string" ? sealed : undefined, at: Date.now() };
}

export function lastFunctionError(since: number) {
  return last && last.at >= since ? last : null;
}

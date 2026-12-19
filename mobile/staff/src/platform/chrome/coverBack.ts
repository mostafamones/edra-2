/**
 * Android Back on a full-screen cover: the content's handler goes first (its routes, unsaved-change prompts); only
 * an unhandled Back dismisses, and never while dismissal is disabled or already requested.
 */
export function coverBack({ visible, handler, dismissDisabled, requested }: {
  visible: boolean; handler: (() => boolean) | null; dismissDisabled: boolean; requested: boolean
}): 'ignore' | 'handled' | 'dismiss' {
  if (!visible) return 'ignore'
  if (handler?.()) return 'handled'
  return dismissDisabled || requested ? 'ignore' : 'dismiss'
}

/**
 * The cover's registered Back handlers, newest last: the innermost mounted content answers first, and removing
 * one never drops another's (re-renders and nested content register and unregister in any order).
 */
export class BackHandlers {
  private handlers: (() => boolean)[] = []

  register = (handler: () => boolean) => {
    this.handlers = [...this.handlers, handler]
    return () => { this.handlers = this.handlers.filter((h) => h !== handler) }
  }

  get current(): (() => boolean) | null {
    return this.handlers[this.handlers.length - 1] ?? null
  }
}

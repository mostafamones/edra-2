/**
 * Deferred feature code. `load` wraps a dynamic `import()`: Metro keeps the module out of the startup path, so its
 * factory (and everything only it imports) runs the first time a destination needs it. In a release build the code is
 * still in the single native bundle; in development Metro's lazy bundling fetches it on first use.
 *
 * This is code only. Reading a destination's data ahead of time stays with its models (prefetch), never here.
 */
export type ModuleLoader<T> = Readonly<{
  /** Starts the import once; concurrent callers share it. A failed load can be tried again. */
  load: () => Promise<T>
  /** The module once loaded, so a later render needs no loading state. */
  peek: () => T | undefined
  /** The last failure while nothing is loaded or loading. */
  error: () => unknown
}>

type State<T> =
  | { kind: 'idle' }
  | { kind: 'loading'; promise: Promise<T> }
  | { kind: 'loaded'; value: T }
  | { kind: 'failed'; error: unknown }

export function moduleLoader<T>(load: () => Promise<T>): ModuleLoader<T> {
  let state: State<T> = { kind: 'idle' }
  return {
    load() {
      if (state.kind === 'loaded') return Promise.resolve(state.value)
      if (state.kind === 'loading') return state.promise
      let promise: Promise<T>
      try {
        promise = Promise.resolve(load())
      } catch (error) {
        promise = Promise.reject(error)
      }
      const pending = promise.then(
        (value) => {
          state = { kind: 'loaded', value }
          return value
        },
        (error: unknown) => {
          // Not cached: React.lazy would keep a rejected import forever, here Retry imports again.
          state = { kind: 'failed', error }
          throw error
        },
      )
      state = { kind: 'loading', promise: pending }
      return pending
    },
    peek: () => (state.kind === 'loaded' ? state.value : undefined),
    error: () => (state.kind === 'failed' ? state.error : undefined),
  }
}

/** Loads ahead without surfacing a failure; the destination shows its own retry if it is opened. */
export function preload(loader: ModuleLoader<unknown>): void {
  loader.load().catch(() => {})
}

/**
 * A shell tab's content mounts the first time it is selected and then stays mounted, so starting on Home does not
 * initialize every destination. A new revision (another academy selection) keeps the tabs already opened.
 */
export function openedTabs<K extends string>(previous: ReadonlySet<K>, selected: K): ReadonlySet<K> {
  if (previous.has(selected)) return previous
  return new Set([...previous, selected])
}

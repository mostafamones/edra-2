import { useEffect, useReducer, type ComponentType } from 'react'
import { StyleSheet, View } from 'react-native'
import { Unavailable } from '../features/sessions/screens/parts.tsx'
import { moduleLoader, preload, type ModuleLoader } from './deferred.ts'

export type LazyComponent<P> = ComponentType<P> & Readonly<{
  /** Loads the code ahead (no rendering, no data); failures stay silent until the screen is opened. */
  preload: () => void
}>

/**
 * A screen whose module loads the first time it renders. Once loaded it renders synchronously, with no fallback frame,
 * so returning to a destination is unchanged. While the code loads the space stays empty (the screen draws its own
 * data skeleton as soon as it mounts); a failed load offers Retry instead of a crash.
 *
 * The props and the screen's own loading/error states pass through unchanged. Unlike `React.lazy`, a failed import
 * is not cached, and no Suspense boundary is needed above native stacks and tabs.
 */
export function lazyScreen<M, P extends object>(
  loader: ModuleLoader<M>,
  pick: (module: M) => ComponentType<P>,
  /** `inline`: a control inside another layout (a title-row button) draws nothing until its code is ready. */
  options: Readonly<{ inline?: boolean }> = {},
): LazyComponent<P> {
  function Deferred(props: P) {
    const [, rerender] = useReducer((n: number) => n + 1, 0)
    const loaded = loader.peek()
    const failed = !loaded && loader.error() !== undefined
    useEffect(() => {
      if (loaded || failed) return
      let live = true
      loader.load().then(() => live && rerender(), () => live && rerender())
      return () => { live = false }
    }, [loaded, failed])
    if (loaded) {
      const Screen = pick(loaded)
      return <Screen {...props} />
    }
    if (options.inline) return null
    if (failed) {
      return (
        <Unavailable title="Couldn't open this page" action="Retry"
          onAction={() => void loader.load().then(rerender, rerender)} />
      )
    }
    return <View style={styles.fill} accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} />
  }
  return Object.assign(Deferred, { preload: () => preload(loader) })
}

/** One loader per module, shared by every screen it exports. */
export const lazyModule = moduleLoader

const styles = StyleSheet.create({ fill: { flex: 1 } })

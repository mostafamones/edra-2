import { requireOptionalNativeModule } from 'expo-modules-core'

type Native = {
  isSupported(): boolean
  start(maxSeconds: number): Promise<string>
  level(): number
  elapsed(): number
  reachedLimit(): boolean
  stop(): Promise<{ uri: string; bytes: number } | null>
  discard(): Promise<void>
}

/**
 * Android 10+: Opus-in-Ogg voice recording into the app cache (the server accepts Opus in WebM or Ogg only). Null on
 * iOS and in builds without the module: the composer then offers no microphone.
 */
export const EdraVoice: Native | null = (() => {
  const native = requireOptionalNativeModule<Native>('EdraVoice')
  return native && native.isSupported() ? native : null
})()

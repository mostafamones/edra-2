import { requireOptionalNativeModule } from 'expo-modules-core'

type Native = {
  isSupported(): boolean
  start(maxSeconds: number): Promise<string>
  level(): number
  elapsed(): number
  reachedLimit(): boolean
  stop(): Promise<{ uri: string; bytes: number } | null>
  discard(): Promise<void>
  /** iOS: a playable PCM copy (`<file>.caf`) of an Ogg or WebM Opus note, which AVPlayer can't play itself. */
  playable?(uri: string): Promise<{ uri: string; seconds?: number }>
}

/**
 * Opus voice notes in the formats the server accepts (Ogg or WebM Opus): recording Ogg Opus into the app cache on
 * Android 10+ (MediaRecorder) and iOS (AVAudioEngine with the system Opus encoder), and on iOS a decoded copy for
 * playback. Null in builds without the module: the composer then offers no microphone.
 */
export const EdraVoice: Native | null = (() => {
  const native = requireOptionalNativeModule<Native>('EdraVoice')
  return native && native.isSupported() ? native : null
})()

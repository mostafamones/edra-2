// Playback wrappers with no native dependency (unit-tested in node).

/** Voice playback over expo-audio: one player per note, fed a private local file. */
export type VoicePlayer = {
  play(): void
  pause(): void
  seek(seconds: number): void
  setRate(rate: number): void
  remove(): void
  onStatus(listener: (status: { playing: boolean; currentTime: number; duration: number; finished: boolean }) => void): () => void
}

/**
 * A player whose source is still being prepared. Calls made meanwhile apply once it is ready (the latest play or
 * pause, seek and rate); if it is removed first, nothing plays. A note that can't be decoded reports a stopped
 * status, so the control returns to Play.
 */
export function deferredPlayer(source: Promise<string>, make: (uri: string) => VoicePlayer): VoicePlayer {
  let ready: VoicePlayer | null = null
  let removed = false
  let wantPlay = false
  let seekTo: number | null = null
  let rate: number | null = null
  const listeners = new Set<Parameters<VoicePlayer['onStatus']>[0]>()
  const detach: (() => void)[] = []
  source.then((uri) => {
    if (removed) return
    const player = make(uri)
    ready = player
    for (const listener of listeners) detach.push(player.onStatus(listener))
    if (rate !== null) player.setRate(rate)
    if (seekTo !== null) player.seek(seekTo)
    if (wantPlay) player.play()
  }, () => {
    if (removed) return
    for (const listener of listeners) listener({ playing: false, currentTime: 0, duration: 0, finished: false })
  })
  return {
    play: () => (ready ? ready.play() : void (wantPlay = true)),
    pause: () => (ready ? ready.pause() : void (wantPlay = false)),
    seek: (seconds) => (ready ? ready.seek(seconds) : void (seekTo = seconds)),
    setRate: (value) => (ready ? ready.setRate(value) : void (rate = value)),
    remove: () => {
      removed = true
      for (const off of detach) off()
      ready?.remove()
    },
    onStatus(listener) {
      listeners.add(listener)
      const off = ready?.onStatus(listener)
      if (off) detach.push(off)
      return () => {
        listeners.delete(listener)
        off?.()
      }
    },
  }
}


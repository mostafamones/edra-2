import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, StyleSheet, View } from 'react-native'
import { InlineBone, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { createVoicePlayer, mediaAvailable, openFile, type VoicePlayer } from '../../platform/services/media.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Attachment } from './api.ts'
import { formatBytes, formatDuration } from './present.ts'

/** Voice playback shared by a conversation: one active note, and each note's own speed. */
export type Playback = Readonly<{
  active: string | null
  setActive: (id: string | null) => void
  rate: (id: string) => number
  cycleRate: (id: string) => void
}>

const BARS = 36

/**
 * Decorative bar heights for a received note (the API has no waveform), stable per attachment; a recorded preview
 * passes its measured input levels instead.
 */
export function waveform(seed: string, levels?: readonly number[]): number[] {
  if (levels?.length) {
    return Array.from({ length: BARS }, (_, k) => {
      const from = Math.floor((k * levels.length) / BARS)
      const to = Math.max(from + 1, Math.floor(((k + 1) * levels.length) / BARS))
      const peak = Math.max(...levels.slice(from, to))
      return 3 + Math.round(Math.min(1, Math.sqrt(peak) * 1.4) * 12)
    })
  }
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return Array.from({ length: BARS }, (_, k) => 3 + Math.round(Math.abs(Math.cos(k * 0.75 + (h % 97)) * Math.sin(1 + k * 0.4 + (h % 13))) * 12))
}

const kindLabel = (a: Pick<Attachment, 'contentType' | 'name'>) =>
  a.contentType.startsWith('image/') ? 'Image' : a.contentType === 'application/pdf' || /\.pdf$/i.test(a.name) ? 'PDF' : 'File'

/** chat.html file chip: type icon, name, kind and size; opens the file (images in the app). */
export function AttachmentRow({ attachment: a, onOpen }: { attachment: Attachment; onOpen: () => Promise<void> }) {
  const theme = useTheme()
  const [busy, setBusy] = useState(false)
  const openable = mediaAvailable.open()
  const kind = kindLabel(a)
  const content = (
    <>
      {busy ? <InlineBone width={24} height={24} radius={6} label={`Opening ${a.name}`} style={styles.fileIcon} /> : <FeatureIcon name={kind === 'Image' ? 'image-01' : 'file-02'} size={24} color={kind === 'Image' ? theme.accentText : theme.danger} />}
      <View style={styles.flex}>
        <Text variant="callout" numberOfLines={1}>{a.name}</Text>
        <Text variant="caption" color={theme.muted}>{`${kind} · ${formatBytes(a.bytes)}`}</Text>
      </View>
    </>
  )
  if (!openable) return <View style={[styles.file, { backgroundColor: theme.dark ? theme.fill : theme.card }]} accessible accessibilityLabel={`${a.name}, ${kind}, ${formatBytes(a.bytes)}`}>{content}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${a.name}, ${kind}, ${formatBytes(a.bytes)}`} disabled={busy}
      onPress={async () => { setBusy(true); try { await onOpen() } finally { setBusy(false) } }}
      style={({ pressed }) => [styles.file, { backgroundColor: theme.dark ? theme.fill : theme.card, opacity: pressed ? 0.7 : 1 }]}>
      {content}
    </Pressable>
  )
}

/**
 * chat.html voice note: a muted filled play glyph, a wide low waveform that fills with progress, and a fixed-width
 * speed control kept per note; duration (or position while playing) and the time sit under the waveform.
 */
export function VoiceNote({ id, durationSeconds, time, playback, load, release, levels, width, messageActions }: {
  messageActions?: { label: string; onHold: () => void }
  id: string; durationSeconds: number | null; time: string | null; playback: Playback
  load: (signal: AbortSignal) => Promise<{ uri: string } | { error: string }>
  /** Deletes the downloaded copy when the note unmounts (closed, scrolled away with the screen, access lost). */
  release?: (uri: string) => void
  levels?: readonly number[]; width?: number
}) {
  const theme = useTheme()
  const player = useRef<VoicePlayer | null>(null)
  const controller = useRef<AbortController | null>(null)
  const [state, setState] = useState<{ playing: boolean; position: number; loading: boolean; error: string | null }>({ playing: false, position: 0, loading: false, error: null })
  const rate = playback.rate(id)
  const duration = durationSeconds ?? 0
  const preview = levels !== undefined
  const available = mediaAvailable.playback()
  const bars = waveform(id, levels)
  const [waveWidth, setWaveWidth] = useState(0)

  const source = useRef<string | null>(null)
  const alive = useRef(true)
  useEffect(() => () => {
    alive.current = false
    controller.current?.abort()
    player.current?.remove()
    player.current = null
    if (source.current) release?.(source.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => player.current?.setRate(rate), [rate])
  // Another note started: this one pauses where it is.
  useEffect(() => {
    if (playback.active !== id && state.playing) player.current?.pause()
  }, [playback.active, id, state.playing])

  const toggle = async () => {
    if (controller.current || !alive.current) return
    if (state.playing) return player.current?.pause()
    playback.setActive(id)
    if (!player.current) {
      setState((s) => ({ ...s, loading: true, error: null }))
      controller.current = new AbortController()
      const result = await load(controller.current.signal).finally(() => { controller.current = null })
      // Unmounted (or access ended) while downloading: nothing plays, and the copy is not kept.
      if (!alive.current) return void ('uri' in result && release?.(result.uri))
      if ('error' in result) return setState((s) => ({ ...s, loading: false, error: result.error || null }))
      source.current = result.uri
      const p = createVoicePlayer(result.uri)
      p.onStatus(({ playing, currentTime, finished }) => {
        if (!alive.current) return
        if (finished) {
          p.pause()
          p.seek(0)
          setState((s) => ({ ...s, playing: false, position: 0 }))
          return
        }
        setState((s) => ({ ...s, playing, position: currentTime }))
      })
      p.setRate(playback.rate(id))
      player.current = p
      setState((s) => ({ ...s, loading: false }))
    }
    player.current.play()
  }
  const durationLabel = <Text variant="caption" color={theme.muted} style={[styles.tabular, styles.small]}>{formatDuration(state.playing || state.position > 0 ? state.position : duration)}</Text>
  const progress = duration > 0 ? Math.min(1, state.position / duration) : 0
  const seek = (x: number) => {
    if (!player.current || !waveWidth || !duration) return
    player.current.seek(Math.max(0, Math.min(1, x / waveWidth)) * duration)
  }

  return (
    // Stretched to fill the composer's preview bar: the line sits in its middle, not at the top.
    <View style={width ? { width } : [styles.flex, styles.centered]}>
      <View style={styles.voiceLine}>
        {available ? (
          <Pressable accessibilityRole="button" accessibilityLabel={state.playing ? 'Pause voice note' : 'Play voice note'} hitSlop={8}
            disabled={state.loading} onPress={() => void toggle()} style={styles.play}>
            {state.loading ? <InlineBone width={18} height={18} radius={9} label="Loading voice note" /> : <FeatureIcon name={state.playing ? 'pause' : 'play'} size={state.playing ? 20 : 22} color={state.playing ? theme.text : theme.muted} />}
          </Pressable>
        ) : <View style={styles.play} accessible accessibilityLabel="Voice playback unavailable" accessibilityState={{ disabled: true }}><FeatureIcon name="play" size={22} color={theme.muted} /></View>}
        {preview && durationLabel}
        <Pressable style={styles.wave} accessible={available && !!player.current && duration > 0}
          accessibilityRole="adjustable" accessibilityLabel="Voice note position"
          accessibilityValue={{ text: `${formatDuration(state.position)} of ${formatDuration(duration)}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            const step = Math.min(5, duration / 10)
            player.current?.seek(Math.max(0, Math.min(duration, state.position + (nativeEvent.actionName === 'increment' ? step : -step))))
          }} onLayout={(e) => setWaveWidth(e.nativeEvent.layout.width)} onPress={(e) => seek(e.nativeEvent.locationX)}>
          {bars.map((h, k) => (
            <View key={k} style={[styles.bar, { height: h, backgroundColor: k < Math.round(progress * BARS) && (state.playing || state.position > 0) ? theme.accentText : theme.muted }]} />
          ))}
        </Pressable>
        {available && (
          <Pressable accessibilityRole="button" accessibilityLabel={`Playback speed ${rate} times`} hitSlop={6} onPress={() => playback.cycleRate(id)}
            style={[styles.speed, { backgroundColor: theme.dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.07)' }]}>
            <Text variant="caption" style={styles.tabular}>{`${rate}×`}</Text>
          </Pressable>
        )}
      </View>
      {!preview && <View accessible={!!messageActions} accessibilityLabel={messageActions?.label}
        accessibilityActions={[{ name: 'activate', label: 'Reactions and actions' }]} onAccessibilityAction={messageActions?.onHold}
        accessibilityHint="Activate for reactions and actions" style={[styles.voiceMeta, !available && styles.voiceMetaWide]}>
        {durationLabel}
        {time && <Text variant="caption" color={theme.muted} style={[styles.tabular, styles.small]}>{time}</Text>}
      </View>}
      {state.error && <Text variant="caption" color={theme.danger}>{state.error}</Text>}
    </View>
  )
}

/** A downloaded photo in the app, with the system sheet to open or save it elsewhere. */
export function ImageViewer({ uri, attachment, platform, onClose, onNotice, onRelease }: {
  uri: string; attachment: Attachment; platform: Pick<SessionsPlatform, 'Header'>; onClose: () => void; onNotice: (text: string) => void
  /** The viewer closed or unmounted (dismissed, access lost): its downloaded copy is deleted. */
  onRelease: () => void
}) {
  const theme = useTheme()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onRelease, [])
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={attachment.name} leading={{ title: 'Close', role: 'cancel', onPress: onClose }}
        trailing={mediaAvailable.open() ? { title: 'Share', icon: 'hugeicons-share-08', onPress: () => void openFile(uri, attachment).catch(() => onNotice("Couldn't open the attachment.")) } : undefined} />
      <Image source={{ uri }} resizeMode="contain" style={styles.image} accessible accessibilityLabel={attachment.name} />
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  centered: { justifyContent: 'center' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 5, minWidth: 200 },
  fileIcon: { width: 24 },
  voiceLine: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30 },
  play: { width: 27, height: 28, alignItems: 'center', justifyContent: 'center' },
  wave: { flex: 1, height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { width: 2, borderRadius: 2 },
  speed: { width: 44, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  small: { fontSize: 11, lineHeight: 13 },
  voiceMeta: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 33, marginRight: 50, marginTop: 1 },
  voiceMetaWide: { marginRight: 0 },
  image: { flex: 1, margin: 12 },
})

// Concern media on the device: picking photos and documents, recording voice notes, raw uploads to signed URLs,
// authorized downloads into a private cache folder, opening files and playing voice notes. Every native module is
// optional: a build without one offers no control for it (no dead buttons). Temporary copies live under the app
// cache and are deleted after sending, discarding, or when a conversation closes.
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Platform } from 'react-native'
import { EdraVoice } from '../../../modules/edra-voice'
import type { ApiClient } from '../../core/api.ts'
import type { Attachment } from '../../features/concerns/api.ts'
import type { ConcernMedia, LocalFile } from '../../features/concerns/models.ts'

const has = (name: string) => !!requireOptionalNativeModule(name)

export const mediaAvailable = {
  photos: () => has('ExponentImagePicker') && has('FileSystem'),
  documents: () => has('ExpoDocumentPicker') && has('FileSystem'),
  voice: () => !!EdraVoice && has('ExpoAudio') && has('FileSystem'),
  // Voice notes are Opus (WebM/Ogg); Android plays them, iOS's AVPlayer does not, so iOS shows no play control yet.
  playback: () => Platform.OS === 'android' && has('ExpoAudio') && has('FileSystem'),
  open: () => has('ExpoSharing') && has('FileSystem'),
}

const fs = () => require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')

/** Private cache folder for downloaded attachments (never the shared Downloads folder). */
const folder = () => `${fs().cacheDirectory}concern-media/`

const temporary = (uri: string) => !!fs().cacheDirectory && uri.startsWith(fs().cacheDirectory!)

export async function pickPhoto(): Promise<LocalFile | null> {
  const picker = require('expo-image-picker') as typeof import('expo-image-picker')
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1, exif: false,
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  const bytes = asset.fileSize ?? (await size(asset.uri))
  const name = asset.fileName ?? `Photo.${(asset.mimeType ?? 'image/jpeg').split('/')[1] ?? 'jpg'}`
  return { uri: asset.uri, name, mimeType: asset.mimeType ?? null, bytes, kind: 'file', durationSeconds: null, temporary: temporary(asset.uri) }
}

export async function pickDocument(): Promise<LocalFile | null> {
  const picker = require('expo-document-picker') as typeof import('expo-document-picker')
  const result = await picker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  const bytes = asset.size ?? (await size(asset.uri))
  return { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? null, bytes, kind: 'file', durationSeconds: null, temporary: true }
}

async function size(uri: string): Promise<number> {
  const info = await fs().getInfoAsync(uri)
  return info.exists ? info.size : 0
}

export type MicAccess = 'granted' | 'denied' | 'blocked'

/** Microphone permission; `blocked` means the system won't ask again (recovery is in Settings). */
export async function microphoneAccess(): Promise<MicAccess> {
  const audio = require('expo-audio') as typeof import('expo-audio')
  const current = await audio.getRecordingPermissionsAsync()
  if (current.granted) return 'granted'
  if (!current.canAskAgain) return 'blocked'
  const asked = await audio.requestRecordingPermissionsAsync()
  return asked.granted ? 'granted' : asked.canAskAgain ? 'denied' : 'blocked'
}

/** One voice recording at a time, with input levels sampled for the preview's waveform. */
export class VoiceRecording {
  levels: number[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private onTick: (seconds: number, level: number) => void

  constructor(onTick: (seconds: number, level: number) => void) {
    this.onTick = onTick
  }

  async start(maxSeconds: number): Promise<void> {
    if (!EdraVoice) throw new Error('unavailable')
    const audio = require('expo-audio') as typeof import('expo-audio')
    await audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    await EdraVoice.start(maxSeconds)
    this.levels = []
    this.timer = setInterval(() => {
      const level = EdraVoice!.level()
      const seconds = EdraVoice!.elapsed()
      this.levels.push(level)
      this.onTick(seconds, level)
    }, 100)
  }

  /** The finished note, or null when nothing usable was recorded. */
  async stop(): Promise<LocalFile | null> {
    this.clear()
    const seconds = EdraVoice?.elapsed() ?? 0
    const result = await EdraVoice?.stop()
    void setAudioPlayback()
    if (!result) return null
    return { uri: result.uri, name: 'Voice note.ogg', mimeType: 'audio/ogg', bytes: result.bytes, kind: 'voice', durationSeconds: Math.round(seconds * 10) / 10, temporary: true }
  }

  async discard(): Promise<void> {
    this.clear()
    await EdraVoice?.discard()
    void setAudioPlayback()
  }

  private clear() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}

async function setAudioPlayback() {
  try {
    const audio = require('expo-audio') as typeof import('expo-audio')
    await audio.setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
  } catch {}
}

/** Voice playback over expo-audio: one player per note, fed a private local file. */
export type VoicePlayer = {
  play(): void
  pause(): void
  seek(seconds: number): void
  setRate(rate: number): void
  remove(): void
  onStatus(listener: (status: { playing: boolean; currentTime: number; duration: number; finished: boolean }) => void): () => void
}

export function createVoicePlayer(uri: string): VoicePlayer {
  const audio = require('expo-audio') as typeof import('expo-audio')
  const player = audio.createAudioPlayer({ uri }, { updateInterval: 100 })
  return {
    play: () => player.play(),
    pause: () => player.pause(),
    seek: (seconds) => void player.seekTo(seconds),
    setRate: (rate) => player.setPlaybackRate(rate, 'high'),
    remove: () => player.remove(),
    onStatus(listener) {
      const sub = player.addListener('playbackStatusUpdate', (s) => listener({ playing: s.playing, currentTime: s.currentTime, duration: s.duration, finished: s.didJustFinish }))
      return () => sub.remove()
    },
  }
}

/** Opens a downloaded file with the system share/open sheet. */
export async function openFile(uri: string, attachment: Pick<Attachment, 'name' | 'contentType'>): Promise<void> {
  const sharing = require('expo-sharing') as typeof import('expo-sharing')
  await sharing.shareAsync(uri, { mimeType: attachment.contentType, dialogTitle: attachment.name })
}

/** Deletes cached downloads (a conversation closed, or the app started). */
export function clearDownloads() {
  if (!has('FileSystem')) return
  void fs().deleteAsync(folder(), { idempotent: true }).catch(() => {})
}

/** The concerns transfer adapter over the API client's bearer. */
export function concernMedia(client: Pick<ApiClient, 'transfer'>): ConcernMedia | null {
  if (!has('FileSystem')) return null
  return {
    async upload(url, file, signal) {
      const { uploadAsync, FileSystemUploadType } = fs()
      if (signal.aborted) throw new Error('cancelled')
      const result = await uploadAsync(url, file.uri, {
        httpMethod: 'PUT', uploadType: FileSystemUploadType.BINARY_CONTENT,
        headers: { 'x-upsert': 'false', 'Content-Type': file.mimeType ?? 'application/octet-stream' },
      })
      // 409: the bytes already arrived on an earlier attempt.
      if (result.status === 409 || (result.status >= 200 && result.status < 300)) return
      throw new Error(`upload ${result.status}`)
    },
    async download(path, attachment, signal) {
      const { downloadAsync, makeDirectoryAsync, getInfoAsync } = fs()
      await makeDirectoryAsync(folder(), { intermediates: true }).catch(() => {})
      const ext = /\.[A-Za-z0-9]{1,8}$/.exec(attachment.name)?.[0] ?? ''
      const target = `${folder()}${attachment.id}${ext}`
      if ((await getInfoAsync(target)).exists) return target
      const { deleteAsync } = fs()
      try {
        await client.transfer(`${path}?download=1`, async (url, headers) => {
          const { status } = await downloadAsync(url, target, { headers })
          // A refused download leaves the error response in the file.
          if (status < 200 || status >= 300) await deleteAsync(target, { idempotent: true })
          return status
        }, signal)
      } catch (error) {
        await deleteAsync(target, { idempotent: true }).catch(() => {})
        throw error
      }
      return target
    },
    release(file) {
      if (!file.temporary) return
      void fs().deleteAsync(file.uri, { idempotent: true }).catch(() => {})
    },
  }
}

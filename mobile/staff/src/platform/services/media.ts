// Concern media on the device: picking photos and documents, recording voice notes, raw uploads to signed URLs,
// authorized downloads into a private cache folder, opening files and playing voice notes. Every native module is
// optional: a build without one offers no control for it (no dead buttons). Temporary copies live under the app
// cache and are deleted after sending, discarding, or when a conversation closes.
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Platform } from 'react-native'
import { EdraVoice } from '../../../modules/edra-voice'
import { deferredPlayer, type VoicePlayer } from './deferredPlayer.ts'
import type { ApiClient } from '../../core/api.ts'
import type { Attachment } from '../../features/concerns/api.ts'
import type { ConcernMedia, LocalFile } from '../../features/concerns/models.ts'
import type { VideoTransfer, VideoUpload } from '../../features/learning/models.ts'
import { documentStored, sendVideo, TusRefused, type TusIO, type TusResponse } from './tus.ts'

const has = (name: string) => !!requireOptionalNativeModule(name)

export const mediaAvailable = {
  photos: () => has('ExponentImagePicker') && has('FileSystem'),
  documents: () => has('ExpoDocumentPicker') && has('FileSystem'),
  voice: () => !!EdraVoice && has('ExpoAudio') && has('FileSystem'),
  // Voice notes are Opus (WebM/Ogg): Android plays them directly; iOS plays a decoded copy made by the voice module.
  playback: () => has('ExpoAudio') && has('FileSystem') && (Platform.OS === 'android' || !!EdraVoice?.playable),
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

/** One video from the library for a lesson explanation (the original file, not re-encoded; the provider transcodes). */
export async function pickVideo(): Promise<LocalFile | null> {
  const picker = require('expo-image-picker') as typeof import('expo-image-picker')
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['videos'], allowsMultipleSelection: false, allowsEditing: false,
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Current,
  })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  const bytes = asset.fileSize ?? (await size(asset.uri))
  const mimeType = asset.mimeType ?? 'video/mp4'
  const name = asset.fileName ?? `Video.${mimeType.split('/')[1] ?? 'mp4'}`
  return { uri: asset.uri, name, mimeType, bytes, kind: 'file', durationSeconds: asset.duration ? asset.duration / 1000 : null, temporary: temporary(asset.uri) }
}

export async function pickDocument(options: { types?: string[] } = {}): Promise<LocalFile | null> {
  const picker = require('expo-document-picker') as typeof import('expo-document-picker')
  const result = await picker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false, ...(options.types ? { type: options.types } : {}) })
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
  private onTick: (seconds: number, level: number, atLimit: boolean) => void
  private max = 0

  /** `atLimit`: stop now (half a second before the native maximum, or the recorder already stopped itself). */
  constructor(onTick: (seconds: number, level: number, atLimit: boolean) => void) {
    this.onTick = onTick
  }

  async start(maxSeconds: number): Promise<void> {
    if (!EdraVoice) throw new Error('unavailable')
    const audio = require('expo-audio') as typeof import('expo-audio')
    await audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    try {
      await EdraVoice.start(maxSeconds)
    } catch (error) {
      await setAudioPlayback()
      throw error
    }
    this.max = maxSeconds
    this.levels = []
    this.timer = setInterval(() => {
      const level = EdraVoice!.level()
      const seconds = EdraVoice!.elapsed()
      this.levels.push(level)
      this.onTick(seconds, level, seconds >= maxSeconds - 0.5 || EdraVoice!.reachedLimit())
    }, 100)
  }

  /** The finished note, or null when nothing usable was recorded. */
  async stop(): Promise<LocalFile | null> {
    this.clear()
    const seconds = EdraVoice?.elapsed() ?? 0
    const result = await EdraVoice?.stop()
    void setAudioPlayback()
    if (!result) return null
    return { uri: result.uri, name: 'Voice note.ogg', mimeType: 'audio/ogg', bytes: result.bytes, kind: 'voice', durationSeconds: Math.min(this.max, Math.round(seconds * 10) / 10), temporary: true }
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

export type { VoicePlayer } from './deferredPlayer.ts'

export function createVoicePlayer(uri: string): VoicePlayer {
  // iOS can't play Ogg/WebM Opus: the note is decoded to a private PCM copy first (beside it, deleted with it).
  // A file that isn't Ogg/WebM Opus (a bundled sample, say) is played as it is.
  if (Platform.OS === 'ios' && EdraVoice?.playable) return deferredPlayer(EdraVoice.playable(uri).then((copy) => copy.uri, () => uri), audioPlayer)
  return audioPlayer(uri)
}

function audioPlayer(uri: string): VoicePlayer {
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

/** Bumped whenever downloads are wiped: a download that finishes later deletes its file instead of keeping it. */
let downloadEpoch = 0

/** Deletes every downloaded attachment (account or academy change). In-flight downloads discard their result. */
export function clearDownloads() {
  downloadEpoch++
  if (!has('FileSystem')) return
  void fs().deleteAsync(folder(), { idempotent: true }).catch(() => {})
}

let orphansCleaned = false

/**
 * Once per app process: removes files a crash or kill left behind (downloads, unsent recordings, picker copies).
 * Only Concerns uses these folders.
 */
function cleanOrphans() {
  if (orphansCleaned) return
  orphansCleaned = true
  const cache = fs().cacheDirectory
  if (!cache) return
  for (const dir of ['concern-media/', 'voice-notes/', 'DocumentPicker/', 'ImagePicker/']) {
    void fs().deleteAsync(`${cache}${dir}`, { idempotent: true }).catch(() => {})
  }
}

const random = () => Math.random().toString(36).slice(2, 10)

/**
 * PUTs a device file's bytes to a one-time signed URL (`x-upsert: false`), cancellable. A 409 means the bytes already
 * arrived on an earlier attempt. The URL is a credential: it is never logged.
 */
export function uploadFile(url: string, file: Pick<LocalFile, 'uri' | 'mimeType'>, signal: AbortSignal): Promise<void> {
  return putFile(url, file, signal, { 'x-upsert': 'false', 'Content-Type': file.mimeType ?? 'application/octet-stream' })
}

/**
 * Sends a video to Bunny Stream over resumable TUS 1.0 in 50 MB chunks (see tus.ts) with the server's presigned
 * headers (credentials, never logged). Creation and offset requests omit cookies and don't follow redirects. Each
 * chunk is streamed from disk by the native upload task; the video is never read into JS memory.
 */
export function uploadVideo(target: VideoUpload, file: Pick<LocalFile, 'uri' | 'mimeType' | 'bytes'>, signal: AbortSignal, transfer: VideoTransfer): Promise<void> {
  return sendVideo(target, file, signal, transfer, tusIO)
}

const headerReader = (headers: Record<string, string>) => {
  const lower = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))
  return (name: string) => lower.get(name.toLowerCase()) ?? null
}

/** Copies are made in 1 MB steps, so at most that much of the video is in JS memory at once. */
const COPY_STEP = 1024 * 1024
const chunkFolder = () => {
  const { Directory, Paths } = require('expo-file-system') as typeof import('expo-file-system')
  return new Directory(Paths.cache, 'tus-chunks')
}

/**
 * Writes bytes `[start, start + length)` of `uri` to a private cache file (expo-file-system can only upload whole
 * files). Deleted by the caller after the PATCH; a crash leaves it for the next launch's cleanup.
 */
async function copyRange(uri: string, start: number, length: number, signal: AbortSignal) {
  const { File, FileMode } = require('expo-file-system') as typeof import('expo-file-system')
  const folder = chunkFolder()
  folder.create({ idempotent: true, intermediates: true })
  const chunk = new File(folder, `${random()}${random()}.part`)
  chunk.create({ overwrite: true })
  let source: ReturnType<typeof chunk.open> | null = null
  let target: ReturnType<typeof chunk.open> | null = null
  try {
    source = new File(uri).open(FileMode.ReadOnly)
    target = chunk.open(FileMode.WriteOnly)
    source.offset = start
    let left = length
    while (left > 0) {
      if (signal.aborted) throw new Error('cancelled')
      const bytes = await source.readBytes(Math.min(COPY_STEP, left))
      // The file is shorter than when it was chosen: the provider would get a different video.
      if (bytes.length === 0) throw new TusRefused('file')
      await target.writeBytes(bytes)
      left -= bytes.length
    }
    return chunk
  } catch (error) {
    try { chunk.delete() } catch {}
    throw error
  } finally {
    source?.close()
    target?.close()
  }
}

const tusIO: TusIO = {
  async request(url, { method, headers, signal }) {
    const { fetch } = require('expo/fetch') as typeof import('expo/fetch')
    const response = await fetch(url, { method, headers, signal, credentials: 'omit', redirect: 'manual' })
    return { status: response.status, header: (name) => response.headers.get(name), url: response.url }
  },
  async sendChunk(url, file, start, length, headers, signal) {
    const { File, UploadType } = require('expo-file-system') as typeof import('expo-file-system')
    if (signal.aborted) throw new Error('cancelled')
    // A video that fits in one chunk is sent as it is; otherwise its range is copied first.
    const chunk = start === 0 && length === file.bytes ? null : await copyRange(file.uri, start, length, signal)
    const task = (chunk ?? new File(file.uri)).createUploadTask(url, { httpMethod: 'PATCH', uploadType: UploadType.BINARY_CONTENT, headers, signal })
    try {
      const result = await task.uploadAsync()
      if (signal.aborted) throw new Error('cancelled')
      return { status: result.status, header: headerReader(result.headers ?? {}) } satisfies TusResponse
    } finally {
      try { task.release() } catch {}
      if (chunk) try { chunk.delete() } catch {}
    }
  },
  wait: (ms, signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new Error('cancelled'))
    const done = () => {
      signal.removeEventListener('abort', stop)
      resolve()
    }
    const stop = () => {
      clearTimeout(timer)
      reject(new Error('cancelled'))
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', stop, { once: true })
  }),
  now: () => Date.now(),
}

async function putFile(url: string, file: Pick<LocalFile, 'uri'>, signal: AbortSignal, headers: Record<string, string>): Promise<void> {
  const { createUploadTask, FileSystemUploadType } = fs()
  if (signal.aborted) throw new Error('cancelled')
  const task = createUploadTask(url, file.uri, { httpMethod: 'PUT', uploadType: FileSystemUploadType.BINARY_CONTENT, headers })
  const cancel = () => void task.cancelAsync().catch(() => {})
  signal.addEventListener('abort', cancel)
  try {
    const result = await task.uploadAsync()
    if (signal.aborted || !result) throw new Error('cancelled')
    if (documentStored(result.status)) return
    throw new Error(`upload ${result.status}`)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/**
 * Lesson uploads: documents to signed storage, videos to the provider (where the library picker exists), and
 * deletion of the picker's temporary copy once it is no longer needed (files outside the app cache are left alone).
 */
let chunksCleaned = false

export function lessonMedia() {
  if (!has('FileSystem')) return null
  // Once per app process, before any upload: chunk copies a crash or kill left behind.
  if (!chunksCleaned) {
    chunksCleaned = true
    try { chunkFolder().delete() } catch {}
  }
  return {
    upload: uploadFile,
    ...(mediaAvailable.photos() ? { uploadVideo } : {}),
    release: (file: { uri: string }) => void (temporary(file.uri) ? fs().deleteAsync(file.uri, { idempotent: true }).catch(() => {}) : undefined),
  }
}

/** The concerns transfer adapter over the API client's bearer. */
export function concernMedia(client: Pick<ApiClient, 'transfer'>): ConcernMedia | null {
  if (!has('FileSystem')) return null
  cleanOrphans()
  // A voice note's decoded iOS copy (`<file>.caf`) goes with it.
  const remove = (uri: string) => Promise.all([uri, `${uri}.caf`].map((path) => fs().deleteAsync(path, { idempotent: true }).catch(() => {}))).then(() => {})
  return {
    upload: uploadFile,
    /** Always an authorized request (access is rechecked per open); each open gets its own private file. */
    async download(path, attachment, signal) {
      const { createDownloadResumable, makeDirectoryAsync } = fs()
      const epoch = downloadEpoch
      await makeDirectoryAsync(folder(), { intermediates: true }).catch(() => {})
      const ext = /\.[A-Za-z0-9]{1,8}$/.exec(attachment.name)?.[0] ?? ''
      const target = `${folder()}${random()}-${attachment.id}${ext}`
      const stale = () => signal.aborted || epoch !== downloadEpoch
      try {
        await client.transfer(`${path}?download=1`, async (url, headers) => {
          const task = createDownloadResumable(url, target, { headers })
          const cancel = () => void task.cancelAsync().catch(() => {})
          signal.addEventListener('abort', cancel)
          try {
            const result = await task.downloadAsync()
            if (!result) throw new Error('cancelled')
            // A refused download leaves the error response in the file.
            if (result.status < 200 || result.status >= 300) await remove(target)
            return result.status
          } finally {
            signal.removeEventListener('abort', cancel)
          }
        }, signal)
      } catch (error) {
        remove(target)
        throw error
      }
      // Finished after the conversation closed, access ended or the account/academy changed: keep nothing.
      if (stale()) {
        remove(target)
        throw new Error('cancelled')
      }
      return target
    },
    discard: remove,
    release(file) {
      if (file.temporary) remove(file.uri)
    },
  }
}

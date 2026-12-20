// Device side of one TUS chunk PATCH (see tus.ts and media.ts `tusIO`). Pure: the file system comes in through
// `ChunkFiles`, so cleanup is tested without a device. The native upload task can only send whole files, so a range of
// a larger video is first copied into a private cache file in 1 MB steps (at most that much of the video is in JS
// memory). The copy is always deleted after the PATCH, and a failed copy is deleted after both handles are closed.
import { TusRefused, type TusResponse } from './tus.ts'

/** Copies are made in 1 MB steps, so at most that much of the video is in JS memory at once. */
export const COPY_STEP = 1024 * 1024

export type ChunkHandle = {
  offset: number | null
  readBytes(length: number): Promise<Uint8Array>
  writeBytes(bytes: Uint8Array): Promise<void>
  close(): void
}

export type ChunkUploadTask = {
  uploadAsync(): Promise<{ status: number; headers?: Record<string, string> | null } | null | undefined>
  release(): void
}

export type ChunkFile = {
  open(mode: 'read' | 'write'): ChunkHandle
  delete(): void
  createUploadTask(url: string, options: ChunkUploadOptions): ChunkUploadTask
}

/**
 * Options for one chunk PATCH. iOS runs it in a foreground URL session: the next chunk is started by JavaScript, which
 * doesn't run while the app is suspended, so a background session couldn't continue the upload anyway.
 */
export type ChunkUploadOptions = Readonly<{ headers: Record<string, string>; signal: AbortSignal; sessionType: 'foreground' }>

export type ChunkFiles = Readonly<{
  /** The picked video. */
  source(uri: string): ChunkFile
  /** A new empty private cache file for one chunk. */
  chunk(): ChunkFile
}>

const headerReader = (headers: Record<string, string>) => {
  const lower = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))
  return (name: string) => lower.get(name.toLowerCase()) ?? null
}

/**
 * Writes bytes `[start, start + length)` of `uri` to a new chunk file. Deleted by the caller after the PATCH; on any
 * failure both handles are closed (each on its own) and then the partial chunk is deleted. A crash leaves it for the
 * next launch's cleanup.
 */
export async function copyRange(files: ChunkFiles, uri: string, start: number, length: number, signal: AbortSignal): Promise<ChunkFile> {
  let chunk: ChunkFile | null = null
  let source: ChunkHandle | null = null
  let target: ChunkHandle | null = null
  let copied = false
  try {
    chunk = files.chunk()
    source = files.source(uri).open('read')
    target = chunk.open('write')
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
    copied = true
    return chunk
  } finally {
    try { source?.close() } catch {}
    try { target?.close() } catch {}
    if (!copied) try { chunk?.delete() } catch {}
  }
}

/**
 * PATCHes bytes `[start, start + length)` of the device file with the native upload task. A video within one chunk is
 * sent as it is; otherwise its range is copied first. The task is released and the copy deleted whatever happens,
 * including a task that can't be created.
 */
export async function sendChunk(
  files: ChunkFiles, url: string, file: Readonly<{ uri: string; bytes: number }>, start: number, length: number,
  headers: Record<string, string>, signal: AbortSignal,
): Promise<TusResponse> {
  if (signal.aborted) throw new Error('cancelled')
  const chunk = start === 0 && length === file.bytes ? null : await copyRange(files, file.uri, start, length, signal)
  let task: ChunkUploadTask | null = null
  try {
    task = (chunk ?? files.source(file.uri)).createUploadTask(url, { headers, signal, sessionType: 'foreground' })
    const result = await task.uploadAsync()
    if (signal.aborted || !result) throw new Error('cancelled')
    return { status: result.status, header: headerReader(result.headers ?? {}) }
  } finally {
    try { task?.release() } catch {}
    if (chunk) try { chunk.delete() } catch {}
  }
}

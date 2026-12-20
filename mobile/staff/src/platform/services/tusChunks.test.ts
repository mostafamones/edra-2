// Run: node --test src/platform/services/tusChunks.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TusRefused } from './tus.ts'
import { COPY_STEP, copyRange, sendChunk, type ChunkFile, type ChunkFiles, type ChunkHandle, type ChunkUploadTask } from './tusChunks.ts'

type Faults = Partial<{
  sourceClose: boolean; targetClose: boolean; openTarget: boolean; write: boolean; createTask: boolean; upload: boolean; release: boolean; shortBy: number
}>

/** A fake file system that logs every step so cleanup order can be checked. */
function device(size: number, faults: Faults = {}) {
  const log: string[] = []
  const reads: number[] = []
  const sessions: string[] = []
  let written = 0
  const fail = (step: string) => { log.push(`${step}!`); throw new Error(step) }
  const handle = (name: 'source' | 'chunk', mode: 'read' | 'write'): ChunkHandle => {
    const h: ChunkHandle = {
      offset: 0,
      async readBytes(length) {
        reads.push(length)
        const left = size - (faults.shortBy ?? 0) - (h.offset ?? 0)
        const n = Math.max(0, Math.min(length, left))
        h.offset = (h.offset ?? 0) + n
        return new Uint8Array(n)
      },
      async writeBytes(bytes) {
        if (faults.write) fail('write')
        written += bytes.length
      },
      close() {
        if (name === 'source' && faults.sourceClose) fail('close source')
        if (name === 'chunk' && faults.targetClose) fail('close chunk')
        log.push(`close ${name}`)
      },
    }
    log.push(`open ${name} ${mode}`)
    return h
  }
  const file = (name: 'source' | 'chunk'): ChunkFile => ({
    open(mode) {
      if (name === 'chunk' && faults.openTarget) fail('open chunk')
      return handle(name, mode)
    },
    delete() { log.push(`delete ${name}`) },
    createUploadTask(url, { headers, sessionType }): ChunkUploadTask {
      if (faults.createTask) fail('create task')
      log.push(`task ${name} ${url} ${headers['Upload-Offset']}`)
      sessions.push(sessionType)
      return {
        async uploadAsync() {
          if (faults.upload) fail('upload')
          return { status: 204, headers: { 'upload-offset': '5' } }
        },
        release() {
          if (faults.release) fail('release')
          log.push('release')
        },
      }
    },
  })
  const files: ChunkFiles = { source: () => file('source'), chunk: () => { log.push('create chunk'); return file('chunk') } }
  return { files, log, reads, sessions, get written() { return written } }
}

const signal = () => new AbortController().signal
const video = (bytes: number) => ({ uri: 'file:///clip.mp4', bytes })

test('a range is copied in 1 MB steps from its start; both handles close and the copy is kept for the PATCH', async () => {
  const d = device(10 * COPY_STEP)
  await copyRange(d.files, 'file:///clip.mp4', COPY_STEP, 2 * COPY_STEP + 5, signal())
  assert.deepEqual(d.reads, [COPY_STEP, COPY_STEP, 5])
  assert.equal(d.written, 2 * COPY_STEP + 5)
  assert.deepEqual(d.log, ['create chunk', 'open source read', 'open chunk write', 'close source', 'close chunk'])
})

test('a failed copy closes each handle even when the other close throws, then deletes the partial chunk', async () => {
  for (const faults of [{ write: true, sourceClose: true }, { write: true, targetClose: true }, { write: true, sourceClose: true, targetClose: true }] satisfies Faults[]) {
    const d = device(10, faults)
    await assert.rejects(copyRange(d.files, 'file:///clip.mp4', 0, 5, signal()), /write/)
    const closes = d.log.filter((s) => s.startsWith('close'))
    assert.equal(closes.length, 2, JSON.stringify(faults))
    assert.equal(d.log.at(-1), 'delete chunk', JSON.stringify(faults))
  }
  // The file got shorter since it was picked: a refusal, cleaned up the same way.
  const short = device(10, { shortBy: 8 })
  await assert.rejects(copyRange(short.files, 'file:///clip.mp4', 0, 5, signal()), TusRefused)
  assert.deepEqual(short.log.slice(-3), ['close source', 'close chunk', 'delete chunk'])
  // The chunk can't be opened: the source still closes and the empty chunk is deleted.
  const unopened = device(10, { openTarget: true })
  await assert.rejects(copyRange(unopened.files, 'file:///clip.mp4', 0, 5, signal()), /open chunk/)
  assert.deepEqual(unopened.log.slice(-2), ['close source', 'delete chunk'])
  // A cancelled copy is deleted too.
  const stop = new AbortController()
  stop.abort()
  const cancelled = device(10)
  await assert.rejects(copyRange(cancelled.files, 'file:///clip.mp4', 0, 5, stop.signal), /cancelled/)
  assert.equal(cancelled.log.at(-1), 'delete chunk')
})

test('a chunk is PATCHed from its copy, then the task is released and the copy deleted', async () => {
  const d = device(20)
  const sent = await sendChunk(d.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 0, 5, { 'Upload-Offset': '0' }, signal())
  assert.equal(sent.status, 204)
  assert.equal(sent.header('Upload-Offset'), '5')
  assert.deepEqual(d.log.slice(-3), ['task chunk https://video.bunnycdn.com/tusupload/u1 0', 'release', 'delete chunk'])
  // A video within one chunk is sent as it is and never deleted.
  const whole = device(5)
  await sendChunk(whole.files, 'https://video.bunnycdn.com/tusupload/u1', video(5), 0, 5, { 'Upload-Offset': '0' }, signal())
  assert.deepEqual(whole.log, ['task source https://video.bunnycdn.com/tusupload/u1 0', 'release'])
})

test('every chunk PATCH runs in a foreground session (the next chunk is started by JavaScript)', async () => {
  const d = device(20)
  await sendChunk(d.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 0, 5, {}, signal())
  await sendChunk(d.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 0, 20, {}, signal())
  assert.deepEqual(d.sessions, ['foreground', 'foreground'])
})

test('a task that throws while being created, uploading or releasing still deletes the copy', async () => {
  const created = device(20, { createTask: true })
  await assert.rejects(sendChunk(created.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 5, 5, {}, signal()), /create task/)
  assert.equal(created.log.at(-1), 'delete chunk')
  assert.ok(!created.log.includes('release'))

  const upload = device(20, { upload: true })
  await assert.rejects(sendChunk(upload.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 5, 5, {}, signal()), /upload/)
  assert.deepEqual(upload.log.slice(-2), ['release', 'delete chunk'])

  const release = device(20, { upload: true, release: true })
  await assert.rejects(sendChunk(release.files, 'https://video.bunnycdn.com/tusupload/u1', video(20), 5, 5, {}, signal()), /upload/)
  assert.deepEqual(release.log.slice(-2), ['release!', 'delete chunk'])

  // Nothing is created for a whole-file send whose task fails, and the picked file is never deleted.
  const whole = device(5, { createTask: true })
  await assert.rejects(sendChunk(whole.files, 'https://video.bunnycdn.com/tusupload/u1', video(5), 0, 5, {}, signal()), /create task/)
  assert.ok(!whole.log.some((s) => s.startsWith('delete')))
})

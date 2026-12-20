// Run: node --test src/platform/services/tus.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TusPoint, VideoTransfer, VideoUpload } from '../../features/learning/models.ts'
import { documentStored, pickedBytes, sendVideo, TUS_CHUNK_BYTES, TUS_REFRESH_MS, TUS_RETRY_DELAYS, TusRefused, tusLocation, tusMetadata, videoTarget, type TusIO, type TusResponse } from './tus.ts'

const ENDPOINT = 'https://video.bunnycdn.com/tusupload'
const HEADERS = { AuthorizationSignature: 'sig', AuthorizationExpire: '1798761600', VideoId: 'vid', LibraryId: 'lib' }
const ASSET = '0f8c6f1e-2a4b-4c55-9d1e-3b7a9c2d4e5f'
const MB = 1024 * 1024

test('TUS metadata pairs each key with its base64 value', () => {
  assert.equal(tusMetadata({ filetype: 'video/mp4', title: ASSET }),
    `filetype ${Buffer.from('video/mp4').toString('base64')},title ${Buffer.from(ASSET).toString('base64')}`)
})

test('the created upload URL is an HTTPS URL or absolute path on the endpoint origin only', () => {
  assert.equal(tusLocation(ENDPOINT, 'https://video.bunnycdn.com/tusupload/abc'), 'https://video.bunnycdn.com/tusupload/abc')
  assert.equal(tusLocation(ENDPOINT, '/tusupload/abc'), 'https://video.bunnycdn.com/tusupload/abc')
  for (const bad of [null, '', 'http://video.bunnycdn.com/tusupload/abc', 'tusupload/abc', '//evil.example/x', '\\\\evil.example/x',
    'https://evil.example/tusupload/abc', 'https://video.bunnycdn.com.evil.example/x', 'https://user:pass@video.bunnycdn.com/x', 'javascript:alert(1)', 'https://']) {
    assert.equal(tusLocation(ENDPOINT, bad), null, String(bad))
  }
  assert.equal(tusLocation('http://video.bunnycdn.com/tusupload', '/tusupload/abc'), null)
})

test('a video target needs an absolute HTTPS URL and all four non-empty presigned headers; only those are kept', () => {
  const target = videoTarget({ url: ENDPOINT, headers: { ...HEADERS, Cookie: 'x' }, expires_at: '2027-01-01T00:00:00Z' }, ASSET)
  assert.deepEqual(target, { url: ENDPOINT, headers: HEADERS, assetId: ASSET, expiresAt: Date.parse('2027-01-01T00:00:00Z') })
  assert.equal(videoTarget({ url: ENDPOINT, headers: HEADERS }, ASSET)?.expiresAt, null)
  for (const url of ['http://video.bunnycdn.com/tusupload', '//video.bunnycdn.com/tusupload', '/tusupload', 'https://', 'https://u:p@video.bunnycdn.com/t', 42, undefined]) {
    assert.equal(videoTarget({ url, headers: HEADERS }, ASSET), null, String(url))
  }
  for (const name of Object.keys(HEADERS)) {
    for (const value of ['', '   ', undefined, 7, 'a\nb']) assert.equal(videoTarget({ url: ENDPOINT, headers: { ...HEADERS, [name]: value } }, ASSET), null, `${name}=${String(value)}`)
  }
  assert.equal(videoTarget({ url: ENDPOINT, headers: null }, ASSET), null)
})

test('signed storage PUTs count 2xx and 409 (already stored) as stored; anything else is not', () => {
  for (const s of [200, 201, 204, 409]) assert.equal(documentStored(s), true)
  for (const s of [0, 301, 400, 403, 404, 412, 500]) assert.equal(documentStored(s), false)
})

type Sent = { kind: 'POST' | 'HEAD' | 'PATCH'; url: string; headers: Record<string, string>; start?: number; length?: number }
type Answer = Partial<{ status: number; headers: Record<string, string>; url: string }> | Error

/** A scripted Bunny TUS server: answers by default like the real one; `script` overrides the next answers per kind. */
function server(bytes: number, options: { location?: string; now?: number } = {}) {
  const sent: Sent[] = []
  const script: Record<'POST' | 'HEAD' | 'PATCH', Answer[]> = { POST: [], HEAD: [], PATCH: [] }
  const waits: number[] = []
  let offset = 0
  let created = false
  const clock = { now: options.now ?? Date.parse('2026-12-20T00:00:00Z') }
  const respond = (answer: Answer | undefined, fallback: () => Answer): TusResponse => {
    const value = answer ?? fallback()
    if (value instanceof Error) throw value
    const headers = new Map(Object.entries(value.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
    return { status: value.status ?? 200, header: (name) => headers.get(name.toLowerCase()) ?? null, url: value.url ?? null }
  }
  const io: TusIO = {
    async request(url, init) {
      sent.push({ kind: init.method, url, headers: { ...init.headers } })
      if (init.method === 'POST') {
        return respond(script.POST.shift(), () => {
          created = true
          offset = 0
          return { status: 201, headers: { Location: options.location ?? '/tusupload/u1' }, url }
        })
      }
      return respond(script.HEAD.shift(), () => created
        ? { status: 200, headers: { 'Upload-Offset': String(offset), 'Upload-Length': String(bytes) }, url }
        : { status: 404, url })
    },
    async sendChunk(url, file, start, length, headers, signal) {
      sent.push({ kind: 'PATCH', url, headers: { ...headers }, start, length })
      assert.equal(file.bytes, bytes)
      if (signal.aborted) throw new Error('cancelled')
      return respond(script.PATCH.shift(), () => {
        if (start !== offset) return { status: 409 }
        offset += length
        return { status: 204, headers: { 'Upload-Offset': String(offset) } }
      })
    },
    async wait(ms, signal) {
      waits.push(ms)
      if (signal.aborted) throw new Error('cancelled')
    },
    now: () => clock.now,
    size: async () => bytes,
  }
  return {
    io, sent, script, waits, clock,
    get offset() { return offset },
    set offset(value: number) { offset = value },
    set created(value: boolean) { created = value },
  }
}

function transfer(resume: TusPoint | null = null, refresh: VideoTransfer['refresh'] = async () => null) {
  const points: (TusPoint | null)[] = []
  return { points, value: { resume, onPoint: (p: TusPoint | null) => void points.push(p), refresh } satisfies VideoTransfer }
}

const target = (extra: Partial<VideoUpload> = {}): VideoUpload => ({ url: ENDPOINT, headers: HEADERS, assetId: ASSET, expiresAt: null, ...extra })
/** A TUS point for the test target's provider video. */
const at = (location: string, offset: number): TusPoint => ({ location, offset, videoId: 'vid', libraryId: 'lib' })
const file = (bytes: number) => ({ uri: 'file:///cache/clip.mp4', mimeType: 'video/mp4', bytes })

test('creation sends the presigned headers, length and metadata; a small video is one PATCH from offset 0', async () => {
  const s = server(10 * MB)
  const t = transfer()
  await sendVideo(target(), file(10 * MB), new AbortController().signal, t.value, s.io)
  assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH'])
  assert.deepEqual(s.sent[0], {
    kind: 'POST', url: ENDPOINT,
    headers: { ...HEADERS, 'Tus-Resumable': '1.0.0', 'Upload-Length': String(10 * MB), 'Upload-Metadata': tusMetadata({ filetype: 'video/mp4', title: ASSET }) },
  })
  assert.deepEqual(s.sent[1], {
    kind: 'PATCH', url: 'https://video.bunnycdn.com/tusupload/u1', start: 0, length: 10 * MB,
    headers: { ...HEADERS, 'Tus-Resumable': '1.0.0', 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' },
  })
  assert.deepEqual(t.points, [at('https://video.bunnycdn.com/tusupload/u1', 0), at('https://video.bunnycdn.com/tusupload/u1', 10 * MB)])
})

test('large videos go in 50 MB chunks in order, each acknowledged at its end offset', async () => {
  const bytes = 2 * TUS_CHUNK_BYTES + 7
  const s = server(bytes)
  const t = transfer()
  await sendVideo(target(), file(bytes), new AbortController().signal, t.value, s.io)
  const patches = s.sent.filter((r) => r.kind === 'PATCH')
  assert.deepEqual(patches.map((p) => [p.start, p.length, p.headers['Upload-Offset']]), [
    [0, TUS_CHUNK_BYTES, '0'], [TUS_CHUNK_BYTES, TUS_CHUNK_BYTES, String(TUS_CHUNK_BYTES)], [2 * TUS_CHUNK_BYTES, 7, String(2 * TUS_CHUNK_BYTES)],
  ])
  assert.deepEqual(t.points.map((p) => p?.offset), [0, TUS_CHUNK_BYTES, 2 * TUS_CHUNK_BYTES, bytes])
  assert.equal(s.offset, bytes)
})

test('a large video whose picker size is wrong is sent by its size on disk, in the same 50 MB chunks', async () => {
  for (const reported of [2 * TUS_CHUNK_BYTES, 2 * TUS_CHUNK_BYTES + 10 * MB, 3 * TUS_CHUNK_BYTES + 1]) {
    const actual = 2 * TUS_CHUNK_BYTES + 7
    const s = server(actual)
    const t = transfer()
    await sendVideo(target(), file(reported), new AbortController().signal, t.value, s.io)
    assert.equal(s.sent[0]!.headers['Upload-Length'], String(actual), String(reported))
    const patches = s.sent.filter((r) => r.kind === 'PATCH')
    assert.deepEqual(patches.map((p) => [p.start, p.length]), [[0, TUS_CHUNK_BYTES], [TUS_CHUNK_BYTES, TUS_CHUNK_BYTES], [2 * TUS_CHUNK_BYTES, 7]])
    assert.equal(patches.reduce((sum, p) => sum + p.length!, 0), actual)
    assert.equal(s.offset, actual)
    assert.equal(t.points.at(-1)?.offset, actual)
  }
})

test('a small video whose picker size is wrong declares and sends its size on disk as one whole-file PATCH', async () => {
  for (const reported of [8 * MB, 12 * MB]) {
    const actual = 10 * MB + 3
    const s = server(actual)
    await sendVideo(target(), file(reported), new AbortController().signal, transfer().value, s.io)
    assert.deepEqual(s.sent.map((r) => [r.kind, r.headers['Upload-Length'] ?? null, r.start ?? null, r.length ?? null]), [
      ['POST', String(actual), null, null], ['PATCH', null, 0, actual],
    ], String(reported))
  }
})

test('a matching picker size is unchanged; resuming compares the upload length with the size on disk', async () => {
  const bytes = 2 * TUS_CHUNK_BYTES
  const s = server(bytes)
  const measured: string[] = []
  await sendVideo(target(), file(bytes), new AbortController().signal, transfer().value, { ...s.io, size: async (uri) => { measured.push(uri); return bytes } })
  assert.deepEqual(measured, ['file:///cache/clip.mp4'])
  assert.equal(s.sent[0]!.headers['Upload-Length'], String(bytes))

  // The remembered upload was created with the real length: it continues even though the picker reported another.
  const r = server(bytes)
  r.created = true
  r.offset = TUS_CHUNK_BYTES
  await sendVideo(target(), file(bytes + 5), new AbortController().signal, transfer(at('https://video.bunnycdn.com/tusupload/u1', TUS_CHUNK_BYTES)).value, r.io)
  assert.deepEqual(r.sent.map((x) => [x.kind, x.start]), [['HEAD', undefined], ['PATCH', TUS_CHUNK_BYTES]])
})

test('an unreadable or empty file on disk is a file refusal before any request', async () => {
  for (const size of [async () => 0, async () => -1, async () => 1.5, async () => { throw new Error('gone') }]) {
    const s = server(10)
    const t = transfer()
    await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, { ...s.io, size }), (e) => e instanceof TusRefused && e.message === 'file')
    assert.equal(s.sent.length, 0)
  }
})

test('the picked size is measured on disk; picker metadata is only a fallback', () => {
  assert.equal(pickedBytes(10_485_763, 8_388_608), 10_485_763)
  assert.equal(pickedBytes(10_485_763, 10_485_763), 10_485_763)
  assert.equal(pickedBytes(10_485_763, null), 10_485_763)
  assert.equal(pickedBytes(0, 4096), 4096)
  assert.equal(pickedBytes(null, 4096), 4096)
  assert.equal(pickedBytes(null, undefined), 0)
  assert.equal(pickedBytes(0, -5), 0)
})

test('a failed chunk asks the server for its offset (HEAD) and resumes from there with the web retry delays', async () => {
  const bytes = 3 * TUS_CHUNK_BYTES
  const s = server(bytes)
  // The second chunk drops mid-way: the server kept 10 MB of it.
  let dropped = false
  const send = s.io.sendChunk
  const io: TusIO = {
    ...s.io,
    async sendChunk(url, f, start, length, headers, signal) {
      if (start === TUS_CHUNK_BYTES && !dropped) {
        dropped = true
        s.sent.push({ kind: 'PATCH', url, headers, start, length })
        s.offset = start + 10 * MB
        throw new Error('network lost')
      }
      return send(url, f, start, length, headers, signal)
    },
  }
  await sendVideo(target(), file(bytes), new AbortController().signal, transfer().value, io)
  assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH', 'PATCH', 'HEAD', 'PATCH', 'PATCH'])
  assert.deepEqual(s.sent.filter((r) => r.kind === 'PATCH').map((p) => p.start), [0, TUS_CHUNK_BYTES, TUS_CHUNK_BYTES + 10 * MB, 2 * TUS_CHUNK_BYTES + 10 * MB])
  assert.deepEqual(s.sent.find((r) => r.kind === 'HEAD')!.headers, { ...HEADERS, 'Tus-Resumable': '1.0.0' })
  assert.deepEqual(s.waits, [TUS_RETRY_DELAYS[0]])
  assert.equal(s.offset, bytes)
})

test('a remembered upload continues after HEAD without creating a new one; a forgotten one is created again', async () => {
  const bytes = 2 * TUS_CHUNK_BYTES
  const s = server(bytes)
  s.created = true
  s.offset = TUS_CHUNK_BYTES
  const resume = at('https://video.bunnycdn.com/tusupload/u1', TUS_CHUNK_BYTES)
  await sendVideo(target(), file(bytes), new AbortController().signal, transfer(resume).value, s.io)
  assert.deepEqual(s.sent.map((r) => [r.kind, r.start]), [['HEAD', undefined], ['PATCH', TUS_CHUNK_BYTES]])

  const gone = server(10)
  const t = transfer(resume)
  await sendVideo(target(), file(10), new AbortController().signal, t.value, gone.io)
  assert.deepEqual(gone.sent.map((r) => r.kind), ['HEAD', 'POST', 'PATCH'])
  assert.equal(t.points[0], null)

  // A remembered location on another origin is never contacted.
  const other = server(10)
  await sendVideo(target(), file(10), new AbortController().signal, transfer(at('https://evil.example/u1', 5)).value, other.io)
  assert.deepEqual(other.sent.map((r) => [r.kind, r.url]), [['POST', ENDPOINT], ['PATCH', 'https://video.bunnycdn.com/tusupload/u1']])
})

test('a remembered upload for another provider video is forgotten at once and a new upload created without a HEAD', async () => {
  for (const changed of [{ videoId: 'vid2' }, { libraryId: 'lib2' }]) {
    const s = server(10)
    s.created = true
    const headers = { ...HEADERS, ...(changed.videoId ? { VideoId: changed.videoId } : {}), ...(changed.libraryId ? { LibraryId: changed.libraryId } : {}) }
    const t = transfer(at('https://video.bunnycdn.com/tusupload/u1', 5))
    await sendVideo(target({ headers }), file(10), new AbortController().signal, t.value, s.io)
    assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH'], JSON.stringify(changed))
    assert.deepEqual(s.waits, [])
    assert.equal(t.points[0], null)
    // New points carry the new provider video.
    assert.deepEqual(t.points.at(-1), { location: 'https://video.bunnycdn.com/tusupload/u1', offset: 10, videoId: headers.VideoId, libraryId: headers.LibraryId })
  }
})

test('a picked file that turns out shorter is a file refusal: no retries and the point is forgotten', async () => {
  const s = server(10)
  const t = transfer()
  const io: TusIO = { ...s.io, sendChunk: async () => { throw new TusRefused('file') } }
  await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, io), (e) => e instanceof TusRefused && e.message === 'file')
  assert.deepEqual(s.waits, [])
  assert.equal(t.points.at(-1), null)
})

test('a HEAD offset beyond the file or a different upload length starts a new upload', async () => {
  for (const headers of [{ 'Upload-Offset': '11', 'Upload-Length': '10' }, { 'Upload-Offset': '0', 'Upload-Length': '99' }]) {
    const s = server(10)
    s.script.HEAD.push({ status: 200, headers })
    await sendVideo(target(), file(10), new AbortController().signal, transfer(at('https://video.bunnycdn.com/tusupload/u1', 0)).value, s.io)
    assert.deepEqual(s.sent.map((r) => r.kind), ['HEAD', 'POST', 'PATCH'])
  }
})

test('a PATCH is only success with a 2xx status and an Upload-Offset at the end of the chunk', async () => {
  const cases: Answer[] = [
    { status: 204, headers: { 'Upload-Offset': '4' } }, // short
    { status: 204 }, // missing
    { status: 204, headers: { 'Upload-Offset': 'abc' } },
    { status: 409 }, // offset conflict: never success for TUS
    { status: 500 },
  ]
  for (const answer of cases) {
    const s = server(10)
    s.script.PATCH.push(answer)
    s.script.HEAD.push({ status: 200, headers: { 'Upload-Offset': '0', 'Upload-Length': '10' } })
    await sendVideo(target(), file(10), new AbortController().signal, transfer().value, s.io)
    assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH', 'HEAD', 'PATCH'], JSON.stringify(answer))
    assert.equal(s.offset, 10)
  }
})

test('persistent failures stop after the web retry delays and keep the acknowledged point for a later Retry', async () => {
  const s = server(10)
  for (let i = 0; i <= TUS_RETRY_DELAYS.length; i++) s.script.PATCH.push({ status: 503 })
  const t = transfer()
  await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, s.io), (e) => !(e instanceof TusRefused))
  assert.deepEqual(s.waits, [...TUS_RETRY_DELAYS])
  assert.deepEqual(t.points.at(-1), at('https://video.bunnycdn.com/tusupload/u1', 0))
})

test('malformed targets and files are refused before any request', async () => {
  const bad: VideoUpload[] = [
    target({ url: 'http://video.bunnycdn.com/tusupload' }), target({ url: '//video.bunnycdn.com/tusupload' }), target({ url: 'not a url' }),
    target({ headers: { ...HEADERS, VideoId: '' } }), target({ headers: { ...HEADERS, AuthorizationSignature: ' ' } }), target({ headers: { VideoId: 'vid' } }),
  ]
  for (const t of bad) {
    const s = server(10)
    await assert.rejects(sendVideo(t, file(10), new AbortController().signal, transfer().value, s.io), TusRefused)
    assert.equal(s.sent.length, 0)
  }
  for (const f of [file(0), file(-1), file(1.5), { ...file(10), mimeType: '' }, { ...file(10), mimeType: null }]) {
    const s = server(10)
    await assert.rejects(sendVideo(target(), f, new AbortController().signal, transfer().value, s.io), TusRefused)
    assert.equal(s.sent.length, 0)
  }
})

test('redirects and unusable locations are refusals; credentials are never sent elsewhere', async () => {
  const answers: Answer[] = [
    { status: 307, headers: { Location: 'https://evil.example/tus' } },
    { status: 201, headers: { Location: '/tusupload/u1' }, url: 'https://evil.example/tusupload' }, // followed by the platform
    { status: 201, headers: { Location: 'https://evil.example/tusupload/u1' } },
    { status: 201, headers: { Location: '//evil.example/u1' } },
    { status: 201, headers: { Location: 'http://video.bunnycdn.com/tusupload/u1' } },
    { status: 201, headers: { Location: 'u1' } },
    { status: 201 },
    { status: 400 },
  ]
  for (const answer of answers) {
    const s = server(10)
    s.script.POST.push(answer)
    const t = transfer()
    await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, s.io), TusRefused, JSON.stringify(answer))
    assert.deepEqual(s.sent.map((r) => [r.kind, r.url]), [['POST', ENDPOINT]])
    assert.deepEqual(t.points, [null])
  }
})

test('credentials near expiry are refreshed for the same video before the next request', async () => {
  const s = server(2 * TUS_CHUNK_BYTES)
  const expiresAt = s.clock.now + TUS_REFRESH_MS + 1000
  let refreshes = 0
  const t = transfer(null, async () => {
    refreshes++
    return target({ headers: { ...HEADERS, AuthorizationSignature: 'sig2', AuthorizationExpire: '1798800000' }, expiresAt: s.clock.now + 4 * 3600_000 })
  })
  const io: TusIO = { ...s.io, sendChunk: async (...args) => { s.clock.now += 5000; return s.io.sendChunk(...args) } }
  await sendVideo(target({ expiresAt }), file(2 * TUS_CHUNK_BYTES), new AbortController().signal, t.value, io)
  assert.equal(refreshes, 1)
  const patches = s.sent.filter((r) => r.kind === 'PATCH')
  assert.deepEqual(patches.map((p) => p.headers.AuthorizationSignature), ['sig', 'sig2'])
  assert.deepEqual(patches.map((p) => p.url), ['https://video.bunnycdn.com/tusupload/u1', 'https://video.bunnycdn.com/tusupload/u1'])
})

test('a refresh for another provider video is refused; "complete" means the provider already has the bytes', async () => {
  const s = server(10)
  const other = transfer(null, async () => target({ headers: { ...HEADERS, VideoId: 'other' } }))
  await assert.rejects(sendVideo(target({ expiresAt: s.clock.now }), file(10), new AbortController().signal, other.value, s.io), TusRefused)
  assert.equal(s.sent.length, 0)
  const done = server(10)
  await sendVideo(target({ expiresAt: done.clock.now }), file(10), new AbortController().signal, transfer(null, async () => 'complete').value, done.io)
  assert.equal(done.sent.length, 0)
})

test('a rejected credential is refreshed once; a second rejection is final', async () => {
  const s = server(10)
  s.script.POST.push({ status: 403 })
  let refreshes = 0
  await sendVideo(target(), file(10), new AbortController().signal, transfer(null, async () => { refreshes++; return target({ headers: { ...HEADERS, AuthorizationSignature: 'sig2' } }) }).value, s.io)
  assert.equal(refreshes, 1)
  assert.deepEqual(s.sent.map((r) => [r.kind, r.headers.AuthorizationSignature]), [['POST', 'sig'], ['POST', 'sig2'], ['PATCH', 'sig2']])

  const again = server(10)
  again.script.POST.push({ status: 401 }, { status: 401 })
  await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, transfer(null, async () => target()).value, again.io), TusRefused)
})

test('aborting stops before the next request and during waits, without completing', async () => {
  const s = server(3 * TUS_CHUNK_BYTES)
  const controller = new AbortController()
  const io: TusIO = { ...s.io, sendChunk: async (...args) => { const r = await s.io.sendChunk(...args); controller.abort(); return r } }
  await assert.rejects(sendVideo(target(), file(3 * TUS_CHUNK_BYTES), controller.signal, transfer().value, io), /cancelled/)
  assert.equal(s.sent.filter((r) => r.kind === 'PATCH').length, 1)

  const waiting = server(10)
  waiting.script.PATCH.push({ status: 503 })
  const stop = new AbortController()
  const io2: TusIO = { ...waiting.io, wait: async (ms, signal) => { stop.abort(); return waiting.io.wait(ms, signal) } }
  await assert.rejects(sendVideo(target(), file(10), stop.signal, transfer().value, io2), /cancelled/)
  assert.deepEqual(waiting.sent.map((r) => r.kind), ['POST', 'PATCH'])

  const early = server(10)
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(sendVideo(target(), file(10), aborted.signal, transfer().value, early.io), /cancelled/)
  assert.equal(early.sent.length, 0)
})

test('creation and offset requests get an abort signal tied to the upload', async () => {
  const s = server(10)
  const controller = new AbortController()
  let seen!: AbortSignal
  const io: TusIO = {
    ...s.io,
    request: (url, init) => {
      seen = init.signal
      return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
    },
  }
  const pending = sendVideo(target(), file(10), controller.signal, transfer().value, io)
  await new Promise((r) => setTimeout(r, 0))
  controller.abort()
  await assert.rejects(pending, /cancelled/)
  assert.equal(seen.aborted, true)
})

const signed = (sig: string) => target({ headers: { ...HEADERS, AuthorizationSignature: sig } })

/** The server answers `status` once to the PATCH of each listed chunk start, without storing anything. */
function rejectOnce(s: ReturnType<typeof server>, starts: number[], status = 403): TusIO {
  const pending = new Set(starts)
  return {
    ...s.io,
    async sendChunk(url, f, start, length, headers, signal) {
      if (!pending.delete(start)) return s.io.sendChunk(url, f, start, length, headers, signal)
      s.sent.push({ kind: 'PATCH', url, headers: { ...headers }, start, length })
      return { status, header: () => null }
    },
  }
}

test('credentials rejected again after an acknowledged chunk are renewed again', async () => {
  const bytes = 3 * TUS_CHUNK_BYTES
  const s = server(bytes)
  const sigs = ['sig2', 'sig3']
  let refreshes = 0
  const t = transfer(null, async () => signed(sigs[refreshes++]!))
  await sendVideo(target(), file(bytes), new AbortController().signal, t.value, rejectOnce(s, [TUS_CHUNK_BYTES, 2 * TUS_CHUNK_BYTES]))
  assert.equal(refreshes, 2)
  assert.deepEqual(s.sent.map((r) => [r.kind, r.headers.AuthorizationSignature, r.start]), [
    ['POST', 'sig', undefined], ['PATCH', 'sig', 0], ['PATCH', 'sig', TUS_CHUNK_BYTES],
    ['HEAD', 'sig2', undefined], ['PATCH', 'sig2', TUS_CHUNK_BYTES], ['PATCH', 'sig2', 2 * TUS_CHUNK_BYTES],
    ['HEAD', 'sig3', undefined], ['PATCH', 'sig3', 2 * TUS_CHUNK_BYTES],
  ])
  assert.deepEqual(s.waits, [])
  assert.ok(t.points.every((p) => p !== null))
  assert.equal(s.offset, bytes)
})

test('a transient refresh failure after a rejection is retried with backoff; stale credentials are never resent', async () => {
  const bytes = 2 * TUS_CHUNK_BYTES
  const s = server(bytes)
  const answers: (() => Promise<VideoUpload | null>)[] = [async () => null, async () => { throw new Error('offline') }, async () => signed('sig2')]
  let refreshes = 0
  const t = transfer(null, () => answers[refreshes++]!())
  await sendVideo(target(), file(bytes), new AbortController().signal, t.value, rejectOnce(s, [TUS_CHUNK_BYTES]))
  assert.equal(refreshes, 3)
  assert.deepEqual(s.waits, [TUS_RETRY_DELAYS[0], TUS_RETRY_DELAYS[1]])
  assert.deepEqual(s.sent.map((r) => [r.kind, r.headers.AuthorizationSignature, r.start]), [
    ['POST', 'sig', undefined], ['PATCH', 'sig', 0], ['PATCH', 'sig', TUS_CHUNK_BYTES], ['HEAD', 'sig2', undefined], ['PATCH', 'sig2', TUS_CHUNK_BYTES],
  ])
  // The acknowledged point survives the failed refreshes and the upload continues from it.
  assert.ok(t.points.every((p) => p !== null))
  assert.equal(s.offset, bytes)
})

test('refreshes that keep failing stop after the retry delays and keep the point; a renewed credential rejected again is final', async () => {
  const s = server(10)
  s.script.POST.push({ status: 401 })
  let refreshes = 0
  const t = transfer(null, async () => { refreshes++; return null })
  await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, s.io), (e) => !(e instanceof TusRefused))
  assert.equal(refreshes, TUS_RETRY_DELAYS.length + 1)
  assert.deepEqual(s.waits, [...TUS_RETRY_DELAYS])
  assert.deepEqual(s.sent.map((r) => r.kind), ['POST'], 'the rejected credentials are not reused')

  // A transient failure doesn't count as the one renewal: after it succeeds, a second rejection is final.
  const again = server(10)
  again.script.POST.push({ status: 403 }, { status: 403 })
  let calls = 0
  const flaky = transfer(null, async () => (calls++ === 0 ? null : signed('sig2')))
  await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, flaky.value, again.io), TusRefused)
  assert.equal(calls, 2)
  assert.deepEqual(again.sent.map((r) => [r.kind, r.headers.AuthorizationSignature]), [['POST', 'sig'], ['POST', 'sig2']])
  assert.equal(flaky.points.at(-1), null)
})

test('a definitive refresh refusal stops at once without retry delays', async () => {
  const bytes = 2 * TUS_CHUNK_BYTES
  const s = server(bytes)
  const t = transfer(null, async () => 'refused')
  await assert.rejects(sendVideo(target(), file(bytes), new AbortController().signal, t.value, rejectOnce(s, [TUS_CHUNK_BYTES])), TusRefused)
  assert.deepEqual(s.waits, [])
  assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH', 'PATCH'])
  assert.equal(t.points.at(-1), null)

  // Near expiry too: no request goes out with credentials the server won't renew.
  const near = server(10)
  await assert.rejects(sendVideo(target({ expiresAt: near.clock.now + 1000 }), file(10), new AbortController().signal, transfer(null, async () => 'refused').value, near.io), TusRefused)
  assert.equal(near.sent.length, 0)
  assert.deepEqual(near.waits, [])
})

test('a refresh must keep the endpoint, VideoId and LibraryId', async () => {
  const changed: VideoUpload[] = [
    target({ headers: { ...HEADERS, LibraryId: 'other' } }),
    target({ headers: { ...HEADERS, VideoId: 'other' } }),
    target({ url: 'https://video.bunnycdn.com/other' }),
    target({ headers: { ...HEADERS, LibraryId: '' } }),
  ]
  for (const fresh of changed) {
    // Before expiry.
    const s = server(10)
    await assert.rejects(sendVideo(target({ expiresAt: s.clock.now }), file(10), new AbortController().signal, transfer(null, async () => fresh).value, s.io), TusRefused, JSON.stringify(fresh))
    assert.equal(s.sent.length, 0)
    // After a rejection.
    const r = server(10)
    r.script.POST.push({ status: 403 })
    const t = transfer(null, async () => fresh)
    await assert.rejects(sendVideo(target(), file(10), new AbortController().signal, t.value, r.io), TusRefused)
    assert.deepEqual(r.sent.map((x) => [x.kind, x.headers.LibraryId]), [['POST', 'lib']])
    assert.deepEqual(r.waits, [])
    assert.equal(t.points.at(-1), null)
  }
})

test('a refresh after a rejection that says "complete" finishes without sending more', async () => {
  const s = server(2 * TUS_CHUNK_BYTES)
  await sendVideo(target(), file(2 * TUS_CHUNK_BYTES), new AbortController().signal, transfer(null, async () => 'complete').value, rejectOnce(s, [TUS_CHUNK_BYTES], 401))
  assert.deepEqual(s.sent.map((r) => r.kind), ['POST', 'PATCH', 'PATCH'])
})

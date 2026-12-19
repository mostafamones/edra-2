// Run: node --test src/platform/services/deferredPlayer.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deferredPlayer, type VoicePlayer } from './deferredPlayer.ts'

function fake(log: string[]): VoicePlayer {
  return {
    play: () => void log.push('play'), pause: () => void log.push('pause'), seek: (s) => void log.push(`seek ${s}`),
    setRate: (r) => void log.push(`rate ${r}`), remove: () => void log.push('remove'),
    onStatus: () => { log.push('listen'); return () => void log.push('unlisten') },
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

test('calls made while the iOS copy is decoding apply once it is ready', async () => {
  const log: string[] = []
  let made = ''
  let resolve!: (uri: string) => void
  const player = deferredPlayer(new Promise((r) => { resolve = r }), (uri) => { made = uri; return fake(log) })
  player.onStatus(() => {})
  player.setRate(1.5)
  player.play()
  assert.deepEqual(log, [])
  resolve('file:///note.ogg.caf')
  await tick()
  assert.equal(made, 'file:///note.ogg.caf')
  assert.deepEqual(log, ['listen', 'rate 1.5', 'play'])
})

test('removed before it is ready: nothing is made or played', async () => {
  const log: string[] = []
  let resolve!: (uri: string) => void
  const player = deferredPlayer(new Promise((r) => { resolve = r }), () => fake(log))
  player.play()
  player.remove()
  resolve('file:///x.caf')
  await tick()
  assert.deepEqual(log, [])
})

test('a note that cannot be decoded reports a stopped status', async () => {
  const statuses: boolean[] = []
  const player = deferredPlayer(Promise.reject(new Error('UNPLAYABLE')), () => fake([]))
  player.onStatus((s) => statuses.push(s.playing))
  player.play()
  await tick()
  assert.deepEqual(statuses, [false])
})

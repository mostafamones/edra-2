import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moduleLoader, openedTabs, preload } from './deferred.ts'
import { warmUnread } from './warmup.ts'

test('a module loads once for concurrent callers and is then available synchronously', async () => {
  let imports = 0
  const loader = moduleLoader(async () => ({ Screen: ++imports }))
  assert.equal(loader.peek(), undefined)
  const [a, b] = await Promise.all([loader.load(), loader.load()])
  assert.equal(imports, 1)
  assert.equal(a, b)
  assert.deepEqual(loader.peek(), { Screen: 1 })
  await loader.load()
  assert.equal(imports, 1)
})

test('nothing is imported until a destination asks for it', () => {
  let imports = 0
  moduleLoader(async () => ++imports)
  assert.equal(imports, 0)
})

test('a failed import is not cached: Retry imports again', async () => {
  let attempts = 0
  const loader = moduleLoader(async () => {
    attempts++
    if (attempts === 1) throw new Error('offline')
    return 'module'
  })
  await assert.rejects(loader.load(), /offline/)
  assert.equal(loader.peek(), undefined)
  assert.match(String(loader.error()), /offline/)
  assert.equal(await loader.load(), 'module')
  assert.equal(loader.error(), undefined)
  assert.equal(attempts, 2)
})

test('an import that throws synchronously becomes a failed load', async () => {
  const loader = moduleLoader<never>(() => { throw new Error('factory') })
  await assert.rejects(loader.load(), /factory/)
  assert.match(String(loader.error()), /factory/)
})

test('preloading stays silent on failure and later opens use the result', async () => {
  let attempts = 0
  const failing = moduleLoader(async () => { attempts++; throw new Error('offline') })
  preload(failing)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(attempts, 1)
  const ok = moduleLoader(async () => 'module')
  preload(ok)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(ok.peek(), 'module')
})

test('a tab mounts when first selected and then stays mounted', () => {
  const start = new Set(['home'] as const)
  assert.equal(openedTabs(start, 'home'), start, 'unchanged selections keep the same set (no re-render loop)')
  const teaching = openedTabs<string>(start, 'teaching')
  assert.deepEqual([...teaching], ['home', 'teaching'])
  const back = openedTabs(teaching, 'home')
  assert.equal(back, teaching)
  assert.deepEqual([...openedTabs(back, 'concerns')], ['home', 'teaching', 'concerns'])
})

test('data warm-up reads only models that were never read, and swallows failures', async () => {
  const calls: string[] = []
  const model = (name: string, kind: string, fail = false) => ({
    state: { kind },
    load: async () => {
      calls.push(name)
      if (fail) throw new Error('offline')
    },
  })
  warmUnread([model('catalog', 'idle'), model('inbox', 'loading'), model('loaded', 'loaded'), null, undefined, model('failing', 'idle', true)])
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['catalog', 'failing'])
})

import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'

// Deferred destinations stay deferred only while nothing loaded at launch imports them statically. Metro evaluates a
// static import's module when the importer runs, so one stray `import { X } from '.../StudentsScreen.tsx'` in an eager
// module would initialize that screen (and its imports) at startup again. This walks the static import graph from the
// app entry, as Metro would on iOS and Android, and checks that it never reaches a module `screens.ts` imports lazily.

const SRC = resolve(import.meta.dirname, '..')
const ENTRY = resolve(SRC, 'App.tsx')
const SCREENS = resolve(SRC, 'app/screens.ts')

// Metro tries the platform file first, then the shared one; both can load, so the graph follows every variant.
const VARIANTS = ['', '.ts', '.tsx', '.ios.ts', '.ios.tsx', '.android.ts', '.android.tsx', '/index.ts', '/index.tsx', '/index.ios.ts', '/index.ios.tsx']

function resolveAll(from: string, specifier: string): string[] {
  const base = resolve(dirname(from), specifier)
  return VARIANTS.map((suffix) => base + suffix).filter((path) => /\.tsx?$/.test(path) && existsSync(path) && statSync(path).isFile())
}

// `import … from`, `import '…'` and `export … from`; `import type` / `export type` are erased. Dynamic `import()` is
// the deferred path, so it is not an edge. A top-level relative `require()` would be eager and counts.
const STATIC = /(?:^|\n)[ \t]*(import|export)[ \t]+(?!type\b)((?:[\w$*]+(?:[ \t]+as[ \t]+[\w$]+)?[ \t]*,?[ \t]*)?(?:\{[^}]*\})?[ \t]*from[ \t]*)?['"]([^'"]+)['"]/g
const REQUIRE = /\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g
const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function staticEdges(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  const specifiers: string[] = []
  for (const match of source.matchAll(STATIC)) {
    const [, keyword, clause, specifier] = match
    if (keyword === 'export' && !clause) continue
    const named = clause?.match(/\{([^}]*)\}/)?.[1]
    const defaultOrNamespace = clause?.replace(/\{[^}]*\}/, '').replace(/\bfrom\b/, '').replace(/[,\s]/g, '')
    // `import { type A, type B } from` is erased too.
    if (named !== undefined && !defaultOrNamespace && named.split(',').map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith('type '))) continue
    specifiers.push(specifier!)
  }
  for (const match of source.matchAll(REQUIRE)) specifiers.push(match[1]!)
  return specifiers.filter((s) => s.startsWith('.')).flatMap((s) => resolveAll(file, s))
}

/** Every module reached from the entry by static imports, with the importer that reached it first. */
function eagerGraph(): Map<string, string | null> {
  const reached = new Map<string, string | null>([[ENTRY, null]])
  const queue = [ENTRY]
  while (queue.length) {
    const file = queue.shift()!
    for (const next of staticEdges(file)) {
      if (reached.has(next)) continue
      reached.set(next, file)
      queue.push(next)
    }
  }
  return reached
}

function chain(graph: Map<string, string | null>, file: string): string {
  const path: string[] = []
  for (let at: string | null | undefined = file; at; at = graph.get(at)) path.push(relative(SRC, at))
  return path.join(' <- ')
}

const deferred = [...readFileSync(SCREENS, 'utf8').matchAll(DYNAMIC)].map((m) => m[1]!)

test('screens.ts defers the major destinations through literal import() specifiers that resolve', () => {
  assert.ok(deferred.length >= 15, `expected the destination screens to be deferred, found ${deferred.length}`)
  for (const specifier of deferred) {
    assert.ok(specifier.startsWith('../features/'), `${specifier}: deferred modules are feature screens`)
    assert.equal(resolveAll(SCREENS, specifier).length, 1, `${specifier} must resolve to exactly one file (Metro needs the literal path)`)
  }
  // Every destination the shell offers besides Home keeps its root screen deferred.
  for (const screen of ['teaching/TeachingScreen.tsx', 'learning/LearningScreen.tsx', 'students/StudentsScreen.tsx', 'concerns/ConcernsScreen.tsx', 'home/SettingsScreen.tsx']) {
    assert.ok(deferred.includes(`../features/${screen}`), `${screen} is deferred`)
  }
})

test('no deferred screen is reachable from App.tsx through static imports', () => {
  const graph = eagerGraph()
  assert.ok(graph.has(resolve(SRC, 'app/EdraApp.tsx')), 'the walk reaches the shell')
  assert.ok(graph.has(SCREENS), 'the walk reaches the deferred registry')
  const leaks = deferred.flatMap((specifier) => resolveAll(SCREENS, specifier)).filter((file) => graph.has(file))
  assert.deepEqual(leaks.map((file) => chain(graph, file)), [], 'these deferred modules are imported statically at launch')
})

test('the graph walk sees static imports and ignores type-only and dynamic ones', () => {
  const file = resolve(SRC, 'app/EdraApp.tsx')
  const edges = staticEdges(file).map((path) => relative(SRC, path).split(sep).join('/'))
  assert.ok(edges.includes('app/screens.ts'))
  assert.ok(edges.includes('features/access/platform.ios.ts') && edges.includes('features/access/platform.ts'), 'platform variants are followed')
  assert.ok(!edges.includes('features/teaching/TeachingPage.tsx'), 'type-only imports are erased')
  assert.ok(!staticEdges(SCREENS).some((path) => relative(SRC, path).split(sep)[0] === 'features'), 'import() is not an eager edge')
})

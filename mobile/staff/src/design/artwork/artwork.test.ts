import { test } from 'node:test'
import assert from 'node:assert/strict'
import { library } from './library.generated.ts'
import { resolveArtwork } from './resolve.ts'

test('all bundled illustrations resolve with their original and custom colors', () => {
  assert.ok(Object.keys(library).length > 0)
  for (const [artwork, svg] of Object.entries(library)) {
    assert.equal(resolveArtwork({ artwork })?.xml, svg)
    assert.match(resolveArtwork({ artwork, artwork_color: '#126fea' })!.xml, /data-primary="#126fea"/)
  }
})

test('older API responses, unknown IDs and invalid color overrides fall back safely', () => {
  for (const artwork of [undefined, null, 'physics/retired', '__proto__']) assert.equal(resolveArtwork({ artwork }), null)
  const artwork = 'physics/prism'
  assert.deepEqual(resolveArtwork({ artwork, artwork_color: 'bad' }), resolveArtwork({ artwork }))
})

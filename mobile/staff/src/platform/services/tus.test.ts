// Run: node --test src/platform/services/tus.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tusLocation, tusMetadata } from './tus.ts'

test('TUS metadata pairs each key with its base64 value', () => {
  assert.equal(tusMetadata({ filetype: 'video/mp4', title: '0f8c6f1e-2a4b-4c55-9d1e-3b7a9c2d4e5f' }),
    `filetype ${Buffer.from('video/mp4').toString('base64')},title ${Buffer.from('0f8c6f1e-2a4b-4c55-9d1e-3b7a9c2d4e5f').toString('base64')}`)
})

test('the created upload URL is the absolute Location or a path on the endpoint origin, HTTPS only', () => {
  const endpoint = 'https://video.bunnycdn.com/tusupload'
  assert.equal(tusLocation(endpoint, 'https://video.bunnycdn.com/tusupload/abc'), 'https://video.bunnycdn.com/tusupload/abc')
  assert.equal(tusLocation(endpoint, '/tusupload/abc'), 'https://video.bunnycdn.com/tusupload/abc')
  assert.equal(tusLocation(endpoint, null), null)
  assert.equal(tusLocation(endpoint, 'http://video.bunnycdn.com/tusupload/abc'), null)
  assert.equal(tusLocation(endpoint, 'tusupload/abc'), null)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shortcutCardWidth, stackShortcuts, STAT_CARD_WIDTH, statCardWidth } from './layout.ts'

test('stat cards stay at 246 pt at standard scale and widen cleanly at accessibility scales', () => {
  assert.equal(statCardWidth(390, 1), STAT_CARD_WIDTH)
  assert.equal(statCardWidth(411, 1.05), STAT_CARD_WIDTH)
  assert.equal(statCardWidth(411, 1.75), 363)
  assert.equal(statCardWidth(320, 1.75), 272)
  assert.equal(statCardWidth(500, 1.75), 369)
})

test('quick actions stay side-by-side at normal scales and stack at 1.75x to prevent mid-word breaks', () => {
  assert.equal(stackShortcuts(390, 1), false)
  assert.equal(stackShortcuts(411, 1.2), false)
  assert.equal(stackShortcuts(360, 1.35), true)
  assert.equal(stackShortcuts(411, 1.75), true)
})

test('shortcut cards size two across with the third card peeking and a 150 pt floor', () => {
  assert.equal(shortcutCardWidth(390), 159)
  assert.equal(shortcutCardWidth(430), 179)
  assert.equal(shortcutCardWidth(320), 150)
})

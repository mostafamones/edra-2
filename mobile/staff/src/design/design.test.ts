// Run: node --test src/design/*.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { faceFor } from './fonts.ts'
import { contrast, generate, hex, oklchToRgba, paletteFrom } from './tokens.build.ts'
import { themes } from './palette.ts'

const css = readFileSync(new URL('../../../../web/src/styles/globals.css', import.meta.url), 'utf8')
const rgb = (value: string) => ({ r: parseInt(value.slice(1, 3), 16), g: parseInt(value.slice(3, 5), 16), b: parseInt(value.slice(5, 7), 16), a: 1 })

test('generated tokens match the web theme (run npm run tokens after a web theme change)', () => {
  const current = readFileSync(new URL('./tokens.generated.ts', import.meta.url), 'utf8')
  assert.equal(current, generate(css))
})

test('oklch converts to the sRGB values the web renders', () => {
  assert.equal(hex(oklchToRgba('oklch(1 0 0)')), '#FFFFFF')
  assert.equal(hex(oklchToRgba('oklch(0.145 0 0)')), '#0A0A0A')
  assert.equal(hex(oklchToRgba('oklch(0.527 0.154 150.069)')), '#008236')
  assert.equal(hex(oklchToRgba('oklch(1 0 0 / 10%)')), '#FFFFFF1A')
  assert.equal(paletteFrom(css).dark.primary, '#016630')
})

test('text and accents stay readable on cards and the canvas in both appearances', () => {
  for (const theme of [themes.light, themes.dark]) {
    for (const surface of [theme.card, theme.canvas]) {
      assert.ok(contrast(rgb(theme.text), rgb(surface)) >= 7, `text on ${surface}`)
      assert.ok(contrast(rgb(theme.accentText), rgb(surface)) >= 4.5, `accent text on ${surface}`)
      assert.ok(contrast(rgb(theme.muted), rgb(surface)) >= 4.5, `muted on ${surface}`)
    }
  }
  assert.equal(themes.dark.canvas, '#000000')
})

test('a fontWeight keeps Poppins variants in Poppins and maps body text to Figtree faces', () => {
  assert.equal(faceFor('600', 'Poppins-Medium'), 'Poppins-SemiBold')
  assert.equal(faceFor(500, 'Poppins-SemiBold'), 'Poppins-Medium')
  assert.equal(faceFor('bold', 'Figtree-Regular'), 'Figtree-SemiBold')
  assert.equal(faceFor('500'), 'Figtree-Medium')
  assert.equal(faceFor('normal'), 'Figtree-Regular')
})

// Primary-driven artwork palette. Shared by the gallery server, the gallery page and checks.
// Every artwork color is one of these roles, derived in OKLCH from a single primary color.
// Changing the primary recomputes every role, so the whole artwork follows.

// [lightness, chroma, hue offset in degrees]
export const ROLES = {
  'bg-from': [0.21, 0.05, 0],
  'bg-to': [0.33, 0.09, 0],
  ink: [0.975, 0.02, 0],
  accent: [0.93, 0.055, 0],
  light: [0.87, 0.1, 0],
  mid: [0.76, 0.14, 0],
  base: [0.63, 0.16, 0],
  deep: [0.48, 0.14, 0],
  shade: [0.34, 0.1, 0],
  'a-light': [0.88, 0.1, 70],
  'a-mid': [0.74, 0.15, 70],
  'a-deep': [0.52, 0.15, 70],
  'b-light': [0.88, 0.1, 180],
  'b-mid': [0.74, 0.15, 180],
  'b-deep': [0.52, 0.15, 180],
  'c-light': [0.88, 0.1, -70],
  'c-mid': [0.74, 0.15, -70],
  'c-deep': [0.52, 0.15, -70],
}

// Colors that never change with the primary.
export const FIXED = ['#ffffff', '#000000']

const HEX = /^#[0-9a-f]{6}$/i

export function normalizeHex(value) {
  let v = String(value).trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(v)) v = '#' + [...v.slice(1)].map((c) => c + c).join('')
  return HEX.test(v) ? v : null
}

function toLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
function fromLinear(c) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
}

export function hexToOklch(hex) {
  const n = normalizeHex(hex)
  if (!n) throw new Error(`Invalid color: ${hex}`)
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(n.slice(i, i + 2), 16) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363323128 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]
}

function oklchToLinearRgb(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180)
  const b = C * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const inGamut = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4)

// Converts OKLCH to sRGB hex, reducing chroma until the color fits the sRGB gamut.
export function oklchToHex(L, C, h) {
  let rgb = oklchToLinearRgb(L, C, h)
  if (!inGamut(rgb)) {
    let lo = 0
    let hi = C
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(oklchToLinearRgb(L, mid, h))) lo = mid
      else hi = mid
    }
    rgb = oklchToLinearRgb(L, lo, h)
  }
  return '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, fromLinear(c))) * 255).toString(16).padStart(2, '0')).join('')
}

// Returns { role: hex } for a primary color. Low-chroma primaries produce muted or grayscale art.
export function palette(primary) {
  const [, c0, h] = hexToOklch(primary)
  const k = Math.min(c0 / 0.13, 1.2)
  const out = {}
  for (const [role, [L, C, dh]] of Object.entries(ROLES)) out[role] = oklchToHex(L, C * k, (h + dh + 360) % 360)
  return out
}

const PRIMARY_ATTR = /(<svg\b[^>]*?\sdata-primary=")([^"]*)(")/i
const HEX_ANY = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi

export function readPrimary(svgText) {
  const match = svgText.match(PRIMARY_ATTR)
  return match ? normalizeHex(match[2]) : null
}

// Recolors an artwork authored with palette(data-primary) to a new primary.
export function recolor(svgText, primary) {
  const from = readPrimary(svgText)
  const to = normalizeHex(primary)
  if (!from || !to) throw new Error('Artwork and target need a valid primary color')
  if (from === to) return svgText
  const oldPalette = palette(from)
  const newPalette = palette(to)
  const map = new Map()
  for (const role of Object.keys(ROLES)) if (!map.has(oldPalette[role])) map.set(oldPalette[role], newPalette[role])
  return svgText
    .replace(HEX_ANY, (hex) => map.get(normalizeHex(hex)) ?? hex)
    .replace(PRIMARY_ATTR, `$1${to}$3`)
}

const COLOR_ATTR = /\b(fill|stroke|stop-color|flood-color|lighting-color|color)\s*[=:]\s*"?([^";>]+)/gi

// Lists colors that are not palette roles, so recoloring would leave them behind.
export function strayColors(svgText) {
  const primary = readPrimary(svgText)
  if (!primary) return ['missing data-primary']
  const allowed = new Set([...Object.values(palette(primary)), ...FIXED])
  const stray = new Set()
  for (const [, , raw] of svgText.matchAll(COLOR_ATTR)) {
    const value = raw.trim().toLowerCase()
    if (value === 'none' || value === 'currentcolor' || value.startsWith('url(')) continue
    const hex = normalizeHex(value)
    if (!hex || !allowed.has(hex)) stray.add(value)
  }
  return [...stray]
}

// Development-time generation of the native color tokens from the web's semantic theme
// (web/src/styles/globals.css, owner-controlled). The app never imports web code at runtime: `npm run tokens`
// writes tokens.generated.ts and `npm test` fails when the generated file drifts from the web source.

export type Rgba = Readonly<{ r: number; g: number; b: number; a: number }>

/** oklch(L C H [/ A%]) → sRGB (0–255, clamped) with alpha 0–1. */
export function oklchToRgba(value: string): Rgba {
  const match = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)/.exec(value)
  if (!match) throw new Error(`Not an oklch() color: ${value}`)
  const L = Number(match[1]), C = Number(match[2]), H = (Number(match[3]) * Math.PI) / 180
  const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1)
  const a = C * Math.cos(H), b = C * Math.sin(H)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  const gamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
  const [r, g, bl] = linear.map((x) => Math.round(Math.min(1, Math.max(0, gamma(x))) * 255))
  return { r, g, b: bl, a: Math.round(alpha * 1000) / 1000 }
}

export const hex = ({ r, g, b, a }: Rgba) => {
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(Math.round(a * 255)) : ''}`.toUpperCase()
}

/** WCAG relative luminance of an opaque color. */
export function luminance({ r, g, b }: Rgba) {
  const lin = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export const contrast = (a: Rgba, b: Rgba) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** The `--name: value;` declarations of one CSS block selected by `selector` (first match). */
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`Missing ${selector} block`)
  const body = css.slice(start, css.indexOf('}', start))
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

/** The semantic tokens the app uses, by web name. */
export const TOKENS = [
  'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary', 'primary-foreground',
  'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'destructive', 'border', 'input',
  'ring', 'chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5',
] as const
export type TokenName = (typeof TOKENS)[number]
export type Palette = Readonly<Record<TokenName, string>>

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

export function paletteFrom(css: string): { light: Palette; dark: Palette } {
  const light = block(css, ':root'), dark = block(css, '.dark')
  const read = (source: Record<string, string>) =>
    Object.fromEntries(TOKENS.map((name) => [name, hex(oklchToRgba(source[name] ?? light[name]))])) as Palette
  return { light: read(light), dark: read(dark) }
}

const rgba = (value: string): Rgba => {
  const n = value.replace('#', '')
  return { r: parseInt(n.slice(0, 2), 16), g: parseInt(n.slice(2, 4), 16), b: parseInt(n.slice(4, 6), 16), a: n.length > 6 ? parseInt(n.slice(6, 8), 16) / 255 : 1 }
}
const mix = (a: Rgba, b: Rgba, t: number): Rgba => ({
  r: Math.round(a.r * t + b.r * (1 - t)), g: Math.round(a.g * t + b.g * (1 - t)), b: Math.round(a.b * t + b.b * (1 - t)), a: 1,
})
/** Moves `color` toward black or white until it reaches `ratio` against `on` (WCAG AA body text is 4.5). */
export function readable(color: Rgba, on: Rgba, ratio = 4.5): Rgba {
  const toward = luminance(on) > 0.5 ? { r: 0, g: 0, b: 0, a: 1 } : { r: 255, g: 255, b: 255, a: 1 }
  let current = color
  for (let t = 0; t <= 1 && contrast(current, on) < ratio; t += 0.02) current = mix(toward, color, t)
  return current
}

/**
 * The companion's rules on top of the web tokens (from the approved type.html):
 * - canvas: the page behind cards; pure black in dark mode, the web background in light mode;
 * - accent: Edra green for icons and fills (web primary in light, chart-2 in dark);
 * - accentText: the accent adjusted until it reaches 4.5:1 on cards and on the canvas;
 * - soft: the accent mixed 15% into the card, for icon wells and the live pill.
 */
export function derived(palette: Palette, mode: 'light' | 'dark') {
  const canvas = mode === 'dark' ? '#000000' : palette.background
  const accent = mode === 'dark' ? palette['chart-2'] : palette.primary
  const card = rgba(palette.card)
  const text = readable(readable(rgba(accent), card), rgba(canvas))
  return { canvas, accent, accentText: hex(text), soft: hex(mix(rgba(accent), card, 0.15)), danger: hex(readable(rgba(palette.destructive), card)) }
}

export function generate(css: string): string {
  const { light, dark } = paletteFrom(css)
  const object = (palette: Palette) =>
    `{\n${TOKENS.map((name) => `    ${camel(name)}: '${palette[name]}',`).join('\n')}\n  }`
  const extra = (values: Record<string, string>) => `{\n${Object.entries(values).map(([k, v]) => `    ${k}: '${v}',`).join('\n')}\n  }`
  return `// Generated by \`npm run tokens\` from web/src/styles/globals.css. Do not edit; \`npm test\` checks for drift.
export const webTokens = {
  light: ${object(light)},
  dark: ${object(dark)},
} as const

/** Companion rules derived from the tokens (see \`derived\` in tokens.build.ts). */
export const appTokens = {
  light: ${extra(derived(light, 'light'))},
  dark: ${extra(derived(dark, 'dark'))},
} as const
`
}

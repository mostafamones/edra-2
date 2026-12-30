// Renders the staff Edra mark (assets/Edra.icon/Assets/edra-staff.svg, the iPhone Icon Composer source) into the
// Android launcher and notification icons, with the pinned @resvg/resvg-js. Run from mobile/staff:
//   npm run sync:android-icons          writes assets/android/*.png
//   npm run sync:android-icons -- --check  fails when a committed PNG differs from a fresh render
// Colours follow the .icon file: brand green #258960 behind the light mark (#EDEDF8, display-p3 converted to sRGB).
// The mark is placed by measuring its rendered pixels, so the adaptive layers keep every part of it inside
// Android's 66dp safe-zone circle of the 108dp canvas whatever mask a launcher applies.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')
const outDir = join(root, 'assets/android')
const markSvg = readFileSync(join(root, 'assets/Edra.icon/Assets/edra-staff.svg'), 'utf8')
const BRAND_GREEN = '#258960'
const MARK_LIGHT = '#EDEDF8'
const viewBox = markSvg.match(/<svg[^>]*\sviewBox="0 0 ([\d.]+) ([\d.]+)"/)
if (!viewBox) throw new Error('edra-staff.svg needs a 0-origin view box')
const markInner = markSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

const render = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render()

/** The mark's opaque pixels: bounding box, its centre and the farthest pixel from that centre. */
function measure() {
  const { width, height, pixels } = render(markSvg, 1000)
  const unit = Number(viewBox[1]) / width
  let minX = width, minY = height, maxX = -1, maxY = -1
  const opaque = []
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 8) continue
      opaque.push(x, y)
      minX = Math.min(minX, x); maxX = Math.max(maxX, x)
      minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    }
  }
  const cx = (minX + maxX + 1) / 2
  const cy = (minY + maxY + 1) / 2
  let radius = 0
  for (let i = 0; i < opaque.length; i += 2) {
    const dx = Math.max(Math.abs(opaque[i] - cx), Math.abs(opaque[i] + 1 - cx))
    const dy = Math.max(Math.abs(opaque[i + 1] - cy), Math.abs(opaque[i + 1] + 1 - cy))
    radius = Math.max(radius, Math.hypot(dx, dy))
  }
  return { cx: cx * unit, cy: cy * unit, radius: radius * unit, extent: Math.max(maxX - minX + 1, maxY - minY + 1) * unit }
}

const mark = measure()
function placed({ canvas, scale, fill, background }) {
  const transform = `translate(${canvas / 2} ${canvas / 2}) scale(${scale}) translate(${-mark.cx} ${-mark.cy})`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas} ${canvas}">`,
    background ? `<rect width="${canvas}" height="${canvas}" fill="${background}"/>` : '',
    `<g fill="${fill}" transform="${transform}">${markInner}</g>`,
    '</svg>',
  ].join('')
}

// Adaptive layers: 108dp canvas, farthest mark point 30dp from the centre (the safe-zone radius is 33dp).
const adaptive = 30 / mark.radius
const OUTPUTS = [
  ['adaptive-foreground.png', placed({ canvas: 108, scale: adaptive, fill: MARK_LIGHT }), 1024],
  // Android 13+ themed icons use only the alpha channel; the system supplies the colours.
  ['adaptive-monochrome.png', placed({ canvas: 108, scale: adaptive, fill: '#FFFFFF' }), 1024],
  // Legacy launchers (API 24-25): full-bleed square at the proportions of the 72dp visible area.
  ['icon.png', placed({ canvas: 72, scale: adaptive, fill: MARK_LIGHT, background: BRAND_GREEN }), 1024],
  // Status-bar icon: 24dp, white on transparent, the mark within the 20dp live area.
  ['notification-icon.png', placed({ canvas: 24, scale: 20 / mark.extent, fill: '#FFFFFF' }), 96],
]

mkdirSync(outDir, { recursive: true })
const stale = []
for (const [name, svg, size] of OUTPUTS) {
  const png = render(svg, size).asPng()
  const file = join(outDir, name)
  if (check) {
    if (!existsSync(file) || !readFileSync(file).equals(png)) stale.push(name)
  } else writeFileSync(file, png)
}
if (stale.length) {
  console.error(`Stale Android icons (run npm run sync:android-icons): ${stale.join(', ')}`)
  process.exit(1)
}
console.log(check ? `${OUTPUTS.length} Android icons are current.` : `Rendered ${OUTPUTS.length} Android icons.`)

// Run `node scripts/artwork.mjs` after the approved Edra artwork export changes.
// Copy only public illustration assets and their pure color math. Metro stays self-contained.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const source = fileURLToPath(new URL('../../../web/src/lib/artwork/', import.meta.url))
const target = fileURLToPath(new URL('../src/design/artwork/', import.meta.url))
const header = '// Generated from Edra’s approved web artwork library by node scripts/artwork.mjs.\n'
const directory = join(source, 'svg')
const entries = readdirSync(directory, { recursive: true }).filter(name => name.endsWith('.svg')).sort().map(name => {
  const id = name.replaceAll('\\', '/').slice(0, -4)
  const svg = readFileSync(join(directory, name), 'utf8').trim()
  return `  ${JSON.stringify(id)}: ${JSON.stringify(svg)},`
})
function output(name, text) {
  const file = join(target, name)
  if (!process.argv.includes('--check')) return writeFileSync(file, text)
  if (readFileSync(file, 'utf8') !== text) throw new Error(`${name} is stale. Run node scripts/artwork.mjs`)
}
output('library.generated.ts', `${header}export const library: Record<string, string> = {\n${entries.join('\n')}\n}\n`)
output('palette.generated.ts', header + readFileSync(join(source, 'palette.ts'), 'utf8'))

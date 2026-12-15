#!/usr/bin/env node
// Local artwork gallery: browse agent artwork, preview it in any primary color, and record the owner's reviews.
// Usage: node artwork-gallery/serve.mjs          → http://127.0.0.1:4320
//        node artwork-gallery/serve.mjs --check  → validate every artwork file and exit
import { createServer } from 'node:http'
import { readFile, readdir, writeFile, rename } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeHex, readPrimary, recolor, strayColors } from './palette.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const artDir = join(root, 'artworks')
const reviewsFile = join(root, 'reviews.json')
const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_BYTES = 40_000

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

async function dirs(path) {
  try {
    return (await readdir(path, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function inspect(text, subjects, subject) {
  const problems = []
  const head = text.match(/<svg\b[^>]*>/i)?.[0] ?? ''
  const attr = (name) => head.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1]
  if (!head) problems.push('Not an SVG')
  if (attr('viewBox') !== '0 0 200 200') problems.push('viewBox must be "0 0 200 200"')
  if (!attr('data-title')?.trim()) problems.push('Missing data-title')
  if (!readPrimary(text)) problems.push('Missing or invalid data-primary (use #rrggbb)')
  else {
    const stray = strayColors(text)
    if (stray.length) problems.push(`Colors outside the palette: ${stray.slice(0, 6).join(', ')}`)
  }
  if (!subjects.some((s) => s.id === subject)) problems.push(`Unknown subject "${subject}"`)
  if (/<script\b|\son[a-z]+\s*=/i.test(text)) problems.push('Scripts and event handlers are not allowed')
  if (/<(image|foreignObject)\b/i.test(text)) problems.push('Embedded images and foreignObject are not allowed')
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/i.test(text)) problems.push('Unescaped "&" makes the SVG invalid XML; write "and" or "&amp;"')
  if (/<text\b/i.test(text)) problems.push('Draw letters as paths; <text> depends on installed fonts')
  if (/(?:xlink:)?href\s*=\s*"(?!#)/i.test(text) || /url\((?!#)/i.test(text)) problems.push('External references are not allowed')
  if (Buffer.byteLength(text) > MAX_BYTES) problems.push(`Larger than ${MAX_BYTES / 1000} KB`)
  return { title: attr('data-title') ?? '', primary: readPrimary(text), problems }
}

async function scan() {
  const subjects = await readJson(join(root, 'subjects.json'), [])
  const artworks = []
  const skipped = []
  for (const agent of await dirs(artDir)) {
    for (const subject of await dirs(join(artDir, agent))) {
      for (const file of (await readdir(join(artDir, agent, subject))).sort()) {
        if (!file.endsWith('.svg')) continue
        const slug = file.slice(0, -4)
        const id = `${agent}/${subject}/${slug}`
        if (![agent, subject, slug].every((s) => SEGMENT.test(s))) {
          skipped.push(`${id}.svg: use lowercase-hyphenated folder and file names`)
          continue
        }
        const text = await readFile(join(artDir, agent, subject, file), 'utf8')
        artworks.push({ id, agent, subject, slug, ...inspect(text, subjects, subject) })
      }
    }
  }
  return { subjects, artworks, skipped }
}

let writing = Promise.resolve()
function saveReview(id, status) {
  writing = writing.then(async () => {
    const reviews = await readJson(reviewsFile, {})
    if (status === 'pending') delete reviews[id]
    else reviews[id] = { status, reviewedAt: new Date().toISOString() }
    const sorted = Object.fromEntries(Object.entries(reviews).sort(([a], [b]) => a.localeCompare(b)))
    const tmp = reviewsFile + '.tmp'
    await writeFile(tmp, JSON.stringify(sorted, null, 2) + '\n')
    await rename(tmp, reviewsFile)
    return sorted
  })
  return writing
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra })
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
}

async function readBody(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 10_000) throw Object.assign(new Error('Body too large'), { status: 413 })
  }
  return JSON.parse(body || '{}')
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const path = url.pathname

  if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
    return send(res, 200, await readFile(join(root, 'index.html')), 'text/html; charset=utf-8')
  }
  if (req.method === 'GET' && path === '/palette.mjs') {
    return send(res, 200, await readFile(join(root, 'palette.mjs')), 'text/javascript; charset=utf-8')
  }
  if (req.method === 'GET' && path === '/api/gallery') {
    const { subjects, artworks, skipped } = await scan()
    return send(res, 200, { subjects, artworks, skipped, reviews: await readJson(reviewsFile, {}) })
  }
  if (req.method === 'GET' && path === '/api/approved') {
    const { artworks } = await scan()
    const reviews = await readJson(reviewsFile, {})
    return send(res, 200, artworks.filter((a) => reviews[a.id]?.status === 'approved' && !a.problems.length))
  }
  if (req.method === 'POST' && path === '/api/reviews') {
    const { id, status } = await readBody(req)
    if (!['approved', 'rejected', 'pending'].includes(status)) return send(res, 400, { error: 'Invalid status' })
    const { artworks } = await scan()
    if (!artworks.some((a) => a.id === id)) return send(res, 404, { error: 'Unknown artwork' })
    return send(res, 200, { reviews: await saveReview(id, status) })
  }
  const art = path.match(/^\/art\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)\.svg$/)
  if (req.method === 'GET' && art) {
    const [, agent, subject, slug] = art
    if (![agent, subject, slug].every((s) => SEGMENT.test(s))) return send(res, 404, { error: 'Not found' })
    let text
    try {
      text = await readFile(join(artDir, agent, subject, slug + '.svg'), 'utf8')
    } catch {
      return send(res, 404, { error: 'Not found' })
    }
    const primary = url.searchParams.get('primary')
    if (primary) {
      if (!normalizeHex(primary)) return send(res, 400, { error: 'primary must be #rrggbb' })
      text = recolor(text, primary)
    }
    return send(res, 200, text, 'image/svg+xml; charset=utf-8', { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" })
  }
  return send(res, 404, { error: 'Not found' })
}

if (process.argv.includes('--check')) {
  const { artworks, skipped } = await scan()
  const reviews = await readJson(reviewsFile, {})
  const failures = [...skipped, ...artworks.flatMap((a) => a.problems.map((p) => `${a.id}: ${p}`))]
  const orphans = Object.keys(reviews).filter((id) => !artworks.some((a) => a.id === id))
  for (const line of failures) console.error('✗ ' + line)
  for (const id of orphans) console.warn(`! reviews.json mentions missing artwork ${id}`)
  console.log(`${artworks.length} artworks checked, ${failures.length} problems`)
  process.exit(failures.length ? 1 : 0)
}

const port = Number(process.env.PORT ?? 4320)
createServer((req, res) =>
  handle(req, res).catch((error) => send(res, error.status ?? 500, { error: error.message })),
).listen(port, '127.0.0.1', () => console.log(`Artwork gallery → http://127.0.0.1:${port}`))

#!/usr/bin/env node
// End-to-end smoke test for the headless Joplin engine.
// Runs the real host with the fetched runtime and exercises every core operation.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const runtime = join(root, 'engine', 'runtime')
const host = join(root, 'engine', 'host.cjs')
const profile = join(root, '.data', 'smoke-profile')

if (!existsSync(join(runtime, 'node', 'bin', 'node'))) {
  console.error('engine-smoke: runtime missing; run scripts/fetch-runtime.sh on Linux x86_64')
  process.exit(1)
}

rmSync(profile, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const child = spawn(join(runtime, 'node', 'bin', 'node'), [host], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, NODE_ENV: 'production' },
})

let nextId = 1
const pending = new Map()
const lines = createInterface({ input: child.stdout })
lines.on('line', (line) => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  const entry = pending.get(message.id)
  if (!entry) return
  pending.delete(message.id)
  if (message.ok) entry.resolve(message.result)
  else entry.reject(Object.assign(new Error(message.error.message), { code: message.error.code }))
})

let stderr = ''
child.stderr.on('data', (chunk) => {
  stderr += chunk
})
child.on('exit', (code) => {
  for (const entry of pending.values()) entry.reject(new Error(`engine exited with ${code}`))
  pending.clear()
})

function call(op, args = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`timeout: ${op}`))
    }, 60_000)
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value) },
      reject: (error) => { clearTimeout(timer); reject(error) },
    })
    child.stdin.write(`${JSON.stringify({ id, op, args })}\n`)
  })
}

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

const checks = []
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail })
  if (!condition) throw new Error(`check failed: ${name} ${detail}`)
}

try {
  const init = await call('init', { profileDir: profile })
  check('init', init.appVersion === '3.7.1', init.appVersion)

  const notebook = await call('notebooks.create', { title: 'Smoke notebook' })
  check('notebook create', notebook.id)

  const note = await call('notes.create', {
    notebookId: notebook.id,
    title: 'Smoke note',
    body: '# Smoke\n\nEngine body.',
  })
  check('note create', note.id)

  const tag = await call('tags.add', { noteId: note.id, title: 'smoke' })
  check('tag add', tag.id)

  const resource = await call('resources.add', {
    noteId: note.id,
    fileName: 'pixel.png',
    mime: 'image/png',
    base64: png.toString('base64'),
  })
  check('resource add', resource.id, resource.mime)

  const resourceFile = await call('resources.file', { id: resource.id })
  check('resource file', existsSync(resourceFile.file) && statSync(resourceFile.file).size === png.length)

  const loaded = await call('notes.get', { id: note.id })
  check('note body', loaded.body.includes('Engine body.'))
  check('note tag', loaded.tags.some((item) => item.title === 'smoke'))
  check('note resource', loaded.resources.some((item) => item.id === resource.id))

  const found = await call('notes.list', { query: 'Engine body' })
  check('search', found.items.some((item) => item.id === note.id), String(found.total))

  const exported = await call('export.jex', { targetDir: join(root, '.data', 'smoke-export') })
  check('export', existsSync(exported.file) && exported.size > 0, String(exported.size))

  const counts = await call('stats')
  check('stats', counts.notes === 1 && counts.notebooks === 1 && counts.resources === 1, JSON.stringify(counts))

  await call('shutdown')
  console.log(JSON.stringify({ ok: true, checks, profile }, null, 2))
} catch (error) {
  await new Promise((resolve) => child.once('exit', resolve))
  console.error(JSON.stringify({ ok: false, error: error.message, stderr: stderr.slice(-4000), checks }, null, 2))
  process.exit(1)
}

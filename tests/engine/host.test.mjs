// Engine host contract tests. Run on Linux with:
//   node --test tests/engine/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCleanProtocol, runtimeAvailable, startHost } from './helpers.mjs'

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const skip = runtimeAvailable(root) ? false : 'engine/runtime missing; run scripts/fetch-runtime.sh on Linux x86_64'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function workdir() {
  return mkdtempSync(join(tmpdir(), 'joplin-engine-test-'))
}

test('engine host contract', { skip }, async (t) => {
  const base = workdir()
  const profile = join(base, 'profile')
  const host = await startHost(root, profile)
  const state = {}

  t.after(async () => {
    await host.stop()
    rmSync(base, { recursive: true, force: true })
  })

  await t.test('init is idempotent and reports the pin', async () => {
    const init = await host.call('init', { profileDir: profile })
    assert.equal(init.appVersion, '3.7.1')
    assert.equal(init.profileDir, profile)

    const counts = await host.call('stats')
    assert.deepEqual(
      { notebooks: counts.notebooks, notes: counts.notes, tags: counts.tags, resources: counts.resources },
      { notebooks: 0, notes: 0, tags: 0, resources: 0 },
    )
    assert.ok(counts.dbBytes > 0)
  })

  await t.test('notebooks create, update, nest and delete', async () => {
    const notebook = await host.call('notebooks.create', { title: 'Work' })
    assert.ok(notebook.id)
    assert.equal(notebook.title, 'Work')
    assert.equal(notebook.parentId, '')
    state.notebookId = notebook.id

    const child = await host.call('notebooks.create', { title: 'Child', parentId: notebook.id })
    assert.equal(child.parentId, notebook.id)

    const updated = await host.call('notebooks.update', { id: notebook.id, title: 'Work 2' })
    assert.equal(updated.title, 'Work 2')

    const listed = await host.call('notebooks.list')
    assert.equal(listed.find((item) => item.id === notebook.id).title, 'Work 2')
    assert.equal(listed.find((item) => item.id === child.id).parentId, notebook.id)

    await host.call('notebooks.delete', { id: child.id })
    const afterDelete = await host.call('notebooks.list')
    assert.equal(afterDelete.some((item) => item.id === child.id), false)
  })

  await t.test('notes create, update, search and delete', async () => {
    const note = await host.call('notes.create', {
      notebookId: state.notebookId,
      title: 'First note',
      body: 'alpha needle omega',
    })
    assert.ok(note.id)
    state.noteId = note.id

    const loaded = await host.call('notes.get', { id: note.id })
    assert.equal(loaded.title, 'First note')
    assert.equal(loaded.body, 'alpha needle omega')
    assert.equal(loaded.notebookId, state.notebookId)
    assert.equal(loaded.isTodo, false)

    const updated = await host.call('notes.update', {
      id: note.id,
      title: 'Renamed note',
      body: 'beta needle',
      isTodo: true,
      todoCompleted: true,
    })
    assert.equal(updated.id, note.id)

    const reloaded = await host.call('notes.get', { id: note.id })
    assert.equal(reloaded.title, 'Renamed note')
    assert.equal(reloaded.body, 'beta needle')
    assert.equal(reloaded.isTodo, true)
    assert.equal(reloaded.todoCompleted, true)

    const listed = await host.call('notes.list', { notebookId: state.notebookId })
    assert.ok(listed.total >= 1)
    assert.ok(listed.items.some((item) => item.id === note.id))

    const removed = await host.call('notes.create', { notebookId: state.notebookId, title: 'Remove me' })
    await host.call('notes.delete', { id: removed.id, permanent: true })
    await assert.rejects(host.call('notes.get', { id: removed.id }), (error) => error.code === 'ENOENT')
  })

  await t.test('search returns an excerpt around the match', async () => {
    const note = await host.call('notes.create', {
      notebookId: state.notebookId,
      title: 'Searchable',
      body: `${'filler '.repeat(40)}unique-marker-tail`,
    })
    const found = await host.call('notes.list', { query: 'unique-marker-tail' })
    const item = found.items.find((entry) => entry.id === note.id)
    assert.ok(item, 'note is in search results')
    assert.ok(item.excerpt.includes('unique-marker-tail'), item.excerpt)
  })

  await t.test('search sees a note edited just before the query', async () => {
    const note = await host.call('notes.create', {
      notebookId: state.notebookId,
      title: 'Edited note',
      body: 'before the edit',
    })
    await host.call('notes.update', { id: note.id, body: 'after the edit freshword' })
    const found = await host.call('notes.list', { query: 'freshword' })
    assert.ok(found.items.some((item) => item.id === note.id), JSON.stringify(found))
  })

  await t.test('Chinese search uses the nonlatin path', async () => {
    const note = await host.call('notes.create', {
      notebookId: state.notebookId,
      title: '中文笔记',
      body: '这是一个用于搜索的中文段落，包含独特词条火星计划。',
    })
    const found = await host.call('notes.list', { query: '火星计划' })
    const item = found.items.find((entry) => entry.id === note.id)
    assert.ok(item, 'Chinese note is in search results')
    assert.ok(item.excerpt.includes('火星计划'), item.excerpt)
  })

  await t.test('tags add, list and remove', async () => {
    const tag = await host.call('tags.add', { noteId: state.noteId, title: 'engine-test' })
    assert.ok(tag.id)
    assert.equal(tag.title, 'engine-test')

    const note = await host.call('notes.get', { id: state.noteId })
    assert.ok(note.tags.some((item) => item.id === tag.id && item.title === 'engine-test'))

    const tags = await host.call('tags.list')
    assert.ok(tags.find((item) => item.id === tag.id).noteCount >= 1)

    await host.call('tags.remove', { noteId: state.noteId, tagId: tag.id })
    const after = await host.call('notes.get', { id: state.noteId })
    assert.equal(after.tags.some((item) => item.id === tag.id), false)
  })

  await t.test('resources add, read and delete', async () => {
    const resource = await host.call('resources.add', {
      noteId: state.noteId,
      fileName: 'pixel.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    })
    assert.ok(resource.id)
    assert.equal(resource.title, 'pixel.png')
    assert.equal(resource.mime, 'image/png')
    assert.equal(resource.size, png.length)

    const file = await host.call('resources.file', { id: resource.id })
    assert.ok(existsSync(file.file))
    assert.equal(statSync(file.file).size, png.length)

    const note = await host.call('notes.get', { id: state.noteId })
    assert.ok(note.resources.some((item) => item.id === resource.id))

    await host.call('resources.delete', { id: resource.id })
    assert.equal(existsSync(file.file), false)
    await assert.rejects(host.call('resources.file', { id: resource.id }), (error) => error.code === 'ENOENT')
  })

  await t.test('export.jex writes a non-empty archive', async () => {
    const targetDir = join(base, 'exports')
    const exported = await host.call('export.jex', { targetDir })
    assert.ok(exported.file.endsWith('.jex'))
    assert.ok(existsSync(exported.file))
    assert.ok(exported.size > 0)
    assert.equal(statSync(exported.file).size, exported.size)
  })

  await t.test('export.jex can target one notebook', async () => {
    const notebookA = await host.call('notebooks.create', { title: 'Export A' })
    const notebookB = await host.call('notebooks.create', { title: 'Export B' })
    const noteA = await host.call('notes.create', { notebookId: notebookA.id, title: 'A note', body: 'a' })
    const noteB = await host.call('notes.create', { notebookId: notebookB.id, title: 'B note', body: 'b' })

    const exported = await host.call('export.jex', {
      targetDir: join(base, 'export-one'),
      notebookId: notebookA.id,
    })
    const listing = execFileSync('tar', ['-tf', exported.file], { encoding: 'utf8' })
    assert.ok(listing.includes(`${notebookA.id}.md`), 'target notebook is exported')
    assert.ok(listing.includes(`${noteA.id}.md`), 'target note is exported')
    assert.equal(listing.includes(`${notebookB.id}.md`), false, 'other notebook is not exported')
    assert.equal(listing.includes(`${noteB.id}.md`), false, 'other note is not exported')
  })

  await t.test('stats counts match the profile', async () => {
    const before = await host.call('stats')
    const notebook = await host.call('notebooks.create', { title: 'Stats notebook' })
    const note = await host.call('notes.create', { notebookId: notebook.id, title: 'Stats note', body: 'stats body' })
    const tag = await host.call('tags.add', { noteId: note.id, title: `stats-${Date.now()}` })
    const resource = await host.call('resources.add', {
      noteId: note.id,
      fileName: 'stats.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    })
    const after = await host.call('stats')

    assert.equal(after.notebooks, before.notebooks + 1)
    assert.equal(after.notes, before.notes + 1)
    assert.equal(after.tags, before.tags + 1)
    assert.equal(after.resources, before.resources + 1)
    assert.ok(after.dbBytes > 0)
    assert.ok(tag.id && resource.id)
  })

  await t.test('unknown operations and invalid arguments are errors, not crashes', async () => {
    await assert.rejects(host.call('does.not.exist'), (error) => error.code === 'EUNSUPPORTED')
    await assert.rejects(host.call('notebooks.create', {}), (error) => error.code === 'EINVAL')
    await assert.rejects(host.call('notes.create', { notebookId: 42 }), (error) => error.code === 'EINVAL')

    const counts = await host.call('stats')
    assert.ok(counts.notes >= 0)
  })

  await t.test('a second host on the same profile fails with ECONFLICT', async () => {
    const second = await startHost(root, profile, { init: false })
    try {
      await assert.rejects(second.call('init', { profileDir: profile }), (error) => error.code === 'ECONFLICT')
      assert.equal(second.protocolViolations.length, 0)
    } finally {
      await second.stop({ shutdown: false })
    }
    // The first host still owns the profile and keeps answering.
    const counts = await host.call('stats')
    assert.ok(counts.notes >= 0)
  })

  await t.test('stdout carried only protocol JSON', async () => {
    assertCleanProtocol(host)
  })
})

test('stale profile lock is recovered', { skip }, async (t) => {
  const base = workdir()
  const profile = join(base, 'profile')
  mkdirSync(profile, { recursive: true })
  // A pid that cannot be running, left behind by a previous SIGKILL.
  writeFileSync(join(profile, '.app-engine.lock'), JSON.stringify({ pid: 2147483646, startedAt: Date.now() }))

  const host = await startHost(root, profile)
  try {
    const counts = await host.call('stats')
    assert.equal(counts.notes, 0)
    const lock = JSON.parse(readFileSync(join(profile, '.app-engine.lock'), 'utf8'))
    assert.notEqual(lock.pid, 2147483646)
    assert.ok(lock.pid > 0)
  } finally {
    await host.stop()
    rmSync(base, { recursive: true, force: true })
  }
})

test('SIGKILL leaves a lock that the next host recovers', { skip }, async (t) => {
  const base = workdir()
  const profile = join(base, 'profile')
  const first = await startHost(root, profile)
  first.child.kill('SIGKILL')
  await first.waitForExit()
  first.lines.close()
  assert.ok(existsSync(join(profile, '.app-engine.lock')))

  const second = await startHost(root, profile)
  try {
    const counts = await second.call('stats')
    assert.equal(counts.notes, 0)
  } finally {
    await second.stop()
    rmSync(base, { recursive: true, force: true })
  }
})

function readResourceTitle(dbPath, id) {
  const requireRuntime = createRequire(join(root, 'engine', 'runtime', 'app', 'package.json'))
  const sqlite3 = requireRuntime('sqlite3')
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY, (error) => {
      if (error) return reject(error)
      db.get('SELECT title FROM resources WHERE id = ?', [id], (queryError, row) => {
        db.close()
        if (queryError) reject(queryError)
        else resolve(row?.title)
      })
    })
  })
}

test('resource title survives a restart', { skip }, async () => {
  const base = workdir()
  const profile = join(base, 'profile')
  let host = await startHost(root, profile)
  let noteId
  let resourceId
  try {
    const notebook = await host.call('notebooks.create', { title: 'Restart' })
    const note = await host.call('notes.create', { notebookId: notebook.id, title: 'Restart note' })
    noteId = note.id
    const resource = await host.call('resources.add', {
      noteId,
      fileName: 'restart-image.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    })
    resourceId = resource.id
    assert.equal(resource.title, 'restart-image.png')

    await host.stop()
    host = null

    // Read the stored value directly, not through the host that wrote it.
    const storedTitle = await readResourceTitle(join(profile, 'database.sqlite'), resourceId)
    assert.equal(storedTitle, 'restart-image.png')

    host = await startHost(root, profile)
    const loaded = await host.call('notes.get', { id: noteId })
    assert.equal(loaded.resources.find((item) => item.id === resourceId).title, 'restart-image.png')
  } finally {
    if (host) await host.stop()
    rmSync(base, { recursive: true, force: true })
  }
})

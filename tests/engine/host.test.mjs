// Engine host contract tests. Run on Linux with:
//   node --test tests/engine/host.test.mjs
// Node 22 rejects a directory argument to --test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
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

  await t.test('notebooks.create rejects a duplicate title', async () => {
    const first = await host.call('notebooks.create', { title: 'Duplicate' })
    await assert.rejects(
      host.call('notebooks.create', { title: 'Duplicate' }),
      (error) => error.code === 'ECONFLICT',
    )
    // The same title under another parent is a different notebook.
    const nested = await host.call('notebooks.create', { title: 'Duplicate', parentId: first.id })
    assert.equal(nested.parentId, first.id)
    // A deleted notebook no longer holds the title.
    await host.call('notebooks.delete', { id: first.id })
    const again = await host.call('notebooks.create', { title: 'Duplicate' })
    assert.ok(again.id)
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

  await t.test('search keeps the note title case after FTS sync', async () => {
    const note = await host.call('notes.create', {
      notebookId: state.notebookId,
      title: 'Mixed Case Title',
      body: 'case marker',
    })
    const first = await host.call('notes.list', { query: 'Mixed' })
    const firstItem = first.items.find((entry) => entry.id === note.id)
    assert.ok(firstItem, 'note is in search results')
    assert.equal(firstItem.title, 'Mixed Case Title')

    // Each notes.list call runs syncTables(). The second call proves the title
    // still comes from the note table once the FTS row is indexed again.
    await host.call('notes.list', { query: 'case marker' })
    const second = await host.call('notes.list', { query: 'Mixed' })
    const secondItem = second.items.find((entry) => entry.id === note.id)
    assert.ok(secondItem, 'note is still in search results')
    assert.equal(secondItem.title, 'Mixed Case Title')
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

// Audit fixtures use their own profile so every count in a report is exact.
async function withAuditFixture(t) {
  const base = workdir()
  const profile = join(base, 'profile')
  const host = await startHost(root, profile)
  t.after(async () => {
    await host.stop()
    rmSync(base, { recursive: true, force: true })
  })
  return { base, profile, host }
}

function profileSnapshot(dir, prefix = '') {
  const entries = readdirSync(dir, { withFileTypes: true })
  const output = []
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    const absolute = join(dir, entry.name)
    if (entry.isDirectory()) {
      output.push(`${relative}/`)
      output.push(...profileSnapshot(absolute, relative))
    } else if (entry.isFile()) {
      output.push(`${relative}:${statSync(absolute).size}`)
    }
  }
  return output.sort()
}

function* stringsIn(value) {
  if (typeof value === 'string') {
    yield value
  } else if (Array.isArray(value)) {
    for (const item of value) yield* stringsIn(item)
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) yield* stringsIn(item)
  }
}

test('audit operations', { skip }, async (t) => {
  const shared = {}

  await t.test('audit.links reports missing note and resource targets', async (t) => {
    const { host } = await withAuditFixture(t)
    const notebook = await host.call('notebooks.create', { title: 'Links' })
    const noteA = await host.call('notes.create', { notebookId: notebook.id, title: 'Links A', body: '' })
    const noteB = await host.call('notes.create', { notebookId: notebook.id, title: 'Links B', body: '' })
    await host.call('notes.create', { notebookId: notebook.id, title: 'Links C', body: 'no links here' })
    const resource = await host.call('resources.add', {
      noteId: noteA.id,
      fileName: 'pixel.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    })
    const missingNoteId = '0'.repeat(32)
    const missingResourceId = 'f'.repeat(32)
    await host.call('notes.update', {
      id: noteA.id,
      body: [
        `[valid note](:/${noteB.id})`,
        `[valid resource](:/${resource.id})`,
        `![missing image](:/${missingResourceId})`,
      ].join('\n'),
    })
    await host.call('notes.update', {
      id: noteB.id,
      body: `[missing note](:/${missingNoteId})`,
    })

    const result = await host.call('audit.links')
    assert.equal(result.checkedNotes, 3)
    assert.equal(result.total, 2)
    assert.equal(result.broken.length, 2)
    const byTarget = new Map(result.broken.map((item) => [item.targetId, item]))
    assert.deepEqual(byTarget.get(missingNoteId), {
      noteId: noteB.id,
      title: 'Links B',
      targetId: missingNoteId,
      targetType: 'note',
      reason: 'missing',
    })
    assert.deepEqual(byTarget.get(missingResourceId), {
      noteId: noteA.id,
      title: 'Links A',
      targetId: missingResourceId,
      targetType: 'resource',
      reason: 'missing',
    })
  })

  await t.test('audit.attachments reports missing, mismatched and orphan files', async (t) => {
    const { host, profile } = await withAuditFixture(t)
    const notebook = await host.call('notebooks.create', { title: 'Attachments' })
    const note = await host.call('notes.create', { notebookId: notebook.id, title: 'Attachments note', body: '' })
    const resources = []
    for (const name of ['one.png', 'two.png', 'three.png']) {
      resources.push(await host.call('resources.add', {
        noteId: note.id,
        fileName: name,
        mime: 'image/png',
        base64: png.toString('base64'),
      }))
    }
    const files = []
    for (const resource of resources) {
      files.push((await host.call('resources.file', { id: resource.id })).file)
    }
    rmSync(files[0])
    writeFileSync(files[1], Buffer.alloc(1))
    const strayName = 'a'.repeat(32)
    const stray = join(profile, 'resources', strayName)
    writeFileSync(stray, 'stray')
    t.after(() => rmSync(stray, { force: true }))

    const result = await host.call('audit.attachments')
    assert.equal(result.resources, 3)
    assert.equal(result.missing, 1)
    assert.equal(result.mismatched, 1)
    assert.equal(result.orphaned, 1)
    assert.equal(result.items.length, 3)
    const problems = new Map(result.items.map((item) => [item.id, item.problem]))
    assert.equal(problems.get(resources[0].id), 'missing_file')
    assert.equal(problems.get(resources[1].id), 'size_mismatch')
    assert.equal(problems.get(strayName), 'orphan_file')
    assert.equal(result.items.find((item) => item.id === strayName).title, '')
  })

  await t.test('audit.tags counts usage, unused tags and untagged notes', async (t) => {
    const { host } = await withAuditFixture(t)
    const notebook = await host.call('notebooks.create', { title: 'Tags' })
    const taggedBoth = await host.call('notes.create', { notebookId: notebook.id, title: 'Tagged both', body: '' })
    const taggedOne = await host.call('notes.create', { notebookId: notebook.id, title: 'Tagged one', body: '' })
    await host.call('notes.create', { notebookId: notebook.id, title: 'Untagged one', body: '' })
    await host.call('notes.create', { notebookId: notebook.id, title: 'Untagged two', body: '' })

    const alpha = await host.call('tags.add', { noteId: taggedBoth.id, title: 'Alpha' })
    const beta = await host.call('tags.add', { noteId: taggedBoth.id, title: 'Beta' })
    const gamma = await host.call('tags.add', { noteId: taggedBoth.id, title: 'Gamma' })
    await host.call('tags.add', { noteId: taggedOne.id, title: 'Alpha' })
    await host.call('tags.add', { noteId: taggedOne.id, title: 'Beta' })
    // Removing the last link leaves the tag row behind, so Gamma is unused.
    await host.call('tags.remove', { noteId: taggedBoth.id, tagId: gamma.id })

    const result = await host.call('audit.tags')
    assert.deepEqual(result.tags, [
      { id: alpha.id, title: 'Alpha', noteCount: 2 },
      { id: beta.id, title: 'Beta', noteCount: 2 },
      { id: gamma.id, title: 'Gamma', noteCount: 0 },
    ])
    assert.equal(result.unused, 1)
    assert.equal(result.untagged, 2)
  })

  await t.test('audit.duplicates groups notes with identical normalized content', async (t) => {
    const { host } = await withAuditFixture(t)
    const notebook = await host.call('notebooks.create', { title: 'Duplicates' })
    const first = await host.call('notes.create', {
      notebookId: notebook.id,
      title: 'Duplicate Note',
      body: 'Hello   World\nsecond   line',
    })
    const second = await host.call('notes.create', {
      notebookId: notebook.id,
      title: 'duplicate note',
      body: 'hello world second line',
    })
    await host.call('notes.create', {
      notebookId: notebook.id,
      title: 'Different note',
      body: 'hello world second line but different',
    })

    const result = await host.call('audit.duplicates')
    assert.equal(result.total, 1)
    assert.equal(result.duplicateNotes, 2)
    assert.equal(result.groups.length, 1)
    const group = result.groups[0]
    assert.match(group.hash, /^[0-9a-f]{64}$/)
    const expected = [
      { id: first.id, title: 'Duplicate Note' },
      { id: second.id, title: 'duplicate note' },
    ].sort((a, b) => (a.id < b.id ? -1 : 1))
    assert.deepEqual(group.noteIds, expected.map((note) => note.id))
    assert.deepEqual(group.titles, expected.map((note) => note.title))
  })

  await t.test('audit operations leave the profile unchanged', async (t) => {
    const { host, profile } = await withAuditFixture(t)
    const notebook = await host.call('notebooks.create', { title: 'Read only' })
    const note = await host.call('notes.create', {
      notebookId: notebook.id,
      title: 'Read only note',
      body: `[missing](:/${'0'.repeat(32)})`,
    })
    await host.call('tags.add', { noteId: note.id, title: 'readonly' })
    await host.call('resources.add', {
      noteId: note.id,
      fileName: 'readonly.png',
      mime: 'image/png',
      base64: png.toString('base64'),
    })
    // Drain pending search indexing, then let the one-shot startup timer fire
    // so no background write can land between the two snapshots.
    await host.call('notes.list', { query: 'readonly' })
    await new Promise((resolve) => setTimeout(resolve, 11_000))

    const statsBefore = await host.call('stats')
    const filesBefore = profileSnapshot(profile)
    shared.results = {
      links: await host.call('audit.links'),
      attachments: await host.call('audit.attachments'),
      tags: await host.call('audit.tags'),
      duplicates: await host.call('audit.duplicates'),
    }
    const statsAfter = await host.call('stats')
    const filesAfter = profileSnapshot(profile)
    assert.deepEqual(statsAfter, statsBefore)
    assert.deepEqual(filesAfter, filesBefore)
  })

  await t.test('audit results contain no filesystem paths', async () => {
    assert.ok(shared.results, 'read-only audit results exist')
    for (const [name, result] of Object.entries(shared.results)) {
      for (const value of stringsIn(result)) {
        assert.equal(value.startsWith('/'), false, `${name} returned a path: ${value}`)
      }
    }
  })
})

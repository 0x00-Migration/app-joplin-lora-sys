// End-to-end backend tests. They start the real server and the real Joplin
// engine host, so this file needs the Linux runtime under engine/runtime.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dataRoot = mkdtempSync(join(tmpdir(), 'joplin-backend-api-'))
process.env.ACDE_APP_DATA = dataRoot

const { default: app } = await import('../../server.ts')
const { engine } = await import('../../src/backend/engine/client.js')

const ONE_PIXEL_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
	'base64',
)

let server: ReturnType<typeof Bun.serve>
let base = ''

const unhandled: unknown[] = []
process.on('unhandledRejection', (reason) => {
	unhandled.push(reason)
})

beforeAll(() => {
	server = Bun.serve({ port: 0, fetch: app.fetch })
	base = `http://localhost:${server.port}`
})

afterAll(async () => {
	await engine.shutdown()
	await server.stop(true)
	rmSync(dataRoot, { recursive: true, force: true })
})

type CallOptions = {
	json?: unknown
	body?: BodyInit
	headers?: Record<string, string>
}

async function call(method: string, path: string, options: CallOptions = {}) {
	const headers: Record<string, string> = { ...options.headers }
	let body = options.body
	if (options.json !== undefined) {
		headers['content-type'] = 'application/json'
		body = JSON.stringify(options.json)
	}
	const response = await fetch(base + path, { method, headers, body })
	const bytes = new Uint8Array(await response.arrayBuffer())
	const text = new TextDecoder().decode(bytes)
	let parsed: any = null
	if (text) {
		try {
			parsed = JSON.parse(text)
		} catch {
			parsed = null
		}
	}
	return { status: response.status, headers: response.headers, bytes, text, body: parsed }
}

function isAlive(pid: number) {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

let notebookId = ''
let childNotebookId = ''
let noteId = ''
let tagId = ''
let resourceId = ''
let exportName = ''

test('GET /api/health starts the engine and reports version', async () => {
	const res = await call('GET', '/api/health')
	expect(res.status).toBe(200)
	expect(res.body.ok).toBe(true)
	expect(res.body.data.engine.state).toBe('ready')
	expect(res.body.data.engine.version).toMatch(/^\d+\.\d+\.\d+/)
}, 60_000)

test('an unknown route is 404 and a wrong method is 405', async () => {
	const missing = await call('GET', '/api/nope')
	expect(missing.status).toBe(404)
	expect(missing.body.error.code).toBe('ENOENT')

	const wrongMethod = await call('PUT', '/api/notebooks')
	expect(wrongMethod.status).toBe(405)
	expect(wrongMethod.headers.get('allow')).toBe('GET, POST')
	expect(wrongMethod.body.error.code).toBe('EUNSUPPORTED')
})

test('GET /api/notebooks starts empty', async () => {
	const res = await call('GET', '/api/notebooks')
	expect(res.status).toBe(200)
	expect(res.body).toEqual({ ok: true, data: [] })
}, 60_000)

test('POST /api/notebooks creates a notebook', async () => {
	const res = await call('POST', '/api/notebooks', { json: { title: 'Work' } })
	expect(res.status).toBe(200)
	expect(res.body.ok).toBe(true)
	expect(res.body.data.title).toBe('Work')
	expect(res.body.data.parentId).toBe('')
	expect(typeof res.body.data.id).toBe('string')
	notebookId = res.body.data.id
}, 60_000)

test('POST /api/notebooks requires a title', async () => {
	const res = await call('POST', '/api/notebooks', { json: {} })
	expect(res.status).toBe(400)
	expect(res.body).toEqual({ ok: false, error: { code: 'EINVAL', message: expect.any(String) } })
})

test('POST /api/notebooks creates a child notebook', async () => {
	const res = await call('POST', '/api/notebooks', { json: { title: 'Projects', parentId: notebookId } })
	expect(res.status).toBe(200)
	expect(res.body.data.parentId).toBe(notebookId)
	childNotebookId = res.body.data.id
}, 60_000)

test('PATCH /api/notebooks/:id renames a notebook', async () => {
	const res = await call('PATCH', `/api/notebooks/${notebookId}`, { json: { title: 'Work and life' } })
	expect(res.status).toBe(200)
	expect(res.body.data.id).toBe(notebookId)
	expect(res.body.data.title).toBe('Work and life')
}, 60_000)

test('PATCH /api/notebooks/:id maps an unknown id to 404', async () => {
	const res = await call('PATCH', '/api/notebooks/does-not-exist', { json: { title: 'x' } })
	expect(res.status).toBe(404)
	expect(res.body.error.code).toBe('ENOENT')
}, 60_000)

test('GET /api/notebooks lists both notebooks with counts', async () => {
	const res = await call('GET', '/api/notebooks')
	expect(res.status).toBe(200)
	const ids = res.body.data.map((notebook: { id: string }) => notebook.id)
	expect(ids).toContain(notebookId)
	expect(ids).toContain(childNotebookId)
	expect(res.body.data[0].noteCount).toBe(0)
}, 60_000)

test('DELETE /api/notebooks/:id deletes a notebook', async () => {
	const res = await call('DELETE', `/api/notebooks/${childNotebookId}`)
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual({ deleted: true })
}, 60_000)

test('POST /api/notes creates a note', async () => {
	const res = await call('POST', '/api/notes', {
		json: { notebookId, title: 'First note', body: '# Hello\n\nworld', isTodo: false },
	})
	expect(res.status).toBe(200)
	expect(typeof res.body.data.id).toBe('string')
	noteId = res.body.data.id
}, 60_000)

test('POST /api/notes requires notebookId and validates types', async () => {
	const missing = await call('POST', '/api/notes', { json: { title: 'x' } })
	expect(missing.status).toBe(400)
	expect(missing.body.error.code).toBe('EINVAL')

	const wrongType = await call('POST', '/api/notes', { json: { notebookId, isTodo: 'yes' } })
	expect(wrongType.status).toBe(400)
	expect(wrongType.body.error.code).toBe('EINVAL')
})

test('POST /api/notes rejects malformed JSON with 400', async () => {
	const res = await call('POST', '/api/notes', {
		body: '{"notebookId":',
		headers: { 'content-type': 'application/json' },
	})
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('POST /api/notes rejects a non-object JSON body with 400', async () => {
	const res = await call('POST', '/api/notes', { body: '[]', headers: { 'content-type': 'application/json' } })
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('a JSON body over the 6 MiB cap is rejected with 400', async () => {
	const oversized = `{"body":"${'a'.repeat(7 * 1024 * 1024)}"}`
	const res = await call('POST', '/api/notes', { body: oversized, headers: { 'content-type': 'application/json' } })
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
}, 30_000)

test('GET /api/notes/:id returns the note without absolute resource paths', async () => {
	const res = await call('GET', `/api/notes/${noteId}`)
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual(
		expect.objectContaining({
			id: noteId,
			title: 'First note',
			body: '# Hello\n\nworld',
			notebookId,
			isTodo: false,
			todoCompleted: false,
			tags: [],
			resources: [],
		}),
	)
}, 60_000)

test('GET /api/notes lists, filters and searches notes', async () => {
	const listed = await call('GET', `/api/notes?notebookId=${notebookId}&limit=10&offset=0`)
	expect(listed.status).toBe(200)
	expect(listed.body.data.total).toBe(1)
	expect(listed.body.data.items[0].id).toBe(noteId)

	const searched = await call('GET', `/api/notes?query=${encodeURIComponent('Hello')}`)
	expect(searched.status).toBe(200)
	expect(searched.body.data.items[0].id).toBe(noteId)
	expect(typeof searched.body.data.items[0].excerpt).toBe('string')

	const empty = await call('GET', '/api/notes?query=zzzz-no-match')
	expect(empty.status).toBe(200)
	expect(empty.body.data.items).toEqual([])
	expect(empty.body.data.total).toBe(0)
}, 60_000)

test('GET /api/notes rejects a non-integer limit with 400', async () => {
	const res = await call('GET', '/api/notes?limit=ten')
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('PATCH /api/notes/:id updates fields', async () => {
	const res = await call('PATCH', `/api/notes/${noteId}`, {
		json: { title: 'Renamed', body: 'updated body', isTodo: true, todoCompleted: true },
	})
	expect(res.status).toBe(200)
	expect(res.body.data.id).toBe(noteId)

	const fetched = await call('GET', `/api/notes/${noteId}`)
	expect(fetched.body.data.title).toBe('Renamed')
	expect(fetched.body.data.body).toBe('updated body')
	expect(fetched.body.data.isTodo).toBe(true)
	expect(fetched.body.data.todoCompleted).toBe(true)
}, 60_000)

test('POST /api/notes/:id/tags adds a tag', async () => {
	const res = await call('POST', `/api/notes/${noteId}/tags`, { json: { title: 'work' } })
	expect(res.status).toBe(200)
	expect(res.body.data.title).toBe('work')
	tagId = res.body.data.id
}, 60_000)

test('GET /api/tags lists the tag', async () => {
	const res = await call('GET', '/api/tags')
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual([expect.objectContaining({ id: tagId, title: 'work', noteCount: 1 })])
}, 60_000)

test('GET /api/notes/:id includes the tag', async () => {
	const res = await call('GET', `/api/notes/${noteId}`)
	expect(res.body.data.tags).toEqual([{ id: tagId, title: 'work' }])
}, 60_000)

test('DELETE /api/notes/:id/tags/:tagId removes the tag', async () => {
	const res = await call('DELETE', `/api/notes/${noteId}/tags/${tagId}`)
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual({ removed: true })

	const note = await call('GET', `/api/notes/${noteId}`)
	expect(note.body.data.tags).toEqual([])
}, 60_000)

test('POST /api/export rejects a format other than jex', async () => {
	const res = await call('POST', '/api/export', { json: { format: 'md' } })
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('POST /api/export writes a jex archive and returns a bare file name', async () => {
	const res = await call('POST', '/api/export', { json: { format: 'jex' } })
	expect(res.status).toBe(200)
	expect(res.body.data.file).toMatch(/\.jex$/)
	expect(res.body.data.file).not.toContain('/')
	expect(res.body.data.size).toBeGreaterThan(0)
	exportName = res.body.data.file
}, 60_000)

test('GET /api/export/:file downloads the archive bytes', async () => {
	const res = await call('GET', `/api/export/${encodeURIComponent(exportName)}`)
	expect(res.status).toBe(200)
	expect(res.headers.get('content-type')).toBe('application/zip')
	expect(res.headers.get('content-disposition')).toContain(exportName)
	expect(res.headers.get('content-disposition')).toMatch(/^attachment/)
	expect(res.bytes.byteLength).toBeGreaterThan(0)
}, 60_000)

test('GET /api/export/:file rejects path traversal', async () => {
	const res = await call('GET', '/api/export/..%2F..%2Fetc%2Fpasswd')
	expect(res.status).toBe(404)
	expect(res.body.error.code).toBe('ENOENT')
})

test('DELETE /api/notes/:id permanently deletes a note', async () => {
	const created = await call('POST', '/api/notes', { json: { notebookId, title: 'Disposable' } })
	const disposableId = created.body.data.id

	const res = await call('DELETE', `/api/notes/${disposableId}?permanent=1`)
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual({ deleted: true })

	const gone = await call('GET', `/api/notes/${disposableId}`)
	expect(gone.status).toBe(404)
	expect(gone.body.error.code).toBe('ENOENT')
}, 60_000)

test('GET /api/stats returns counters', async () => {
	const res = await call('GET', '/api/stats')
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual(
		expect.objectContaining({ notebooks: expect.any(Number), notes: expect.any(Number), tags: expect.any(Number) }),
	)
}, 60_000)

test('concurrent writes stay serialized and all succeed', async () => {
	const titles = Array.from({ length: 8 }, (_, index) => `Concurrent ${index}`)
	const results = await Promise.all(titles.map((title) => call('POST', '/api/notebooks', { json: { title } })))
	expect(results.every((result) => result.status === 200)).toBe(true)
	const ids = results.map((result) => result.body.data.id)
	expect(new Set(ids).size).toBe(titles.length)
}, 60_000)

test('the backend restarts the engine after the host is killed', async () => {
	const lock = join(dataRoot, 'profile', '.app-engine.lock')
	expect(existsSync(lock)).toBe(true)
	const pid = JSON.parse(readFileSync(lock, 'utf8')).pid as number
	expect(pid).toBeGreaterThan(0)

	process.kill(pid, 'SIGKILL')
	const deadline = Date.now() + 5_000
	while (isAlive(pid) && Date.now() < deadline) await Bun.sleep(50)

	const res = await call('GET', '/api/notebooks')
	expect(res.status).toBe(200)
	expect(Array.isArray(res.body.data)).toBe(true)

	const health = await call('GET', '/api/health')
	expect(health.body.data.engine.state).toBe('ready')
}, 60_000)

test('engine shutdown releases the profile lock', async () => {
	await engine.shutdown()
	expect(existsSync(join(dataRoot, 'profile', '.app-engine.lock'))).toBe(false)
}, 30_000)

test('no unhandled rejections reached the process', () => {
	expect(unhandled).toEqual([])
})

// Resource routes run last so a crash there still leaves the rest of the
// suite's results visible.
test('POST /api/notes/:id/resources rejects a MIME type outside the allowlist', async () => {
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: '<h1>no</h1>',
		headers: { 'content-type': 'text/html', 'x-file-name': 'page.html' },
	})
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('POST /api/notes/:id/resources requires x-file-name', async () => {
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png' },
	})
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('POST /api/notes/:id/resources rejects a body over 32 MiB', async () => {
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: new Uint8Array(32 * 1024 * 1024 + 1),
		headers: { 'content-type': 'image/png', 'x-file-name': 'big.png' },
	})
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
}, 60_000)

test('POST /api/notes/:id/resources stores the bytes', async () => {
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png', 'x-file-name': 'pixel.png' },
	})
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual(
		expect.objectContaining({ title: 'pixel.png', mime: 'image/png', size: ONE_PIXEL_PNG.byteLength }),
	)
	resourceId = res.body.data.id
}, 60_000)

test('POST /api/notes/:id/resources keeps a UTF-8 file name', async () => {
	const name = '中文图片测试.png'
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png', 'x-file-name': encodeURIComponent(name) },
	})
	expect(res.status).toBe(200)
	expect(res.body.data.title).toBe(name)
	const note = await call('GET', `/api/notes/${noteId}`)
	const stored = note.body.data.resources.find((item: { id: string }) => item.id === res.body.data.id)
	expect(stored.title).toBe(name)
}, 60_000)

test('POST /api/notes/:id/resources rejects a name that is not percent-encoded', async () => {
	const res = await call('POST', `/api/notes/${noteId}/resources`, {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png', 'x-file-name': '%E4%B8' },
	})
	expect(res.status).toBe(400)
	expect(res.body.error.code).toBe('EINVAL')
})

test('GET /api/notes/:id lists the resource without its absolute path', async () => {
	const res = await call('GET', `/api/notes/${noteId}`)
	expect(res.status).toBe(200)
	const resource = res.body.data.resources.find((item: { id: string }) => item.id === resourceId)
	expect(resource).toEqual(expect.objectContaining({ id: resourceId, mime: 'image/png' }))
	// The engine titles the resource from its timestamped temporary file.
	expect(resource.title).toMatch(/pixel\.png$/)
	expect(resource.file).toBeUndefined()
}, 60_000)

test('GET /api/resources/:id returns the original bytes', async () => {
	const res = await call('GET', `/api/resources/${resourceId}`)
	expect(res.status).toBe(200)
	expect(res.headers.get('content-type')).toBe('image/png')
	expect(res.headers.get('content-disposition')).toContain('pixel.png')
	expect(res.headers.get('x-content-type-options')).toBe('nosniff')
	expect(Buffer.from(res.bytes).equals(ONE_PIXEL_PNG)).toBe(true)
}, 60_000)

test('DELETE /api/resources/:id deletes the resource', async () => {
	const res = await call('DELETE', `/api/resources/${resourceId}`)
	expect(res.status).toBe(200)
	expect(res.body.data).toEqual({ deleted: true })

	const gone = await call('GET', `/api/resources/${resourceId}`)
	expect(gone.status).toBe(404)
	expect(gone.body.error.code).toBe('ENOENT')
}, 60_000)

test('POST /api/notes/:id/resources maps an unknown note to 404', async () => {
	const res = await call('POST', '/api/notes/does-not-exist/resources', {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png', 'x-file-name': 'pixel.png' },
	})
	expect(res.status).toBe(404)
	expect(res.body.error.code).toBe('ENOENT')
}, 60_000)

// The audit routes are read-only, so their fixture is built entirely through
// routes that already exist. It stays separate from the notes above because the
// resource tests delete their resource.
const BROKEN_NOTE_ID = '00000000000000000000000000000000'

type AuditFixture = {
	notebookId: string
	linkNoteId: string
	resourceId: string
	duplicateIds: string[]
}

let auditFixture: AuditFixture | null = null

async function ensureAuditFixture(): Promise<AuditFixture> {
	if (auditFixture) return auditFixture

	const notebook = await call('POST', '/api/notebooks', { json: { title: 'Audit' } })
	const notebookId = notebook.body.data.id

	const target = await call('POST', '/api/notes', {
		json: { notebookId, title: 'Link target', body: 'target body' },
	})
	const targetId = target.body.data.id

	// One valid internal link and one link to a note id that does not exist.
	const linkNote = await call('POST', '/api/notes', {
		json: {
			notebookId,
			title: 'Link source',
			body: `[target](:/${targetId})\n\n[missing](:/${BROKEN_NOTE_ID})`,
		},
	})
	const linkNoteId = linkNote.body.data.id

	await call('POST', '/api/notes', { json: { notebookId, title: 'Plain note', body: 'plain body' } })
	await call('POST', `/api/notes/${linkNoteId}/tags`, { json: { title: 'audit-tag' } })

	const resource = await call('POST', `/api/notes/${linkNoteId}/resources`, {
		body: ONE_PIXEL_PNG,
		headers: { 'content-type': 'image/png', 'x-file-name': 'audit.png' },
	})
	const resourceId = resource.body.data.id

	// Two notes with the same normalized title and body must form one group.
	const duplicateBody = 'identical duplicate body'
	const first = await call('POST', '/api/notes', {
		json: { notebookId, title: 'Duplicate', body: duplicateBody },
	})
	const second = await call('POST', '/api/notes', {
		json: { notebookId, title: 'Duplicate', body: duplicateBody },
	})

	auditFixture = {
		notebookId,
		linkNoteId,
		resourceId,
		duplicateIds: [first.body.data.id, second.body.data.id],
	}
	return auditFixture
}

function collectStrings(value: unknown, output: string[] = []): string[] {
	if (typeof value === 'string') output.push(value)
	else if (Array.isArray(value)) for (const item of value) collectStrings(item, output)
	else if (value && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, output)
	return output
}

function expectNoAbsolutePaths(data: unknown) {
	for (const value of collectStrings(data)) {
		expect(value).not.toContain('/home/')
		expect(value).not.toContain('/Users/')
		expect(value).not.toContain('.local/share')
	}
}

test('GET /api/audit/links reports the broken internal link', async () => {
	const fixture = await ensureAuditFixture()
	const res = await call('GET', '/api/audit/links')
	expect(res.status).toBe(200)
	const data = res.body.data
	expect(data).toEqual(
		expect.objectContaining({
			checkedNotes: expect.any(Number),
			broken: expect.any(Array),
			total: expect.any(Number),
		}),
	)
	expect(data.checkedNotes).toBeGreaterThanOrEqual(1)
	const forNote = data.broken.filter((entry: { noteId: string }) => entry.noteId === fixture.linkNoteId)
	expect(forNote.length).toBeGreaterThanOrEqual(1)
	expect(forNote[0]).toEqual(
		expect.objectContaining({ noteId: fixture.linkNoteId, targetId: BROKEN_NOTE_ID }),
	)
	expectNoAbsolutePaths(data)
}, 60_000)

test('GET /api/audit/attachments reports resource integrity', async () => {
	const fixture = await ensureAuditFixture()
	const res = await call('GET', '/api/audit/attachments')
	expect(res.status).toBe(200)
	const data = res.body.data
	expect(data).toEqual(
		expect.objectContaining({
			resources: expect.any(Number),
			missing: expect.any(Number),
			mismatched: expect.any(Number),
			orphaned: expect.any(Number),
			items: expect.any(Array),
		}),
	)
	expect(data.resources).toBeGreaterThanOrEqual(1)
	// The uploaded resource has its blob, so it is not a problem entry.
	expect(data.items.some((item: { id: string }) => item.id === fixture.resourceId)).toBe(false)
	expectNoAbsolutePaths(data)
}, 60_000)

test('GET /api/audit/tags counts tag usage', async () => {
	await ensureAuditFixture()
	const res = await call('GET', '/api/audit/tags')
	expect(res.status).toBe(200)
	const data = res.body.data
	expect(data).toEqual(
		expect.objectContaining({
			tags: expect.any(Array),
			untagged: expect.any(Number),
			unused: expect.any(Number),
		}),
	)
	const tag = data.tags.find((entry: { title: string }) => entry.title === 'audit-tag')
	expect(tag).toEqual(expect.objectContaining({ title: 'audit-tag', noteCount: expect.any(Number) }))
	expect(tag.noteCount).toBeGreaterThanOrEqual(1)
	expectNoAbsolutePaths(data)
}, 60_000)

test('GET /api/audit/duplicates groups identical notes', async () => {
	const fixture = await ensureAuditFixture()
	const res = await call('GET', '/api/audit/duplicates')
	expect(res.status).toBe(200)
	const data = res.body.data
	expect(data).toEqual(
		expect.objectContaining({
			groups: expect.any(Array),
			duplicateNotes: expect.any(Number),
			total: expect.any(Number),
		}),
	)
	const group = data.groups.find((entry: { noteIds: string[] }) =>
		fixture.duplicateIds.every((id) => entry.noteIds.includes(id)),
	)
	expect(group).toBeDefined()
	expect(group.noteIds).toEqual(expect.arrayContaining(fixture.duplicateIds))
	expectNoAbsolutePaths(data)
}, 60_000)

// HTTP route handlers. Each handler returns data for the {ok:true,data}
// envelope, or a Response for binary bodies.
import { basename, join } from 'node:path'
import { engine } from '../engine/client.js'
import { exportsDir } from '../paths.js'
import {
	MAX_JSON,
	MAX_UPLOAD,
	assertAllowedMime,
	bool,
	integer,
	normalizeMime,
	readCappedBytes,
	readJson,
	str,
} from './body.js'
import { HttpError, redact } from './errors.js'

const MAX_TITLE = 512
const MAX_BODY = 5_000_000
const MAX_TAG = 128
const MAX_FILE_NAME = 255

// Resource metadata carries the absolute blob path for the backend only. The
// page addresses resources by id through /api/resources/:id.
function publicNote(note) {
	if (!note || !Array.isArray(note.resources)) return note
	return {
		...note,
		resources: note.resources.map((resource) => {
			const { file, ...rest } = resource
			return rest
		}),
	}
}

async function health() {
	let stats
	try {
		// Calling stats starts the engine on the first poll, so the page's
		// readiness probe also performs the readiness probe.
		stats = await engine.call('stats')
	} catch {
		// The client records the failure in state/lastError.
	}
	const data = { engine: { state: engine.state, version: engine.version } }
	if (engine.lastError) data.engine.error = redact(engine.lastError)
	if (stats) data.stats = stats
	return data
}

async function listNotebooks() {
	return engine.call('notebooks.list')
}

async function createNotebook({ request }) {
	const body = await readJson(request)
	const args = { title: str(body.title, 'title', { required: true, max: MAX_TITLE }) }
	if (body.parentId !== undefined) args.parentId = str(body.parentId, 'parentId') || ''
	return engine.call('notebooks.create', args)
}

async function updateNotebook({ request, params }) {
	const body = await readJson(request)
	const args = { id: params.id }
	if (body.title !== undefined) args.title = str(body.title, 'title', { required: true, max: MAX_TITLE })
	if (body.parentId !== undefined) args.parentId = str(body.parentId, 'parentId') || ''
	return engine.call('notebooks.update', args)
}

async function deleteNotebook({ params }) {
	return engine.call('notebooks.delete', { id: params.id })
}

async function listNotes({ url }) {
	const args = {}
	const notebookId = url.searchParams.get('notebookId')
	if (notebookId) args.notebookId = notebookId
	const query = url.searchParams.get('query')
	if (query) args.query = query
	args.limit = integer(url.searchParams.get('limit'), 'limit', { min: 1, fallback: 50 })
	args.offset = integer(url.searchParams.get('offset'), 'offset', { min: 0, fallback: 0 })
	return engine.call('notes.list', args)
}

async function createNote({ request }) {
	const body = await readJson(request)
	const args = { notebookId: str(body.notebookId, 'notebookId', { required: true }) }
	if (body.title !== undefined) args.title = str(body.title, 'title', { max: MAX_TITLE })
	if (body.body !== undefined) args.body = str(body.body, 'body', { max: MAX_BODY })
	if (body.isTodo !== undefined) args.isTodo = bool(body.isTodo, 'isTodo')
	return engine.call('notes.create', args)
}

async function getNote({ params }) {
	return publicNote(await engine.call('notes.get', { id: params.id }))
}

async function updateNote({ request, params }) {
	const body = await readJson(request)
	const args = { id: params.id }
	if (body.title !== undefined) args.title = str(body.title, 'title', { max: MAX_TITLE })
	if (body.body !== undefined) args.body = str(body.body, 'body', { max: MAX_BODY })
	if (body.isTodo !== undefined) args.isTodo = bool(body.isTodo, 'isTodo')
	if (body.todoCompleted !== undefined) args.todoCompleted = bool(body.todoCompleted, 'todoCompleted')
	if (body.notebookId !== undefined) {
		args.notebookId = str(body.notebookId, 'notebookId', { required: true })
	}
	return engine.call('notes.update', args)
}

async function deleteNote({ url, params }) {
	return engine.call('notes.delete', { id: params.id, permanent: url.searchParams.get('permanent') === '1' })
}

async function listTags() {
	return engine.call('tags.list')
}

async function addTag({ request, params }) {
	const body = await readJson(request)
	const title = str(body.title, 'title', { required: true, max: MAX_TAG })
	// joplin 3.7 returns the NoteTag join row from addNoteTagByTitle (no title),
	// so read the note back to answer with the tag's own id and title.
	await engine.call('tags.add', { noteId: params.id, title })
	const note = await engine.call('notes.get', { id: params.id })
	const tags = Array.isArray(note.tags) ? note.tags : []
	const tag = tags.find((item) => item.title === title) || tags.find((item) => item.title?.toLowerCase() === title.toLowerCase())
	if (!tag) throw new HttpError(500, 'EIO', 'Tag was not attached to the note')
	return tag
}

async function removeTag({ params }) {
	return engine.call('tags.remove', { noteId: params.id, tagId: params.tagId })
}

// HTTP headers are decoded as Latin-1, so the page percent-encodes the name.
// Decode it back to the UTF-8 string before it reaches the engine.
function fileNameHeader(value) {
	const raw = str(value, 'x-file-name', { required: true })
	let decoded
	try {
		decoded = decodeURIComponent(raw)
	} catch {
		throw new HttpError(400, 'EINVAL', 'x-file-name must be percent-encoded')
	}
	return basename(str(decoded, 'x-file-name', { required: true, max: MAX_FILE_NAME }))
}

async function addResource({ request, params }) {
	const mime = normalizeMime(request.headers.get('content-type'))
	assertAllowedMime(mime)
	const fileName = fileNameHeader(request.headers.get('x-file-name'))
	if (!fileName) throw new HttpError(400, 'EINVAL', 'x-file-name must not be empty')
	const bytes = await readCappedBytes(request, MAX_UPLOAD, 'File')
	const result = await engine.call('resources.add', {
		noteId: params.id,
		fileName,
		mime,
		base64: Buffer.from(bytes).toString('base64'),
	})
	// The host names the temporary file with a timestamp and Joplin derives the
	// resource title from it; answer with the name the client actually sent.
	return { ...result, title: fileName }
}

async function getResource({ params }) {
	const resource = await engine.call('resources.file', { id: params.id })
	const file = Bun.file(resource.file)
	if (!(await file.exists())) throw new HttpError(404, 'ENOENT', 'Resource blob is missing')
	const title = resource.title || params.id
	return new Response(file, {
		headers: {
			'content-type': resource.mime || 'application/octet-stream',
			'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(title)}`,
			'content-length': String(file.size),
			'cache-control': 'private, max-age=60',
			'x-content-type-options': 'nosniff',
		},
	})
}

async function deleteResource({ params }) {
	return engine.call('resources.delete', { id: params.id })
}

async function exportJex({ request }) {
	const body = await readJson(request)
	if (body.format !== 'jex') throw new HttpError(400, 'EINVAL', 'Only the jex format is supported')
	const args = { targetDir: exportsDir() }
	if (body.notebookId !== undefined) args.notebookId = str(body.notebookId, 'notebookId', { required: true })
	const result = await engine.call('export.jex', args)
	// The engine writes an absolute path; the page gets a bare file name and
	// downloads it through /api/export/:file.
	return { file: basename(result.file), size: result.size }
}

async function downloadExport({ params }) {
	const name = params.file
	if (!name || name !== basename(name) || name.includes('\\') || name.startsWith('.') || !name.endsWith('.jex')) {
		throw new HttpError(404, 'ENOENT', 'Export not found')
	}
	const file = Bun.file(join(exportsDir(), name))
	if (!(await file.exists())) throw new HttpError(404, 'ENOENT', 'Export not found')
	return new Response(file, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="${name}"`,
			'content-length': String(file.size),
			'x-content-type-options': 'nosniff',
		},
	})
}

async function stats() {
	return engine.call('stats')
}

// The audit reports are read-only and computed by the host, which already owns
// the profile. The backend returns the engine data unchanged: no caching, no
// reshaping, and no filesystem paths.
async function auditLinks() {
	return engine.call('audit.links', {})
}

async function auditAttachments() {
	return engine.call('audit.attachments', {})
}

async function auditTags() {
	return engine.call('audit.tags', {})
}

async function auditDuplicates() {
	return engine.call('audit.duplicates', {})
}

export const routes = [
	{ path: '/api/health', methods: { GET: health } },
	{ path: '/api/notebooks', methods: { GET: listNotebooks, POST: createNotebook } },
	{ path: '/api/notebooks/:id', methods: { PATCH: updateNotebook, DELETE: deleteNotebook } },
	{ path: '/api/notes', methods: { GET: listNotes, POST: createNote } },
	{ path: '/api/notes/:id', methods: { GET: getNote, PATCH: updateNote, DELETE: deleteNote } },
	{ path: '/api/notes/:id/tags', methods: { POST: addTag } },
	{ path: '/api/notes/:id/tags/:tagId', methods: { DELETE: removeTag } },
	{ path: '/api/notes/:id/resources', methods: { POST: addResource } },
	{ path: '/api/resources/:id', methods: { GET: getResource, DELETE: deleteResource } },
	{ path: '/api/export', methods: { POST: exportJex } },
	{ path: '/api/export/:file', methods: { GET: downloadExport } },
	{ path: '/api/tags', methods: { GET: listTags } },
	{ path: '/api/stats', methods: { GET: stats } },
	{ path: '/api/audit/links', methods: { GET: auditLinks } },
	{ path: '/api/audit/attachments', methods: { GET: auditAttachments } },
	{ path: '/api/audit/tags', methods: { GET: auditTags } },
	{ path: '/api/audit/duplicates', methods: { GET: auditDuplicates } },
]

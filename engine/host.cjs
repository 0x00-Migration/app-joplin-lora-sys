// Headless Joplin engine host.
//
// Joplin's models are the only writer of the profile database. This process is
// spawned by the app backend and speaks newline-delimited JSON on stdio, so the
// engine never opens a listening port and the page never touches the database.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { createRequire } = require('node:module')

const APP_VERSION = '3.7.1'
const MAX_LINE_BYTES = 64 * 1024 * 1024
const MAX_RESOURCE_BYTES = 32 * 1024 * 1024
const KNOWN_CODES = new Set(['EINVAL', 'ENOENT', 'ECONFLICT', 'EIO', 'EUNSUPPORTED'])

// Joplin writes internal links as :/<id> and joplin://<id>. Ids are 32
// lowercase hex characters.
const LINK_PATTERN = /(?:joplin:\/\/|:\/)([0-9a-f]{32})(?![0-9a-fA-F])/g
const IMAGE_LINK_PATTERN = /!\[[^\]]*\]\((?:joplin:\/\/|:\/)([0-9a-f]{32})(?![0-9a-fA-F])/g
// A resource blob is <id> or <id>.<extension>; encrypted blobs use .crypted.
const RESOURCE_FILE_PATTERN = /^([0-9a-f]{32})(?:\.[^/]*)?$/

// Keep stdout for protocol frames only, including anything Joplin logs while
// the modules are being loaded.
console.log = (...args) => console.error(...args)
console.info = (...args) => console.error(...args)

const here = __dirname
const runtimeApp = path.join(here, 'runtime', 'app')
const requireEngine = createRequire(path.join(runtimeApp, 'package.json'))

function fail(code, message) {
	return { __error: true, code, message }
}

function isError(value) {
	return !!value && value.__error === true
}

function asString(value, field, { required = false, max = 0 } = {}) {
	if (value === undefined || value === null) {
		if (required) return fail('EINVAL', `${field} is required`)
		return undefined
	}
	if (typeof value !== 'string') return fail('EINVAL', `${field} must be a string`)
	if (required && !value.trim()) return fail('EINVAL', `${field} must not be empty`)
	if (max && value.length > max) return fail('EINVAL', `${field} is too long`)
	return value
}

function asBoolean(value, field) {
	if (value === undefined || value === null) return undefined
	if (typeof value !== 'boolean') return fail('EINVAL', `${field} must be a boolean`)
	return value
}

function normalizeError(error) {
	// ECONFLICT and EINVAL carry meaning for the backend; everything else that
	// is not a missing item is an internal engine failure.
	let code = 'EIO'
	if (error && KNOWN_CODES.has(error.code)) code = error.code
	else if (error && (error.status === 404 || error.code === 'ENOENT')) code = 'ENOENT'
	return { code, message: error instanceof Error ? error.message : String(error) }
}

let joplin = null

function loadJoplin() {
	if (joplin) return joplin

	const BaseApplication = requireEngine('@joplin/lib/BaseApplication').default
	const shimInitCli = requireEngine('joplin/utils/shimInitCli').default
	const Setting = requireEngine('@joplin/lib/models/Setting').default
	const Logger = requireEngine('@joplin/utils/Logger').default
	const FsDriverNode = requireEngine('@joplin/lib/fs-driver-node').default
	const initLib = requireEngine('@joplin/lib/initLib').default
	const nodeSqlite = requireEngine('sqlite3')
	const BaseItem = requireEngine('@joplin/lib/models/BaseItem').default
	const Resource = requireEngine('@joplin/lib/models/Resource').default
	const EncryptionService = requireEngine('@joplin/lib/services/e2ee/EncryptionService').default
	const FileApiDriverLocal = requireEngine('@joplin/lib/file-api-driver-local').default

	// @joplin/lib/registry exports { reg }, not a default export.
	const { reg } = requireEngine('@joplin/lib/registry')

	const models = {
		BaseApplication,
		Setting,
		Logger,
		initLib,
		shim: requireEngine('@joplin/lib/shim').default,
		reg,
		Folder: requireEngine('@joplin/lib/models/Folder').default,
		Note: requireEngine('@joplin/lib/models/Note').default,
		Tag: requireEngine('@joplin/lib/models/Tag').default,
		Resource,
		InteropService: requireEngine('@joplin/lib/services/interop/InteropService').default,
		SearchEngine: requireEngine('@joplin/lib/services/search/SearchEngine').default,
	}

	let sharp = null
	try {
		sharp = requireEngine('sharp')
	} catch {
		// Image resizing is optional for the core features.
	}

	const fsDriver = new FsDriverNode()
	models.Logger.fsDriver_ = fsDriver
	models.Resource.fsDriver_ = fsDriver
	EncryptionService.fsDriver_ = fsDriver
	FileApiDriverLocal.fsDriver_ = fsDriver

	BaseItem.loadClass('Note', models.Note)
	BaseItem.loadClass('Folder', models.Folder)
	BaseItem.loadClass('Resource', models.Resource)
	BaseItem.loadClass('Tag', models.Tag)
	BaseItem.loadClass('NoteTag', requireEngine('@joplin/lib/models/NoteTag').default)
	BaseItem.loadClass('MasterKey', requireEngine('@joplin/lib/models/MasterKey').default)
	BaseItem.loadClass('Revision', requireEngine('@joplin/lib/models/Revision').default)

	models.Setting.setConstant('appId', 'net.cozic.joplin-cli')
	models.Setting.setConstant('appType', 'cli')
	shimInitCli({ sharp, keytar: null, appVersion: APP_VERSION, nodeSqlite })

	const logger = new models.Logger()
	models.Logger.initializeGlobalLogger(logger)
	models.initLib(logger)

	joplin = { ...models, app: null }
	return joplin
}

let started = false
let profileDir = null
let lockPath = null
let exitAfterResponse = false

async function ensureStarted(args) {
	const lib = loadJoplin()
	if (started) {
		if (args?.profileDir !== undefined) {
			if (typeof args.profileDir !== 'string') return fail('EINVAL', 'profileDir must be a string')
			if (path.resolve(args.profileDir) !== profileDir) {
				return fail('ECONFLICT', 'Engine is already initialized with a different profile')
			}
		}
		return lib
	}

	const requested = asString(args?.profileDir, 'profileDir', { required: true })
	if (isError(requested)) return requested
	if (!path.isAbsolute(requested)) return fail('EINVAL', 'profileDir must be absolute')
	const resolved = path.resolve(requested)

	fs.mkdirSync(resolved, { recursive: true })
	acquireLock(resolved)
	profileDir = resolved

	const app = new lib.BaseApplication()
	try {
		await app.start(['node', 'joplin', '--profile', resolved, '--log-level', 'error'], { keychainEnabled: false })
	} catch (error) {
		profileDir = null
		releaseLock()
		throw error
	}
	lib.app = app
	started = true
	return lib
}

function readLock(file) {
	try {
		const raw = fs.readFileSync(file, 'utf8').trim()
		try {
			return JSON.parse(raw)
		} catch {
			return { pid: Number(raw) }
		}
	} catch {
		return null
	}
}

function acquireLock(dir) {
	const file = path.join(dir, '.app-engine.lock')
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const fd = fs.openSync(file, 'wx')
			fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }))
			fs.closeSync(fd)
			lockPath = file
			return
		} catch (error) {
			if (error.code !== 'EEXIST') throw error
			const info = readLock(file)
			const pid = Number(info?.pid)
			if (pid && pid !== process.pid && isAlive(pid)) {
				throw Object.assign(new Error(`Profile is already open by pid ${pid}`), { code: 'ECONFLICT' })
			}
			// The previous owner is gone; take over its lock.
			fs.rmSync(file, { force: true })
		}
	}
	throw Object.assign(new Error('Could not lock the profile'), { code: 'ECONFLICT' })
}

function isAlive(pid) {
	try {
		process.kill(pid, 0)
		return true
	} catch (error) {
		// EPERM means the process exists but belongs to another user.
		return error.code === 'EPERM'
	}
}

function releaseLock() {
	if (!lockPath) return
	const info = readLock(lockPath)
	if (!info || Number(info.pid) === process.pid) fs.rmSync(lockPath, { force: true })
	lockPath = null
}

function noteSummary(note) {
	return {
		id: note.id,
		title: note.title || '',
		notebookId: note.parent_id || '',
		isTodo: !!note.is_todo,
		todoCompleted: !!note.todo_completed,
		updatedTime: note.updated_time || 0,
	}
}

async function resourceList(body) {
	const { Note, Resource } = joplin
	const ids = await Note.linkedResourceIds(body || '')
	const output = []
	for (const id of ids) {
		const resource = await Resource.load(id)
		if (!resource) continue
		output.push({
			id: resource.id,
			title: resource.title || '',
			mime: resource.mime || '',
			size: resource.size || 0,
			file: Resource.fullPath(resource),
		})
	}
	return output
}

async function notebooksList() {
	const { Folder } = joplin
	// Folder.all() includes trashed notebooks; the API lists only live ones.
	const folders = (await Folder.all()).filter((folder) => !folder.deleted_time)
	await Folder.addNoteCounts(folders, true)
	return folders.map((folder) => ({
		id: folder.id,
		title: folder.title || '',
		parentId: folder.parent_id || '',
		noteCount: folder.note_count || 0,
	}))
}

async function notesList(args) {
	const { Note, reg } = joplin
	const limit = Math.min(Math.max(Number(args?.limit) || 50, 1), 200)
	const offset = Math.max(Number(args?.offset) || 0, 0)

	const notebookId = asString(args?.notebookId, 'notebookId')
	if (isError(notebookId)) return notebookId

	const query = asString(args?.query, 'query', { max: 200 })
	if (isError(query)) return query
	const trimmed = (query || '').trim()
	if (trimmed) return searchNotes(trimmed, notebookId, limit, offset)

	const conditions = ['deleted_time = 0']
	const params = []
	if (notebookId) {
		conditions.push('parent_id = ?')
		params.push(notebookId)
	}

	const counted = await reg.db().selectOne(
		`SELECT count(*) AS total FROM notes WHERE ${conditions.join(' AND ')}`,
		params,
	)
	const rows = await Note.search({
		conditions,
		conditionsParams: params,
		fields: ['id', 'title', 'parent_id', 'is_todo', 'todo_completed', 'updated_time'],
		orderBy: [{ by: 'updated_time', dir: 'DESC' }],
		limit,
		offset,
	})

	return {
		items: rows.map((note) => ({
			...noteSummary(note),
			excerpt: '',
		})),
		total: counted?.total || 0,
	}
}

async function searchNotes(query, notebookId, limit, offset) {
	const { Note, SearchEngine } = joplin
	const engine = SearchEngine.instance()
	// Index pending note changes before searching. scheduleSyncTables debounces
	// by 10s, which would miss a note edited just before the query.
	await engine.syncTables()
	// determineSearchType_ inside the engine routes zh/ja/ko/th to the basic
	// (nonlatin) path automatically, so callers pass a plain query.
	let rows = await engine.search(query, { appendWildCards: true })
	if (notebookId) rows = rows.filter((row) => row.parent_id === notebookId)

	const total = rows.length
	const page = rows.slice(offset, offset + limit)
	// The FTS row carries a normalized (lowercased) title. Load the real note
	// fields for the page so the response keeps the title the note table holds.
	const notesById = new Map()
	const ids = page.map((row) => row.id).filter(Boolean)
	if (ids.length) {
		const records = await Note.modelSelectAll(
			`SELECT id, title, parent_id, is_todo, todo_completed, user_updated_time, updated_time, body
				FROM notes WHERE deleted_time = 0 AND id IN (${Note.escapeIdsForSql(ids)})`,
		)
		for (const record of records) notesById.set(record.id, record)
	}

	return {
		items: page.map((row) => {
			const note = notesById.get(row.id)
			return {
				id: row.id,
				title: (note ? note.title : row.title) || '',
				notebookId: (note ? note.parent_id : row.parent_id) || '',
				isTodo: !!(note ? note.is_todo : row.is_todo),
				todoCompleted: !!(note ? note.todo_completed : row.todo_completed),
				updatedTime: note
					? note.user_updated_time || note.updated_time || 0
					: row.user_updated_time || row.updated_time || 0,
				excerpt: excerpt(note ? note.body || '' : '', query),
			}
		}),
		total,
	}
}

function excerpt(body, query) {
	const text = String(body || '')
	const index = text.toLowerCase().indexOf(query.toLowerCase())
	if (index < 0) return text.slice(0, 160)
	const start = Math.max(0, index - 60)
	return `${start > 0 ? '…' : ''}${text.slice(start, start + 160)}`
}

async function notesGet(args) {
	const { Note, Tag } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const note = await Note.load(id)
	if (!note || note.deleted_time) return fail('ENOENT', 'Note not found')
	const tags = await Tag.tagsByNoteId(note.id)
	return {
		id: note.id,
		title: note.title || '',
		body: note.body || '',
		notebookId: note.parent_id || '',
		isTodo: !!note.is_todo,
		todoCompleted: !!note.todo_completed,
		createdTime: note.created_time || 0,
		updatedTime: note.updated_time || 0,
		tags: tags.map((tag) => ({ id: tag.id, title: tag.title || '' })),
		resources: await resourceList(note.body),
	}
}

async function notesCreate(args) {
	const { Note } = joplin
	const notebookId = asString(args?.notebookId, 'notebookId', { required: true })
	if (isError(notebookId)) return notebookId
	const title = asString(args?.title, 'title', { max: 512 })
	if (isError(title)) return title
	const body = asString(args?.body, 'body', { max: 5_000_000 })
	if (isError(body)) return body
	const isTodo = asBoolean(args?.isTodo, 'isTodo')
	if (isError(isTodo)) return isTodo
	const note = await Note.save({
		parent_id: notebookId,
		title: title || 'Untitled',
		body: body || '',
		is_todo: isTodo ? 1 : 0,
		todo_completed: 0,
	})
	return { id: note.id }
}

async function notesUpdate(args) {
	const { Note } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const note = await Note.load(id)
	if (!note || note.deleted_time) return fail('ENOENT', 'Note not found')

	if (args.title !== undefined) {
		const title = asString(args.title, 'title', { required: true, max: 512 })
		if (isError(title)) return title
		note.title = title
	}
	if (args.body !== undefined) {
		const body = asString(args.body, 'body', { max: 5_000_000 })
		if (isError(body)) return body
		note.body = body
	}
	const isTodo = asBoolean(args.isTodo, 'isTodo')
	if (isError(isTodo)) return isTodo
	if (isTodo !== undefined) note.is_todo = isTodo ? 1 : 0
	const todoCompleted = asBoolean(args.todoCompleted, 'todoCompleted')
	if (isError(todoCompleted)) return todoCompleted
	if (todoCompleted !== undefined) note.todo_completed = todoCompleted ? Date.now() : 0
	if (args.notebookId !== undefined) {
		const notebookId = asString(args.notebookId, 'notebookId', { required: true })
		if (isError(notebookId)) return notebookId
		note.parent_id = notebookId
	}
	await Note.save(note)
	return { id: note.id }
}

async function notesDelete(args) {
	const { Note } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const permanent = asBoolean(args?.permanent, 'permanent')
	if (isError(permanent)) return permanent
	await Note.delete(id, { toTrash: !permanent, sourceDescription: 'app-joplin' })
	return { deleted: true }
}

async function tagsList() {
	const { Tag } = joplin
	const tags = await Tag.allWithNotes()
	return tags.map((tag) => ({ id: tag.id, title: tag.title || '', noteCount: tag.note_count || 0 }))
}

async function tagsAdd(args) {
	const { Tag } = joplin
	const noteId = asString(args?.noteId, 'noteId', { required: true })
	if (isError(noteId)) return noteId
	const title = asString(args?.title, 'title', { required: true, max: 128 })
	if (isError(title)) return title
	// addNoteTagByTitle returns the NoteTag link, not the tag itself.
	let tag = await Tag.loadByTitle(title)
	if (!tag) tag = await Tag.save({ title }, { userSideValidation: true })
	await Tag.addNote(tag.id, noteId)
	return { id: tag.id, title: tag.title || '' }
}

async function tagsRemove(args) {
	const { Tag } = joplin
	const noteId = asString(args?.noteId, 'noteId', { required: true })
	if (isError(noteId)) return noteId
	const tagId = asString(args?.tagId, 'tagId', { required: true })
	if (isError(tagId)) return tagId
	await Tag.removeNote(tagId, noteId)
	return { removed: true }
}

async function resourcesAdd(args) {
	const { Note } = joplin
	const noteId = asString(args?.noteId, 'noteId', { required: true })
	if (isError(noteId)) return noteId
	const note = await Note.load(noteId)
	if (!note || note.deleted_time) return fail('ENOENT', 'Note not found')

	let fileName = asString(args?.fileName, 'fileName', { max: 255 })
	if (isError(fileName)) return fileName
	const mime = asString(args?.mime, 'mime', { max: 128 })
	if (isError(mime)) return mime

	const tmpDir = path.join(profileDir, 'tmp')
	fs.mkdirSync(tmpDir, { recursive: true })

	if (typeof args?.base64 === 'string') {
		if (!fileName) return fail('EINVAL', 'fileName is required')
		if (args.base64.length > Math.ceil((MAX_RESOURCE_BYTES * 4) / 3)) return fail('EINVAL', 'File is too large')
		const data = Buffer.from(args.base64, 'base64')
		if (data.length > MAX_RESOURCE_BYTES) return fail('EINVAL', 'File is too large')
		const safeName = path.basename(fileName).replace(/[\\/:*?"<>|]/g, '_')
		const tmpFile = path.join(tmpDir, `${Date.now()}-${safeName}`)
		fs.writeFileSync(tmpFile, data)
		try {
			return await addResourceFromFile(note, tmpFile, fileName, mime)
		} finally {
			fs.rmSync(tmpFile, { force: true })
		}
	}

	const sourcePath = asString(args?.filePath, 'filePath', { required: true })
	if (isError(sourcePath)) return sourcePath
	const stat = fs.statSync(sourcePath)
	if (!stat.isFile()) return fail('EINVAL', 'filePath must be a file')
	if (stat.size > MAX_RESOURCE_BYTES) return fail('EINVAL', 'File is too large')
	fileName = fileName || path.basename(sourcePath)
	return addResourceFromFile(note, sourcePath, fileName, mime)
}

async function addResourceFromFile(note, filePath, fileName, mime) {
	const { Note, Resource, shim } = joplin
	// createResourceFromPath derives the title from the temporary file name, so
	// pass the user-facing name explicitly.
	const resource = await shim.createResourceFromPath(filePath, { title: path.basename(fileName) }, {})
	if (!resource) return fail('EIO', 'Joplin did not create a resource')
	if (mime && resource.mime !== mime) {
		resource.mime = mime
		await Resource.save(resource)
	}
	const markup = Resource.markupTag(resource, 1)
	note.body = `${note.body || ''}${note.body ? '\n\n' : ''}${markup}`
	await Note.save(note)
	return { id: resource.id, title: resource.title || '', mime: resource.mime || '', size: resource.size || 0 }
}

async function resourcesFile(args) {
	const { Resource } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const resource = await Resource.load(id)
	if (!resource || resource.deleted_time) return fail('ENOENT', 'Resource not found')
	const file = Resource.fullPath(resource)
	if (!fs.existsSync(file)) return fail('ENOENT', 'Resource blob is missing')
	return { file, title: resource.title || '', mime: resource.mime || '', size: resource.size || 0 }
}

async function resourcesDelete(args) {
	const { Resource } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const resource = await Resource.load(id)
	if (!resource || resource.deleted_time) return fail('ENOENT', 'Resource not found')
	await Resource.delete(id, { sourceDescription: 'app-joplin' })
	return { deleted: true }
}

async function exportJex(args) {
	const { InteropService } = joplin
	const targetDir = asString(args?.targetDir, 'targetDir', { required: true })
	if (isError(targetDir)) return targetDir
	if (!path.isAbsolute(targetDir)) return fail('EINVAL', 'targetDir must be absolute')
	fs.mkdirSync(targetDir, { recursive: true })
	const stamp = new Date().toISOString().replace(/[:.]/g, '-')
	const file = path.join(targetDir, `JoplinExport-${stamp}.jex`)
	const options = { path: file, format: 'jex' }
	if (args?.notebookId) {
		const notebookId = asString(args.notebookId, 'notebookId', { required: true })
		if (isError(notebookId)) return notebookId
		options.sourceFolderIds = [notebookId]
	}
	await InteropService.instance().export(options)
	return { file, size: fs.statSync(file).size }
}

async function stats() {
	const { reg } = joplin
	const db = reg.db()
	// Tags and resources are deleted permanently, so their tables have no
	// deleted_time column; only folders and notes are soft-deleted.
	const counts = await db.selectOne(`
		SELECT
			(SELECT count(*) FROM folders WHERE deleted_time = 0) AS notebooks,
			(SELECT count(*) FROM notes WHERE deleted_time = 0) AS notes,
			(SELECT count(*) FROM tags) AS tags,
			(SELECT count(*) FROM resources) AS resources
	`)
	let dbBytes = 0
	try {
		dbBytes = fs.statSync(path.join(profileDir, 'database.sqlite')).size
	} catch {
		// The database may not exist yet on a fresh profile.
	}
	return {
		notebooks: counts.notebooks || 0,
		notes: counts.notes || 0,
		tags: counts.tags || 0,
		resources: counts.resources || 0,
		dbBytes,
	}
}

// Audit reports are read-only. They issue SELECTs and stat the profile; they
// never save a model and never return a filesystem path.

async function selectIds(table, ids, where = '') {
	const db = joplin.reg.db()
	const found = new Set()
	for (let index = 0; index < ids.length; index += 500) {
		const chunk = ids.slice(index, index + 500)
		const placeholders = chunk.map(() => '?').join(',')
		const clause = where ? `${where} AND ` : ''
		const rows = await db.selectAll(`SELECT id FROM ${table} WHERE ${clause}id IN (${placeholders})`, chunk)
		for (const row of rows) found.add(row.id)
	}
	return found
}

async function auditLinks() {
	const db = joplin.reg.db()
	const notes = await db.selectAll('SELECT id, title, body FROM notes WHERE deleted_time = 0 ORDER BY id')

	const occurrences = []
	for (const note of notes) {
		const body = note.body || ''
		// Record where each image embed's URL begins, so a broken target inside
		// ![alt](:/id) is classified as a resource rather than a note.
		const imageStarts = new Set()
		for (const match of body.matchAll(IMAGE_LINK_PATTERN)) {
			imageStarts.add(match.index + match[0].lastIndexOf('(') + 1)
		}
		for (const match of body.matchAll(LINK_PATTERN)) {
			occurrences.push({
				noteId: note.id,
				noteTitle: note.title || '',
				targetId: match[1],
				targetType: imageStarts.has(match.index) ? 'resource' : 'note',
			})
		}
	}

	const targetIds = [...new Set(occurrences.map((item) => item.targetId))]
	const known = new Set()
	if (targetIds.length) {
		// The pinned schema has no `items` table. Type 1 (notes) and type 4
		// (resources) are the live tables this resolver needs; resources are
		// deleted permanently, so every resource row is live.
		for (const id of await selectIds('notes', targetIds, 'deleted_time = 0')) known.add(id)
		for (const id of await selectIds('resources', targetIds)) known.add(id)
	}

	const broken = occurrences
		.filter((item) => !known.has(item.targetId))
		.map((item) => ({
			noteId: item.noteId,
			title: item.noteTitle,
			targetId: item.targetId,
			targetType: item.targetType,
			reason: 'missing',
		}))

	return { checkedNotes: notes.length, broken, total: broken.length }
}

async function auditAttachments() {
	const db = joplin.reg.db()
	const resources = await db.selectAll(
		'SELECT id, title, size, file_extension FROM resources ORDER BY id',
	)

	const resourceDir = path.join(profileDir, 'resources')
	const filesById = new Map()
	let entries = []
	try {
		entries = fs.readdirSync(resourceDir, { withFileTypes: true })
	} catch (error) {
		if (error.code !== 'ENOENT') throw error
	}
	for (const entry of entries) {
		if (!entry.isFile()) continue
		const match = RESOURCE_FILE_PATTERN.exec(entry.name)
		if (!match) continue
		const names = filesById.get(match[1]) || []
		names.push(entry.name)
		filesById.set(match[1], names)
	}

	const items = []
	let missing = 0
	let mismatched = 0

	for (const resource of resources) {
		const names = filesById.get(resource.id) || []
		if (!names.length) {
			missing++
			items.push({ id: resource.id, title: resource.title || '', problem: 'missing_file' })
			continue
		}

		// Encrypted blobs are <id>.crypted and their size is not comparable to
		// resources.size. Only a plain blob is checked.
		const plain = names.filter((name) => !name.endsWith('.crypted')).sort()
		if (!plain.length) continue
		const preferred = resource.file_extension ? `${resource.id}.${resource.file_extension}` : ''
		const file = plain.includes(resource.id) ? resource.id : plain.includes(preferred) ? preferred : plain[0]
		const size = Number(resource.size)
		if (size > 0) {
			let actual = -1
			try {
				actual = fs.statSync(path.join(resourceDir, file)).size
			} catch {
				actual = -1
			}
			if (actual !== size) {
				mismatched++
				items.push({ id: resource.id, title: resource.title || '', problem: 'size_mismatch' })
			}
		}
	}

	const liveIds = new Set(resources.map((resource) => resource.id))
	const orphans = []
	for (const [id, names] of filesById) {
		if (liveIds.has(id)) continue
		orphans.push(...names)
	}
	orphans.sort()
	for (const name of orphans) {
		items.push({ id: name, title: '', problem: 'orphan_file' })
	}

	return {
		resources: resources.length,
		missing,
		mismatched,
		orphaned: orphans.length,
		items,
	}
}

async function auditTags() {
	const db = joplin.reg.db()
	const rows = await db.selectAll(`
		SELECT t.id AS id, t.title AS title,
			(SELECT count(*) FROM note_tags nt
				JOIN notes n ON n.id = nt.note_id
				WHERE nt.tag_id = t.id AND n.deleted_time = 0) AS note_count
		FROM tags t
		ORDER BY t.title, t.id
	`)
	const untaggedRow = await db.selectOne(`
		SELECT count(*) AS total FROM notes n
		WHERE n.deleted_time = 0
			AND NOT EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = n.id)
	`)
	const tags = rows.map((row) => ({
		id: row.id,
		title: row.title || '',
		noteCount: Number(row.note_count) || 0,
	}))
	return {
		tags,
		untagged: Number(untaggedRow?.total) || 0,
		unused: tags.filter((tag) => tag.noteCount === 0).length,
	}
}

async function auditDuplicates() {
	const db = joplin.reg.db()
	const rows = await db.selectAll(`
		SELECT id, title, body FROM notes
		WHERE deleted_time = 0 AND is_conflict = 0
		ORDER BY id
	`)
	const groupsByHash = new Map()
	for (const row of rows) {
		const normalized = `${row.title || ''}\n${row.body || ''}`
			.trim()
			.replace(/\s+/g, ' ')
			.toLowerCase()
		const hash = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex')
		const notes = groupsByHash.get(hash)
		if (notes) notes.push({ id: row.id, title: row.title || '' })
		else groupsByHash.set(hash, [{ id: row.id, title: row.title || '' }])
	}

	const groups = []
	for (const [hash, notes] of groupsByHash) {
		if (notes.length < 2) continue
		notes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
		groups.push({
			hash,
			noteIds: notes.map((note) => note.id),
			titles: notes.map((note) => note.title),
		})
	}
	groups.sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))

	return {
		groups,
		duplicateNotes: groups.reduce((total, group) => total + group.noteIds.length, 0),
		total: groups.length,
	}
}

async function notebooksCreate(args) {
	const { Folder } = joplin
	const title = asString(args?.title, 'title', { required: true, max: 512 })
	if (isError(title)) return title
	const parentId = asString(args?.parentId, 'parentId')
	if (isError(parentId)) return parentId
	// The action promises a failure on a duplicate title, and the engine handles
	// one request at a time, so this check cannot race with a second create.
	const siblings = await Folder.all()
	const clash = siblings.find(
		(folder) => !folder.deleted_time && folder.title === title && (folder.parent_id || '') === (parentId || ''),
	)
	if (clash) return fail('ECONFLICT', `A notebook titled "${title}" already exists here`)
	const folder = await Folder.save({ title, parent_id: parentId || '' })
	return { id: folder.id, title: folder.title, parentId: folder.parent_id || '' }
}

async function notebooksUpdate(args) {
	const { Folder } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const folder = await Folder.load(id)
	if (!folder || folder.deleted_time) return fail('ENOENT', 'Notebook not found')
	if (args.title !== undefined) {
		const title = asString(args.title, 'title', { required: true, max: 512 })
		if (isError(title)) return title
		folder.title = title
	}
	if (args.parentId !== undefined) {
		const parentId = asString(args.parentId, 'parentId')
		if (isError(parentId)) return parentId
		folder.parent_id = parentId || ''
	}
	await Folder.save(folder)
	return { id: folder.id, title: folder.title, parentId: folder.parent_id || '' }
}

async function notebooksDelete(args) {
	const { Folder } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (isError(id)) return id
	const permanent = asBoolean(args?.permanent, 'permanent')
	if (isError(permanent)) return permanent
	await Folder.delete(id, { toTrash: !permanent, sourceDescription: 'app-joplin' })
	return { deleted: true }
}

async function shutdown() {
	if (started) {
		try {
			await joplin.reg.db().close()
		} catch (error) {
			console.error(`shutdown: ${error instanceof Error ? error.message : String(error)}`)
		}
	}
	releaseLock()
	started = false
	exitAfterResponse = true
	return { ok: true }
}

const handlers = {
	init: async (args) => {
		const lib = await ensureStarted(args)
		if (isError(lib)) return lib
		return { appVersion: APP_VERSION, profileDir }
	},
	'notebooks.list': notebooksList,
	'notebooks.create': notebooksCreate,
	'notebooks.update': notebooksUpdate,
	'notebooks.delete': notebooksDelete,
	'notes.list': notesList,
	'notes.get': notesGet,
	'notes.create': notesCreate,
	'notes.update': notesUpdate,
	'notes.delete': notesDelete,
	'tags.list': tagsList,
	'tags.add': tagsAdd,
	'tags.remove': tagsRemove,
	'resources.add': resourcesAdd,
	'resources.file': resourcesFile,
	'resources.delete': resourcesDelete,
	'export.jex': exportJex,
	'audit.links': auditLinks,
	'audit.attachments': auditAttachments,
	'audit.tags': auditTags,
	'audit.duplicates': auditDuplicates,
	stats,
	shutdown,
}

function validateRequest(request) {
	if (!request || typeof request !== 'object' || Array.isArray(request)) {
		return fail('EINVAL', 'Request must be an object')
	}
	if (typeof request.op !== 'string' || !request.op) return fail('EINVAL', 'op must be a string')
	if (request.args !== undefined && (request.args === null || typeof request.args !== 'object' || Array.isArray(request.args))) {
		return fail('EINVAL', 'args must be an object')
	}
	return null
}

async function handle(request) {
	const invalid = validateRequest(request)
	if (invalid) return invalid
	const args = request.args || {}
	const handler = handlers[request.op]
	if (!handler) return fail('EUNSUPPORTED', `Unknown operation: ${request.op}`)
	if (request.op !== 'init' && !started) return fail('EINVAL', 'Engine is not initialized')
	try {
		const result = await handler(args)
		if (isError(result)) {
			const { __error, ...error } = result
			return { __error: true, ...error }
		}
		return result
	} catch (error) {
		return { __error: true, ...normalizeError(error) }
	}
}

function main() {
	const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
	const output = process.stdout.write.bind(process.stdout)
	let queue = Promise.resolve()

	process.stdout.on('error', () => {
		// The backend is gone; never leave a profile locked behind.
		releaseLock()
		process.exit(0)
	})

	input.on('line', (line) => {
		if (!line.trim()) return
		if (Buffer.byteLength(line) > MAX_LINE_BYTES) {
			output(`${JSON.stringify({ id: null, ok: false, error: { code: 'EINVAL', message: 'Request line is too large' } })}\n`)
			return
		}
		queue = queue.then(async () => {
			let request
			try {
				request = JSON.parse(line)
			} catch {
				output(`${JSON.stringify({ id: null, ok: false, error: { code: 'EINVAL', message: 'Invalid JSON' } })}\n`)
				return
			}
			const result = await handle(request)
			const id = request && typeof request === 'object' && !Array.isArray(request) ? request.id ?? null : null
			const response = isError(result)
				? { id, ok: false, error: { code: result.code, message: result.message } }
				: { id, ok: true, result }
			output(`${JSON.stringify(response)}\n`)
			if (exitAfterResponse) setImmediate(() => process.exit(0))
		})
	})

	input.on('close', () => {
		queue.then(() => {
			releaseLock()
			process.exit(0)
		})
	})

	const stop = () => {
		releaseLock()
		process.exit(0)
	}
	process.on('SIGTERM', stop)
	process.on('SIGINT', stop)
}

main()

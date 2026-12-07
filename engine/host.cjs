// Headless Joplin engine host.
//
// Joplin's models are the only writer of the profile database. This process is
// spawned by the app backend and speaks newline-delimited JSON on stdio, so the
// engine never opens a listening port and the page never touches the database.
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { createRequire } = require('node:module')

const here = __dirname
const runtimeApp = path.join(here, 'runtime', 'app')
const requireEngine = createRequire(path.join(runtimeApp, 'package.json'))

function fail(code, message) {
	return { __error: true, code, message }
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

function normalizeError(error) {
	const code = error && (error.code === 'ENOENT' || error.status === 404) ? 'ENOENT' : 'EIO'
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

	const models = {
		BaseApplication,
		Setting,
		Logger,
		initLib,
		shim: requireEngine('@joplin/lib/shim').default,
		registry: requireEngine('@joplin/lib/registry').default,
		Folder: requireEngine('@joplin/lib/models/Folder').default,
		Note: requireEngine('@joplin/lib/models/Note').default,
		Tag: requireEngine('@joplin/lib/models/Tag').default,
		Resource,
		InteropService: requireEngine('@joplin/lib/services/interop/InteropService').default,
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
	shimInitCli({ sharp, keytar: null, appVersion: '3.7.1', nodeSqlite })

	// Joplin's logger must never corrupt the protocol stream.
	const protocolWrite = process.stdout.write.bind(process.stdout)
	console.log = (...args) => console.error(...args)
	console.info = (...args) => console.error(...args)
	const logger = new models.Logger()
	models.Logger.initializeGlobalLogger(logger)
	models.initLib(logger)

	joplin = { ...models, protocolWrite, app: null }
	return joplin
}

let started = false

async function ensureStarted(args) {
	const lib = loadJoplin()
	if (started) return lib

	const profileDir = asString(args?.profileDir, 'profileDir', { required: true })
	if (profileDir.__error) return profileDir
	if (!path.isAbsolute(profileDir)) return fail('EINVAL', 'profileDir must be absolute')

	fs.mkdirSync(profileDir, { recursive: true })
	acquireLock(profileDir)

	const app = new lib.BaseApplication()
	await app.start(['node', 'joplin', '--profile', profileDir, '--log-level', 'error'], { keychainEnabled: false })
	lib.app = app
	started = true
	return lib
}

let lockPath = null

function acquireLock(profileDir) {
	lockPath = path.join(profileDir, '.app-engine.lock')
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const fd = fs.openSync(lockPath, 'wx')
			fs.writeSync(fd, String(process.pid))
			fs.closeSync(fd)
			return
		} catch (error) {
			if (error.code !== 'EEXIST') throw error
			const pid = Number(fs.readFileSync(lockPath, 'utf8').trim())
			if (pid && pid !== process.pid && isAlive(pid)) {
				throw Object.assign(new Error(`Profile is already open by pid ${pid}`), { code: 'ECONFLICT' })
			}
			fs.rmSync(lockPath, { force: true })
		}
	}
	throw Object.assign(new Error('Could not lock the profile'), { code: 'ECONFLICT' })
}

function isAlive(pid) {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

function releaseLock() {
	if (lockPath) fs.rmSync(lockPath, { force: true })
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
	const lib = joplin
	const ids = await lib.Note.linkedResourceIds(body || '')
	const output = []
	for (const id of ids) {
		const resource = await lib.Resource.load(id)
		if (!resource) continue
		output.push({
			id: resource.id,
			title: resource.title || '',
			mime: resource.mime || '',
			size: resource.size || 0,
			file: lib.Resource.fullPath(resource),
		})
	}
	return output
}

async function notebooksList() {
	const { Folder } = joplin
	const folders = await Folder.all()
	await Folder.addNoteCounts(folders, true)
	return folders.map((folder) => ({
		id: folder.id,
		title: folder.title || '',
		parentId: folder.parent_id || '',
		noteCount: folder.note_count || 0,
	}))
}

async function notesList(args) {
	const { Note } = joplin
	const limit = Math.min(Math.max(Number(args?.limit) || 50, 1), 200)
	const offset = Math.max(Number(args?.offset) || 0, 0)
	const conditions = ['deleted_time = 0']
	const params = []

	const notebookId = asString(args?.notebookId, 'notebookId')
	if (notebookId && !notebookId.__error) {
		conditions.push('parent_id = ?')
		params.push(notebookId)
	}

	const query = asString(args?.query, 'query', { max: 200 })
	if (query && !query.__error && query.trim()) {
		conditions.push('(title LIKE ? OR body LIKE ?)')
		const pattern = `%${query.trim()}%`
		params.push(pattern, pattern)
	}

	const counted = await joplin.registry.db().selectOne(
		`SELECT count(*) AS total FROM notes WHERE ${conditions.join(' AND ')}`,
		params,
	)
	const total = counted?.total || 0
	const rows = await Note.search({
		conditions,
		conditionsParams: params,
		fields: ['id', 'title', 'parent_id', 'is_todo', 'todo_completed', 'updated_time', 'body'],
		orderBy: [{ by: 'updated_time', dir: 'DESC' }],
		limit,
		offset,
	})

	return {
		items: rows.map((note) => ({
			...noteSummary(note),
			excerpt: query && query.trim() ? excerpt(note.body, query.trim()) : '',
		})),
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
	const { Note, Tag, Resource } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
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
	if (notebookId.__error) return notebookId
	const title = asString(args?.title, 'title', { max: 512 })
	if (title?.__error) return title
	const body = asString(args?.body, 'body', { max: 5_000_000 })
	if (body?.__error) return body
	const note = await Note.save({
		parent_id: notebookId,
		title: title || 'Untitled',
		body: body || '',
		is_todo: args?.isTodo ? 1 : 0,
		todo_completed: 0,
	})
	return { id: note.id }
}

async function notesUpdate(args) {
	const { Note } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	const note = await Note.load(id)
	if (!note || note.deleted_time) return fail('ENOENT', 'Note not found')

	if (args.title !== undefined) {
		const title = asString(args.title, 'title', { max: 512 })
		if (title.__error) return title
		note.title = title
	}
	if (args.body !== undefined) {
		const body = asString(args.body, 'body', { max: 5_000_000 })
		if (body.__error) return body
		note.body = body
	}
	if (args.isTodo !== undefined) note.is_todo = args.isTodo ? 1 : 0
	if (args.todoCompleted !== undefined) note.todo_completed = args.todoCompleted ? Date.now() : 0
	if (args.notebookId !== undefined) {
		const notebookId = asString(args.notebookId, 'notebookId', { required: true })
		if (notebookId.__error) return notebookId
		note.parent_id = notebookId
	}
	await Note.save(note)
	return { id: note.id }
}

async function notesDelete(args) {
	const { Note } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	await Note.delete(id, { toTrash: !args?.permanent, sourceDescription: 'app-joplin' })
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
	if (noteId.__error) return noteId
	const title = asString(args?.title, 'title', { required: true, max: 128 })
	if (title.__error) return title
	const tag = await Tag.addNoteTagByTitle(noteId, title)
	return { id: tag.id, title: tag.title || '' }
}

async function tagsRemove(args) {
	const { Tag } = joplin
	const noteId = asString(args?.noteId, 'noteId', { required: true })
	if (noteId.__error) return noteId
	const tagId = asString(args?.tagId, 'tagId', { required: true })
	if (tagId.__error) return tagId
	await Tag.removeNote(tagId, noteId)
	return { removed: true }
}

async function resourcesAdd(args) {
	const { Note, Resource, shim } = joplin
	const noteId = asString(args?.noteId, 'noteId', { required: true })
	if (noteId.__error) return noteId
	const note = await Note.load(noteId)
	if (!note || note.deleted_time) return fail('ENOENT', 'Note not found')

	const fileName = asString(args?.fileName, 'fileName', { required: true, max: 255 })
	if (fileName.__error) return fileName
	const safeName = path.basename(fileName).replace(/[\\/:*?"<>|]/g, '_')
	const tmpDir = path.join(path.dirname(lockPath || '.'), 'tmp')
	fs.mkdirSync(tmpDir, { recursive: true })
	const tmpFile = path.join(tmpDir, `${Date.now()}-${safeName}`)

	if (typeof args?.base64 === 'string') {
		if (args.base64.length > 44 * 1024 * 1024) return fail('EINVAL', 'File is too large')
		fs.writeFileSync(tmpFile, Buffer.from(args.base64, 'base64'))
	} else {
		const sourcePath = asString(args?.filePath, 'filePath', { required: true })
		if (sourcePath.__error) return sourcePath
		fs.copyFileSync(sourcePath, tmpFile)
	}

	try {
		const resource = await shim.createResourceFromPath(tmpFile, null, {})
		if (!resource) return fail('EIO', 'Joplin did not create a resource')
		const markup = Resource.markupTag(resource, 1)
		const body = `${note.body || ''}${note.body ? '\n\n' : ''}${markup}`
		note.body = body
		await Note.save(note)
		return { id: resource.id, title: resource.title || '', mime: resource.mime || '', size: resource.size || 0 }
	} finally {
		fs.rmSync(tmpFile, { force: true })
	}
}

async function resourcesFile(args) {
	const { Resource } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	const resource = await Resource.load(id)
	if (!resource) return fail('ENOENT', 'Resource not found')
	const file = Resource.fullPath(resource)
	if (!fs.existsSync(file)) return fail('ENOENT', 'Resource blob is missing')
	return { file, title: resource.title || '', mime: resource.mime || '', size: resource.size || 0 }
}

async function resourcesDelete(args) {
	const { Resource } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	await Resource.delete(id)
	return { deleted: true }
}

async function exportJex(args) {
	const { InteropService } = joplin
	const targetDir = asString(args?.targetDir, 'targetDir', { required: true })
	if (targetDir.__error) return targetDir
	fs.mkdirSync(targetDir, { recursive: true })
	const stamp = new Date().toISOString().replace(/[:.]/g, '-')
	const file = path.join(targetDir, `JoplinExport-${stamp}.jex`)
	const options = { path: file, format: 'jex' }
	if (args?.notebookId) {
		const notebookId = asString(args.notebookId, 'notebookId', { required: true })
		if (notebookId.__error) return notebookId
		options.sourceFolderIds = [notebookId]
	}
	const result = await InteropService.instance().export(options)
	return { file, size: fs.statSync(file).size, warnings: result.warnings || [] }
}

async function stats() {
	const { Note, Folder, Tag, Resource } = joplin
	const db = joplin.registry.db()
	const counts = await db.selectOne(`
		SELECT
			(SELECT count(*) FROM folders WHERE deleted_time = 0) AS notebooks,
			(SELECT count(*) FROM notes WHERE deleted_time = 0) AS notes,
			(SELECT count(*) FROM tags WHERE deleted_time = 0) AS tags,
			(SELECT count(*) FROM resources WHERE deleted_time = 0) AS resources
	`)
	return {
		notebooks: counts.notebooks || 0,
		notes: counts.notes || 0,
		tags: counts.tags || 0,
		resources: counts.resources || 0,
		dbBytes: fs.statSync(path.join(path.dirname(lockPath || '.'), 'database.sqlite')).size,
	}
}

async function notebooksCreate(args) {
	const { Folder } = joplin
	const title = asString(args?.title, 'title', { required: true, max: 512 })
	if (title.__error) return title
	const folder = await Folder.save({ title, parent_id: args?.parentId || '' })
	return { id: folder.id, title: folder.title, parentId: folder.parent_id || '' }
}

async function notebooksUpdate(args) {
	const { Folder } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	const folder = await Folder.load(id)
	if (!folder || folder.deleted_time) return fail('ENOENT', 'Notebook not found')
	if (args.title !== undefined) {
		const title = asString(args.title, 'title', { required: true, max: 512 })
		if (title.__error) return title
		folder.title = title
	}
	if (args.parentId !== undefined) folder.parent_id = args.parentId || ''
	await Folder.save(folder)
	return { id: folder.id, title: folder.title, parentId: folder.parent_id || '' }
}

async function notebooksDelete(args) {
	const { Folder } = joplin
	const id = asString(args?.id, 'id', { required: true })
	if (id.__error) return id
	await Folder.delete(id, { toTrash: !args?.permanent, sourceDescription: 'app-joplin' })
	return { deleted: true }
}

const handlers = {
	init: async (args) => {
		await ensureStarted(args)
		return { appVersion: '3.7.1', profileDir: args.profileDir }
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
	stats,
	shutdown: async () => {
		try {
			if (started) await joplin.registry.db().close()
		} finally {
			releaseLock()
		}
		setImmediate(() => process.exit(0))
		return { ok: true }
	},
}

async function handle(request) {
	const args = request?.args && typeof request.args === 'object' ? request.args : {}
	const handler = handlers[request?.op]
	if (!handler) return fail('EUNSUPPORTED', `Unknown operation: ${request?.op}`)
	if (request.op !== 'init' && !started) return fail('EINVAL', 'Engine is not initialized')
	try {
		const result = await handler(args)
		if (result && result.__error) {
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

	input.on('line', (line) => {
		if (!line.trim()) return
		queue = queue.then(async () => {
			let request
			try {
				request = JSON.parse(line)
			} catch {
				output(`${JSON.stringify({ id: null, ok: false, error: { code: 'EINVAL', message: 'Invalid JSON' } })}\n`)
				return
			}
			const result = await handle(request)
			const response = result && result.__error
				? { id: request.id ?? null, ok: false, error: { code: result.code, message: result.message } }
				: { id: request.id ?? null, ok: true, result }
			output(`${JSON.stringify(response)}\n`)
		})
	})

	input.on('close', () => {
		queue.then(() => {
			releaseLock()
			process.exit(0)
		})
	})

	process.on('SIGTERM', () => {
		releaseLock()
		process.exit(0)
	})
	process.on('SIGINT', () => {
		releaseLock()
		process.exit(0)
	})
}

main()

import { basename } from 'node:path'
import { engine } from './src/backend/engine/client.js'
import { exportsDir } from './src/backend/paths.js'

const MAX_JSON = 6 * 1024 * 1024
const MAX_UPLOAD = 32 * 1024 * 1024
const ALLOWED_MIME = /^(image\/|audio\/|video\/|text\/|application\/(pdf|zip|json|xml|x-joplin))/

function ok(data) {
	return Response.json({ ok: true, data })
}

function fail(status, code, message) {
	return Response.json({ ok: false, error: { code, message } }, { status })
}

function statusFor(code) {
	if (code === 'EINVAL' || code === 'EFBIG') return 400
	if (code === 'ENOENT') return 404
	if (code === 'ECONFLICT') return 409
	if (code === 'EUNSUPPORTED') return 501
	return 500
}

async function handleError(error) {
	const code = error?.code || 'EIO'
	return fail(statusFor(code), code, error?.message || 'Unexpected error')
}

async function json(request) {
	const length = Number(request.headers.get('content-length') || 0)
	if (length > MAX_JSON) throw Object.assign(new Error('Request body is too large'), { code: 'EFBIG' })
	const text = await request.text()
	if (!text) return {}
	try {
		const value = JSON.parse(text)
		if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Body must be an object')
		return value
	} catch {
		throw Object.assign(new Error('Body must be a JSON object'), { code: 'EINVAL' })
	}
}

function str(value, name, { required = false, max = 0 } = {}) {
	if (value === undefined || value === null) {
		if (required) throw Object.assign(new Error(`${name} is required`), { code: 'EINVAL' })
		return undefined
	}
	if (typeof value !== 'string') throw Object.assign(new Error(`${name} must be a string`), { code: 'EINVAL' })
	if (required && !value.trim()) throw Object.assign(new Error(`${name} must not be empty`), { code: 'EINVAL' })
	if (max && value.length > max) throw Object.assign(new Error(`${name} is too long`), { code: 'EINVAL' })
	return value
}

function resourceResponse(path, mime, title) {
	const headers = {
		'content-type': mime || 'application/octet-stream',
		'content-disposition': `inline; filename="${encodeURIComponent(title || basename(path))}"`,
		'cache-control': 'private, max-age=60',
	}
	return new Response(Bun.file(path), { headers })
}

export default {
	async fetch(request) {
		const url = new URL(request.url)
		const route = `${request.method} ${url.pathname}`
		const parts = url.pathname.split('/').filter(Boolean)

		try {
			if (route === 'GET /api/health') {
				let stats = null
				if (engine.state === 'ready') {
					try {
						stats = await engine.call('stats')
					} catch {
						stats = null
					}
				}
				return ok({
					engine: { state: engine.state, version: engine.version, error: engine.lastError || undefined },
					stats,
				})
			}

			if (route === 'GET /api/notebooks') return ok(await engine.call('notebooks.list'))

			if (route === 'POST /api/notebooks') {
				const body = await json(request)
				return ok(await engine.call('notebooks.create', {
					title: str(body.title, 'title', { required: true, max: 512 }),
					parentId: str(body.parentId, 'parentId') || '',
				}))
			}

			if (parts[0] === 'api' && parts[1] === 'notebooks' && parts[2]) {
				const id = decodeURIComponent(parts[2])
				if (request.method === 'PATCH') {
					const body = await json(request)
					return ok(await engine.call('notebooks.update', {
						id,
						title: body.title === undefined ? undefined : str(body.title, 'title', { required: true, max: 512 }),
						parentId: body.parentId === undefined ? undefined : str(body.parentId, 'parentId') || '',
					}))
				}
				if (request.method === 'DELETE') {
					return ok(await engine.call('notebooks.delete', { id, permanent: url.searchParams.get('permanent') === '1' }))
				}
			}

			if (route === 'GET /api/notes') {
				return ok(await engine.call('notes.list', {
					notebookId: url.searchParams.get('notebookId') || undefined,
					query: url.searchParams.get('query') || undefined,
					limit: Number(url.searchParams.get('limit') || 50),
					offset: Number(url.searchParams.get('offset') || 0),
				}))
			}

			if (route === 'POST /api/notes') {
				const body = await json(request)
				return ok(await engine.call('notes.create', {
					notebookId: str(body.notebookId, 'notebookId', { required: true }),
					title: str(body.title, 'title', { max: 512 }),
					body: str(body.body, 'body', { max: 5_000_000 }),
					isTodo: Boolean(body.isTodo),
				}))
			}

			if (parts[0] === 'api' && parts[1] === 'notes' && parts[2]) {
				const id = decodeURIComponent(parts[2])

				if (parts.length === 3 && request.method === 'GET') {
					return ok(await engine.call('notes.get', { id }))
				}

				if (parts.length === 3 && request.method === 'PATCH') {
					const body = await json(request)
					return ok(await engine.call('notes.update', {
						id,
						title: body.title === undefined ? undefined : str(body.title, 'title', { max: 512 }),
						body: body.body === undefined ? undefined : str(body.body, 'body', { max: 5_000_000 }),
						isTodo: body.isTodo === undefined ? undefined : Boolean(body.isTodo),
						todoCompleted: body.todoCompleted === undefined ? undefined : Boolean(body.todoCompleted),
						notebookId: body.notebookId === undefined ? undefined : str(body.notebookId, 'notebookId', { required: true }),
					}))
				}

				if (parts.length === 3 && request.method === 'DELETE') {
					return ok(await engine.call('notes.delete', { id, permanent: url.searchParams.get('permanent') === '1' }))
				}

				if (parts.length === 4 && parts[3] === 'tags' && request.method === 'POST') {
					const body = await json(request)
					return ok(await engine.call('tags.add', {
						noteId: id,
						title: str(body.title, 'title', { required: true, max: 128 }),
					}))
				}

				if (parts.length === 5 && parts[3] === 'tags' && request.method === 'DELETE') {
					return ok(await engine.call('tags.remove', { noteId: id, tagId: decodeURIComponent(parts[4]) }))
				}

				if (parts.length === 4 && parts[3] === 'resources' && request.method === 'POST') {
					const length = Number(request.headers.get('content-length') || 0)
					if (length > MAX_UPLOAD) throw Object.assign(new Error('File is larger than 32 MiB'), { code: 'EFBIG' })
					const mime = (request.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim()
					if (!ALLOWED_MIME.test(mime)) throw Object.assign(new Error(`Unsupported file type: ${mime}`), { code: 'EINVAL' })
					const bytes = new Uint8Array(await request.arrayBuffer())
					if (bytes.byteLength > MAX_UPLOAD) throw Object.assign(new Error('File is larger than 32 MiB'), { code: 'EFBIG' })
					const fileName = str(request.headers.get('x-file-name') || 'attachment', 'x-file-name', { required: true, max: 255 })
					const base64 = Buffer.from(bytes).toString('base64')
					return ok(await engine.call('resources.add', { noteId: id, fileName, mime, base64 }))
				}
			}

			if (route === 'GET /api/tags') return ok(await engine.call('tags.list'))

			if (parts[0] === 'api' && parts[1] === 'resources' && parts[2] && request.method === 'GET') {
				const id = decodeURIComponent(parts[2])
				const resource = await engine.call('resources.file', { id })
				return resourceResponse(resource.file, resource.mime, resource.title)
			}

			if (parts[0] === 'api' && parts[1] === 'resources' && parts[2] && request.method === 'DELETE') {
				return ok(await engine.call('resources.delete', { id: decodeURIComponent(parts[2]) }))
			}

			if (route === 'POST /api/export') {
				const body = await json(request)
				if (body.format && body.format !== 'jex') {
					throw Object.assign(new Error('Only the jex format is supported'), { code: 'EINVAL' })
				}
				return ok(await engine.call('export.jex', {
					targetDir: exportsDir(),
					notebookId: str(body.notebookId, 'notebookId'),
				}))
			}

			if (route === 'GET /api/stats') return ok(await engine.call('stats'))

			return fail(404, 'ENOENT', `No route: ${route}`)
		} catch (error) {
			return handleError(error)
		}
	},
}

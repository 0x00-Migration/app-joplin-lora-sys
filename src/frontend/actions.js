import { api, jsonRequest, uploadBytes } from './api.js'

// Mirrors the action schemas in acde.config.jsonc. Validation is deliberately
// local: an agent gets a stable EINVAL before a malformed value reaches the
// backend, and every handler returns the same {ok, output} / {error} shape.

const MAX_TITLE = 512
const MAX_BODY = 5_000_000
const MAX_TAG = 128
const MAX_FILE_NAME = 255
const MAX_QUERY = 200
const MAX_IMAGE = 32 * 1024 * 1024
const MAX_BASE64 = Math.ceil(MAX_IMAGE / 3) * 4
const ALLOWED_MIME = /^(image\/|audio\/|video\/|text\/|application\/(pdf|zip|json|xml|x-joplin))/

function invalid(message) {
  return { error: { code: 'EINVAL', message } }
}

function failure(error) {
  return { error: { code: error?.code || 'EIO', message: error?.message || 'Request failed.' } }
}

function success(output) {
  return { ok: true, output }
}

function asObject(args) {
  if (args === undefined || args === null) return {}
  if (typeof args !== 'object' || Array.isArray(args)) return null
  return args
}

function rejectUnknown(args, allowed) {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) return invalid(`Unknown argument: ${key}`)
  }
  return null
}

function text(args, name, { required = false, max = 0 } = {}) {
  const value = args[name]
  if (value === undefined || value === null) {
    return required ? invalid(`${name} is required.`) : undefined
  }
  if (typeof value !== 'string') return invalid(`${name} must be a string.`)
  if (required && !value.trim()) return invalid(`${name} must not be empty.`)
  if (max && value.length > max) return invalid(`${name} must be at most ${max} characters.`)
  return value
}

function boolean(args, name) {
  const value = args[name]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') return invalid(`${name} must be a boolean.`)
  return value
}

function integer(args, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = args[name]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return invalid(`${name} must be an integer from ${min} to ${max}.`)
  }
  return value
}

async function notebooks() {
  return api('/api/notebooks')
}

const searchNotes = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['query', 'limit'])
  if (unknown) return unknown
  const query = text(input, 'query', { required: true, max: MAX_QUERY })
  if (query?.error) return query
  const limit = integer(input, 'limit', { min: 1, max: 100 }) ?? 20
  if (limit?.error) return limit
  try {
    const result = await api(`/api/notes?query=${encodeURIComponent(query.trim())}&limit=${limit}`)
    return success({
      items: result.items.map((note) => ({
        id: note.id,
        title: note.title || 'Untitled',
        notebookId: note.notebookId,
        excerpt: note.excerpt || '',
        updatedTime: note.updatedTime || 0,
      })),
      total: result.total,
    })
  } catch (error) {
    return failure(error)
  }
}

const createNotebook = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['title', 'parentId'])
  if (unknown) return unknown
  const title = text(input, 'title', { required: true, max: MAX_TITLE })
  if (title?.error) return title
  const parentId = text(input, 'parentId', { max: MAX_TITLE })
  if (parentId?.error) return parentId
  try {
    const created = await api(
      '/api/notebooks',
      jsonRequest('POST', { title: title.trim(), parentId: parentId || '' }),
    )
    return success({ id: created.id, title: created.title, parentId: created.parentId || '' })
  } catch (error) {
    return failure(error)
  }
}

const createNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['title', 'body', 'notebookId', 'notebookTitle', 'isTodo'])
  if (unknown) return unknown
  const title = text(input, 'title', { required: true, max: MAX_TITLE })
  if (title?.error) return title
  const body = text(input, 'body', { max: MAX_BODY })
  if (body?.error) return body
  const notebookId = text(input, 'notebookId', { max: MAX_TITLE })
  if (notebookId?.error) return notebookId
  const notebookTitle = text(input, 'notebookTitle', { max: MAX_TITLE })
  if (notebookTitle?.error) return notebookTitle
  const isTodo = boolean(input, 'isTodo')
  if (isTodo?.error) return isTodo

  try {
    let targetId = notebookId
    if (targetId) {
      const existing = await notebooks()
      if (!existing.some((notebook) => notebook.id === targetId)) {
        return { error: { code: 'ENOENT', message: 'Notebook not found.' } }
      }
    } else {
      const existing = await notebooks()
      const wanted = notebookTitle?.trim()
      let notebook = wanted
        ? existing.find((item) => item.title.toLowerCase() === wanted.toLowerCase())
        : existing[0]
      if (!notebook && wanted) {
        notebook = await api('/api/notebooks', jsonRequest('POST', { title: wanted }))
      }
      if (!notebook) {
        return { error: { code: 'ENOENT', message: 'No notebook exists. Pass notebookTitle to create one.' } }
      }
      targetId = notebook.id
    }
    const cleanTitle = title.trim()
    const created = await api(
      '/api/notes',
      jsonRequest('POST', {
        notebookId: targetId,
        title: cleanTitle,
        body: body || '',
        isTodo: Boolean(isTodo),
      }),
    )
    return success({ id: created.id, notebookId: targetId, title: cleanTitle })
  } catch (error) {
    return failure(error)
  }
}

const updateNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['id', 'title', 'body', 'isTodo', 'todoCompleted', 'notebookId'])
  if (unknown) return unknown
  const id = text(input, 'id', { required: true, max: MAX_TITLE })
  if (id?.error) return id
  const title = text(input, 'title', { max: MAX_TITLE })
  if (title?.error) return title
  const body = text(input, 'body', { max: MAX_BODY })
  if (body?.error) return body
  const isTodo = boolean(input, 'isTodo')
  if (isTodo?.error) return isTodo
  const todoCompleted = boolean(input, 'todoCompleted')
  if (todoCompleted?.error) return todoCompleted
  const notebookId = text(input, 'notebookId', { max: MAX_TITLE })
  if (notebookId?.error) return notebookId
  if (notebookId !== undefined && !notebookId.trim()) return invalid('notebookId must not be empty.')

  const payload = {}
  if (title !== undefined) payload.title = title
  if (body !== undefined) payload.body = body
  if (isTodo !== undefined) payload.isTodo = isTodo
  if (todoCompleted !== undefined) payload.todoCompleted = todoCompleted
  if (notebookId !== undefined) payload.notebookId = notebookId
  if (!Object.keys(payload).length) return invalid('Provide at least one field to update.')

  try {
    const updated = await api(`/api/notes/${encodeURIComponent(id)}`, jsonRequest('PATCH', payload))
    return success({ id: updated.id })
  } catch (error) {
    return failure(error)
  }
}

const tagNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['noteId', 'title', 'remove'])
  if (unknown) return unknown
  const noteId = text(input, 'noteId', { required: true, max: MAX_TITLE })
  if (noteId?.error) return noteId
  const title = text(input, 'title', { required: true, max: MAX_TAG })
  if (title?.error) return title
  const remove = boolean(input, 'remove')
  if (remove?.error) return remove

  try {
    if (!remove) {
      const tag = await api(
        `/api/notes/${encodeURIComponent(noteId)}/tags`,
        jsonRequest('POST', { title: title.trim() }),
      )
      return success({ id: tag.id, title: tag.title, removed: false })
    }
    const tags = await api('/api/tags')
    const wanted = title.trim().toLowerCase()
    const tag = tags.find((item) => String(item.title).toLowerCase() === wanted)
    if (!tag) return invalid(`Tag not found: ${title.trim()}`)
    await api(`/api/notes/${encodeURIComponent(noteId)}/tags/${encodeURIComponent(tag.id)}`, {
      method: 'DELETE',
    })
    return success({ id: tag.id, title: tag.title, removed: true })
  } catch (error) {
    return failure(error)
  }
}

function ascii(bytes, start, length) {
  let value = ''
  for (let index = 0; index < length && start + index < bytes.length; index += 1) {
    value += String.fromCharCode(bytes[start + index])
  }
  return value
}

function detectImageMime(bytes) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  const head6 = ascii(bytes, 0, 6)
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp'
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp'
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 0x2a))
  ) {
    return 'image/tiff'
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4)
    if (brand === 'avif' || brand === 'avis') return 'image/avif'
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'mif1') return 'image/heic'
  }
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) {
    return 'image/x-icon'
  }
  if (bytes.length <= 1024 * 1024) {
    const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096))).trim()
    if (/^<svg[\s>]/i.test(text) || (/^<\?xml/i.test(text) && /<svg[\s>]/i.test(text))) {
      return 'image/svg+xml'
    }
  }
  return null
}

function decodeBase64(value) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const attachImage = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['noteId', 'fileName', 'dataBase64'])
  if (unknown) return unknown
  const noteId = text(input, 'noteId', { required: true, max: MAX_TITLE })
  if (noteId?.error) return noteId
  const fileName = text(input, 'fileName', { required: true, max: MAX_FILE_NAME })
  if (fileName?.error) return fileName
  const dataBase64 = text(input, 'dataBase64', { required: true })
  if (dataBase64?.error) return dataBase64

  const base64 = dataBase64.replace(/\s+/g, '')
  if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return invalid('dataBase64 must be valid base64.')
  }
  if (base64.length > MAX_BASE64) return invalid('Image is larger than 32 MiB.')

  let bytes
  try {
    bytes = decodeBase64(base64)
  } catch {
    return invalid('dataBase64 must be valid base64.')
  }
  if (bytes.byteLength > MAX_IMAGE) return invalid('Image is larger than 32 MiB.')
  const mime = detectImageMime(bytes)
  if (!mime || !ALLOWED_MIME.test(mime) || !mime.startsWith('image/')) {
    return invalid('The data is not a supported image format.')
  }

  try {
    const resource = await uploadBytes(noteId, bytes, fileName, mime, { timeout: 60000 })
    return success({ id: resource.id, title: resource.title, mime: resource.mime, size: resource.size })
  } catch (error) {
    return failure(error)
  }
}

export async function registerActions() {
  let actions
  try {
    // Keep a runtime without acde:actions (0.1.3) from failing the page.
    const specifier = ['acde', 'actions'].join(':')
    ;({ actions } = await import(/* @vite-ignore */ specifier))
  } catch {
    return false
  }
  if (!actions || typeof actions.handle !== 'function') return false
  const handlers = {
    create_notebook: createNotebook,
    create_note: createNote,
    update_note: updateNote,
    tag_note: tagNote,
    attach_image: attachImage,
    search_notes: searchNotes,
  }
  let registered = 0
  for (const [name, handler] of Object.entries(handlers)) {
    try {
      actions.handle(name, handler)
      registered += 1
    } catch (error) {
      // A stale acde.config.jsonc may not list every handler yet. The others
      // must still register so the app stays usable.
      console.error(`Could not register action ${name}`, error)
    }
  }
  return registered > 0
}

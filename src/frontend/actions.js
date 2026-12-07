import { api, jsonRequest, uploadBytes } from './api.js'

// Mirrors the action schemas in acde.config.jsonc. Validation is deliberately
// local: an agent gets a stable EINVAL before a malformed value reaches the
// backend, and every handler returns the same {ok, output} / {error} shape.

const MAX_NOTEBOOK_TITLE = 200
const MAX_NOTE_TITLE = 500
const MAX_BODY = 5_000_000
const MAX_TAG = 128
const MAX_FILE_NAME = 255
const MAX_QUERY = 200
const MAX_ID = 512
const MAX_IMAGE = 32 * 1024 * 1024
const MAX_BASE64 = Math.ceil(MAX_IMAGE / 3) * 4
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']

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
  const unknown = rejectUnknown(input, ['title'])
  if (unknown) return unknown
  const title = text(input, 'title', { required: true, max: MAX_NOTEBOOK_TITLE })
  if (title?.error) return title
  try {
    const created = await api('/api/notebooks', jsonRequest('POST', { title: title.trim() }))
    return success({ id: created.id, title: created.title })
  } catch (error) {
    return failure(error)
  }
}

const createNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['title', 'body', 'notebookId', 'notebookTitle', 'isTodo'])
  if (unknown) return unknown
  const title = text(input, 'title', { required: true, max: MAX_NOTE_TITLE })
  if (title?.error) return title
  const body = text(input, 'body', { max: MAX_BODY })
  if (body?.error) return body
  const notebookId = text(input, 'notebookId', { max: MAX_ID })
  if (notebookId?.error) return notebookId
  const notebookTitle = text(input, 'notebookTitle', { max: MAX_NOTEBOOK_TITLE })
  if (notebookTitle?.error) return notebookTitle
  const isTodo = boolean(input, 'isTodo')
  if (isTodo?.error) return isTodo

  try {
    const existing = await notebooks()
    let target = null
    if (notebookId) {
      target = existing.find((notebook) => notebook.id === notebookId)
    } else if (notebookTitle !== undefined) {
      const wanted = notebookTitle.trim().toLowerCase()
      target = existing.find((notebook) => String(notebook.title).toLowerCase() === wanted)
    } else {
      target = existing[0]
    }
    if (!target) {
      return {
        error: {
          code: 'ENOENT',
          message: notebookId
            ? 'Notebook not found.'
            : 'No matching notebook exists. Create one first or pass its id.',
        },
      }
    }
    const cleanTitle = title.trim()
    const created = await api(
      '/api/notes',
      jsonRequest('POST', {
        notebookId: target.id,
        title: cleanTitle,
        body: body || '',
        isTodo: Boolean(isTodo),
      }),
    )
    return success({ id: created.id, notebookId: target.id, title: cleanTitle })
  } catch (error) {
    return failure(error)
  }
}

const updateNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['noteId', 'title', 'body', 'isTodo'])
  if (unknown) return unknown
  const noteId = text(input, 'noteId', { required: true, max: MAX_ID })
  if (noteId?.error) return noteId
  const title = text(input, 'title', { max: MAX_NOTE_TITLE })
  if (title?.error) return title
  const body = text(input, 'body', { max: MAX_BODY })
  if (body?.error) return body
  const isTodo = boolean(input, 'isTodo')
  if (isTodo?.error) return isTodo

  const payload = {}
  if (title !== undefined) payload.title = title
  if (body !== undefined) payload.body = body
  if (isTodo !== undefined) payload.isTodo = isTodo
  if (!Object.keys(payload).length) return invalid('Provide title, body, or isTodo to update.')

  try {
    await api(`/api/notes/${encodeURIComponent(noteId)}`, jsonRequest('PATCH', payload))
    // The PATCH contract returns only the id, so read the stored values back
    // instead of echoing what the caller sent.
    const note = await api(`/api/notes/${encodeURIComponent(noteId)}`)
    return success({ id: note.id, title: note.title || '', updatedTime: note.updatedTime || 0 })
  } catch (error) {
    return failure(error)
  }
}

const tagNote = async (args) => {
  const input = asObject(args)
  if (!input) return invalid('Arguments must be an object.')
  const unknown = rejectUnknown(input, ['noteId', 'tag', 'action'])
  if (unknown) return unknown
  const noteId = text(input, 'noteId', { required: true, max: MAX_ID })
  if (noteId?.error) return noteId
  const tag = text(input, 'tag', { required: true, max: MAX_TAG })
  if (tag?.error) return tag
  const action = input.action
  if (action !== 'add' && action !== 'remove') {
    return invalid('action must be "add" or "remove".')
  }
  const cleanTag = tag.trim()

  try {
    if (action === 'add') {
      const created = await api(
        `/api/notes/${encodeURIComponent(noteId)}/tags`,
        jsonRequest('POST', { title: cleanTag }),
      )
      return success({ noteId, tag: created.title || cleanTag, tagged: true })
    }
    const tags = await api('/api/tags')
    const wanted = cleanTag.toLowerCase()
    const found = tags.find((item) => String(item.title).toLowerCase() === wanted)
    if (!found) return success({ noteId, tag: cleanTag, tagged: false })
    await api(`/api/notes/${encodeURIComponent(noteId)}/tags/${encodeURIComponent(found.id)}`, {
      method: 'DELETE',
    })
    return success({ noteId, tag: found.title || cleanTag, tagged: false })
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
  const text = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^﻿/, '').trimStart()
  if (/^<svg[\s>]/i.test(text) || (/^<\?xml/i.test(text) && /<svg[\s>]/i.test(text))) {
    return 'image/svg+xml'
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
  const unknown = rejectUnknown(input, ['noteId', 'fileName', 'mimeType', 'dataBase64'])
  if (unknown) return unknown
  const noteId = text(input, 'noteId', { required: true, max: MAX_ID })
  if (noteId?.error) return noteId
  const fileName = text(input, 'fileName', { required: true, max: MAX_FILE_NAME })
  if (fileName?.error) return fileName
  const mimeType = text(input, 'mimeType', { required: true, max: 64 })
  if (mimeType?.error) return mimeType
  if (!IMAGE_TYPES.includes(mimeType)) {
    return invalid(`mimeType must be one of: ${IMAGE_TYPES.join(', ')}.`)
  }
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
  const detected = detectImageMime(bytes)
  if (!detected) return invalid('The data is not an image.')
  if (detected !== mimeType) {
    return invalid(`mimeType is ${mimeType}, but the data is ${detected}.`)
  }

  try {
    const resource = await uploadBytes(noteId, bytes, fileName, mimeType, { timeout: 60000 })
    const label = fileName.replace(/[[\]]/g, '\\$&')
    return success({
      noteId,
      resourceId: resource.id,
      markdown: `![${label}](:/${resource.id})`,
    })
  } catch (error) {
    return failure(error)
  }
}

// The page, not the action, decides what is on screen. A write that succeeded
// must tell the open window to read again; one event per action keeps that
// independent of how many items the action touched.
function notifyDataChanged(reason) {
  document.dispatchEvent(new CustomEvent('joplin:data-changed', { detail: { reason } }))
}

function mutating(reason, handler) {
  return async (args, call) => {
    const result = await handler(args, call)
    if (result?.ok) notifyDataChanged(reason)
    return result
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
    create_notebook: mutating('create_notebook', createNotebook),
    create_note: mutating('create_note', createNote),
    update_note: mutating('update_note', updateNote),
    tag_note: mutating('tag_note', tagNote),
    attach_image: mutating('attach_image', attachImage),
    search_notes: searchNotes,
  }
  let registered = 0
  for (const [name, handler] of Object.entries(handlers)) {
    try {
      actions.handle(name, handler)
      registered += 1
    } catch (error) {
      // A runtime may expose fewer actions than this build expects. The rest
      // must still register so the app stays usable.
      console.error(`Could not register action ${name}`, error)
    }
  }
  return registered > 0
}

import { api, jsonRequest } from './api.js'

const MAX_QUERY = 200

function error(code, message) {
  return { error: { code, message } }
}

function rejectUnknown(args, allowed) {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) return error('bad_args', `Unknown argument: ${key}`)
  }
  return null
}

function text(value, name, { required = false, max = 0 } = {}) {
  if (value === undefined || value === null) {
    if (required) return error('bad_args', `${name} is required.`)
    return undefined
  }
  if (typeof value !== 'string') return error('bad_args', `${name} must be a string.`)
  if (required && !value.trim()) return error('bad_args', `${name} must not be empty.`)
  if (max && value.length > max) return error('bad_args', `${name} is too long.`)
  return value
}

const searchNotes = async (args) => {
  if (!args || typeof args !== 'object') return error('bad_args', 'Arguments must be an object.')
  const unknown = rejectUnknown(args, ['query', 'limit'])
  if (unknown) return unknown
  const query = text(args.query, 'query', { required: true, max: MAX_QUERY })
  if (query?.error) return query
  const limit = args.limit === undefined ? 20 : Number(args.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return error('bad_args', 'limit must be an integer from 1 to 100.')
  }
  try {
    const result = await api(`/api/notes?query=${encodeURIComponent(query.trim())}&limit=${limit}`)
    return {
      ok: true,
      output: {
        items: result.items.map((note) => ({
          id: note.id,
          title: note.title || 'Untitled',
          notebookId: note.notebookId,
          excerpt: note.excerpt || '',
          updatedTime: note.updatedTime || 0,
        })),
        total: result.total,
      },
    }
  } catch (failure) {
    return error(failure.code || 'failed', failure.message)
  }
}

const createNote = async (args) => {
  if (!args || typeof args !== 'object') return error('bad_args', 'Arguments must be an object.')
  const unknown = rejectUnknown(args, ['title', 'body', 'notebookId', 'notebookTitle', 'isTodo'])
  if (unknown) return unknown
  const title = text(args.title, 'title', { required: true, max: 512 })
  if (title?.error) return title
  const body = text(args.body, 'body', { max: 5_000_000 })
  if (body?.error) return body
  const notebookId = text(args.notebookId, 'notebookId')
  if (notebookId?.error) return notebookId
  const notebookTitle = text(args.notebookTitle, 'notebookTitle', { max: 512 })
  if (notebookTitle?.error) return notebookTitle
  if (args.isTodo !== undefined && typeof args.isTodo !== 'boolean') {
    return error('bad_args', 'isTodo must be a boolean.')
  }

  try {
    let targetId = notebookId
    if (!targetId) {
      const notebooks = await api('/api/notebooks')
      const wanted = notebookTitle?.trim()
      const found = wanted
        ? notebooks.find((notebook) => notebook.title.toLowerCase() === wanted.toLowerCase())
        : notebooks[0]
      let notebook = found
      if (!notebook && wanted) {
        notebook = await api('/api/notebooks', jsonRequest('POST', { title: wanted }))
      }
      if (!notebook) return error('failed', 'No notebook exists. Pass notebookTitle to create one.')
      targetId = notebook.id
    }
    const created = await api('/api/notes', jsonRequest('POST', {
      notebookId: targetId,
      title: title.trim(),
      body: body || '',
      isTodo: Boolean(args.isTodo),
    }))
    return { ok: true, output: { id: created.id, notebookId: targetId, title: title.trim() } }
  } catch (failure) {
    return error(failure.code || 'failed', failure.message)
  }
}

const exportNotebook = async (args) => {
  if (!args || typeof args !== 'object') return error('bad_args', 'Arguments must be an object.')
  const unknown = rejectUnknown(args, ['notebookId'])
  if (unknown) return unknown
  const notebookId = text(args.notebookId, 'notebookId')
  if (notebookId?.error) return notebookId
  try {
    const result = await api('/api/export', jsonRequest('POST', {
      format: 'jex',
      notebookId: notebookId || undefined,
    }))
    return { ok: true, output: { file: result.file, size: result.size } }
  } catch (failure) {
    return error(failure.code || 'failed', failure.message)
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
  actions.handle('search_notes', searchNotes)
  actions.handle('create_note', createNote)
  actions.handle('export_notebook', exportNotebook)
  return true
}

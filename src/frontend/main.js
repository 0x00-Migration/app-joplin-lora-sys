import { api, jsonRequest, readBytes, uploadResource } from './api.js'
import { registerActions } from './actions.js'
import { confirmAction, promptText } from './dialogs.js'
import { renderMarkdown } from './markdown.js'
import {
  formatBytes,
  formatDateTime,
  formatListTime,
  getLocale,
  plural,
  setLocale,
  t,
  translate,
} from '../i18n.js'

const MAX_UPLOAD = 32 * 1024 * 1024
const ALLOWED_MIME = /^(image\/|audio\/|video\/|text\/|application\/(pdf|zip|json|xml|x-joplin))/
const SAVE_DELAY = 800
const HEALTH_TIMEOUT = 4000
const READY_POLL = 20000
const DOWN_POLL = 4000
const AUDIT_TIMEOUT = 30000
const AUDIT_PATHS = {
  links: '/api/audit/links',
  attachments: '/api/audit/attachments',
  tags: '/api/audit/tags',
  duplicates: '/api/audit/duplicates',
}
const AUDIT_KEYS = Object.keys(AUDIT_PATHS)

const els = {
  app: document.querySelector('#app'),
  searchForm: document.querySelector('#search-form'),
  search: document.querySelector('#search'),
  searchClear: document.querySelector('#search-clear'),
  searchSummary: document.querySelector('#search-summary'),
  searchSummaryText: document.querySelector('#search-summary-text'),
  searchSummaryClear: document.querySelector('#search-summary-clear'),
  newNote: document.querySelector('#new-note'),
  newNoteList: document.querySelector('#new-note-list'),
  emptyNewNote: document.querySelector('#empty-new-note'),
  export: document.querySelector('#export'),
  language: document.querySelector('#language'),
  engineBanner: document.querySelector('#engine-banner'),
  engineBannerText: document.querySelector('#engine-banner-text'),
  engineRetry: document.querySelector('#engine-retry'),
  engineStatus: document.querySelector('#engine-status'),
  notebooksCount: document.querySelector('#notebooks-count'),
  notebooksLoading: document.querySelector('#notebooks-loading'),
  notebooksEmpty: document.querySelector('#notebooks-empty'),
  notebooksEmptyAction: document.querySelector('#notebooks-empty-action'),
  notebooksError: document.querySelector('#notebooks-error'),
  notebooksErrorText: document.querySelector('#notebooks-error-text'),
  notebooksRetry: document.querySelector('#notebooks-retry'),
  notebookList: document.querySelector('#notebook-list'),
  newNotebook: document.querySelector('#new-notebook'),
  renameNotebook: document.querySelector('#rename-notebook'),
  deleteNotebook: document.querySelector('#delete-notebook'),
  notesCount: document.querySelector('#notes-count'),
  notesLoading: document.querySelector('#notes-loading'),
  notesEmpty: document.querySelector('#notes-empty'),
  notesEmptyTitle: document.querySelector('#notes-empty-title'),
  notesEmptyBody: document.querySelector('#notes-empty-body'),
  notesEmptyAction: document.querySelector('#notes-empty-action'),
  notesError: document.querySelector('#notes-error'),
  notesErrorText: document.querySelector('#notes-error-text'),
  notesRetry: document.querySelector('#notes-retry'),
  noteList: document.querySelector('#note-list'),
  editorEmpty: document.querySelector('#editor-empty'),
  editorLoading: document.querySelector('#editor-loading'),
  editorError: document.querySelector('#editor-error'),
  editorErrorText: document.querySelector('#editor-error-text'),
  editorRetry: document.querySelector('#editor-retry'),
  editorShell: document.querySelector('#editor-shell'),
  title: document.querySelector('#note-title'),
  body: document.querySelector('#note-body'),
  noteTime: document.querySelector('#note-time'),
  saveState: document.querySelector('#save-state'),
  saveRetry: document.querySelector('#save-retry'),
  todoToggle: document.querySelector('#todo-toggle'),
  todoCompletedWrap: document.querySelector('#todo-completed-wrap'),
  todoCompleted: document.querySelector('#todo-completed'),
  attach: document.querySelector('#attach'),
  fileInput: document.querySelector('#file-input'),
  deleteNote: document.querySelector('#delete-note'),
  editorBody: document.querySelector('#editor-body'),
  dropOverlay: document.querySelector('#drop-overlay'),
  preview: document.querySelector('#preview'),
  tagList: document.querySelector('#tag-list'),
  tagsEmpty: document.querySelector('#tags-empty'),
  tagForm: document.querySelector('#tag-form'),
  tagInput: document.querySelector('#tag-input'),
  tagSubmit: document.querySelector('#tag-submit'),
  resourceList: document.querySelector('#resource-list'),
  resourcesEmpty: document.querySelector('#resources-empty'),
  message: document.querySelector('#message'),
  messageDismiss: document.querySelector('#message-dismiss'),
  health: document.querySelector('#health'),
  healthPanel: document.querySelector('#health-panel'),
  healthClose: document.querySelector('#health-close'),
  healthHeading: document.querySelector('#health-heading'),
}

const auditSections = Object.fromEntries(
  AUDIT_KEYS.map((key) => [
    key,
    {
      summary: document.querySelector(`#health-${key}-summary`),
      loading: document.querySelector(`#health-${key}-loading`),
      error: document.querySelector(`#health-${key}-error`),
      retry: document.querySelector(`#health-${key}-retry`),
      empty: document.querySelector(`#health-${key}-empty`),
      list: document.querySelector(`#health-${key}-list`),
    },
  ]),
)

const state = {
  notebooks: [],
  notes: [],
  notesTotal: 0,
  selectedNotebookId: null,
  selectedNoteId: null,
  note: null,
  query: '',
  notebooksStatus: 'loading',
  notesStatus: 'idle',
  noteStatus: 'idle',
  notebooksError: '',
  notesError: '',
  noteError: '',
  engine: { phase: 'starting', version: '', message: '' },
  saveStatus: 'idle',
  dirty: false,
  busy: new Set(),
  exporting: false,
  loaded: false,
  focusTarget: null,
  noteToken: 0,
  searchToken: 0,
  renderedNoteId: null,
  healthInFlight: false,
  healthTimer: 0,
  waking: false,
  saveTimer: 0,
  searchTimer: 0,
  statusTimer: 0,
  audit: {
    open: false,
    reports: {
      links: { status: 'idle', data: null, error: '', token: 0 },
      attachments: { status: 'idle', data: null, error: '', token: 0 },
      tags: { status: 'idle', data: null, error: '', token: 0 },
      duplicates: { status: 'idle', data: null, error: '', token: 0 },
    },
  },
}

let saveChain = Promise.resolve()
let refreshChain = Promise.resolve()
let dragDepth = 0

function guard(fn) {
  return (...args) => {
    Promise.resolve()
      .then(() => fn(...args))
      .catch((error) => {
        console.error(error)
        setStatus(t('errors.generic'), { tone: 'error' })
      })
  }
}

function setBusy(key, on) {
  if (on) state.busy.add(key)
  else state.busy.delete(key)
  updateControls()
}

function isReady() {
  return state.engine.phase === 'ready'
}

function currentNotebook() {
  return state.notebooks.find((notebook) => notebook.id === state.selectedNotebookId) || null
}

function notebookName(id) {
  return state.notebooks.find((notebook) => notebook.id === id)?.title || ''
}

function noteName(note) {
  return note?.title || t('common.untitled')
}

function messageFor(error, fallbackKey) {
  if (error?.code === 'ETIMEDOUT') return t('errors.timeout')
  if (error?.code === 'ENOENT') return t('errors.notFound')
  if (error?.code === 'ECONFLICT') return t('errors.conflict')
  if (error?.code === 'EINVAL') return t('errors.invalid')
  return t(fallbackKey)
}

function setStatus(text, { tone = 'info', sticky = false } = {}) {
  clearTimeout(state.statusTimer)
  els.message.textContent = text
  els.message.dataset.tone = tone
  els.message.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite')
  els.messageDismiss.hidden = !text
  if (text && !sticky) {
    state.statusTimer = setTimeout(clearStatus, tone === 'error' ? 8000 : 4000)
  }
}

function clearStatus() {
  clearTimeout(state.statusTimer)
  els.message.textContent = ''
  delete els.message.dataset.tone
  els.messageDismiss.hidden = true
}

// --- engine -------------------------------------------------------------

async function checkHealth() {
  if (state.healthInFlight) return
  state.healthInFlight = true
  try {
    let health
    try {
      health = await api('/api/health', { cache: 'no-store' }, { timeout: HEALTH_TIMEOUT })
    } catch {
      applyEngine({ phase: 'backend-offline', message: '' })
      return
    }
    const engine = health?.engine || {}
    if (engine.state === 'ready') {
      // stats is a convenience snapshot; a null value means that query failed,
      // not that the engine is unusable.
      applyEngine({ phase: 'ready', version: engine.version || '', message: '' })
    } else if (engine.state === 'starting') {
      applyEngine({ phase: 'starting', version: engine.version || '', message: '' })
      // The backend reports "starting" until something asks the engine to
      // start. Health checks alone never do, so wake it with a real call.
      void wakeEngine()
    } else {
      applyEngine({ phase: 'error', version: engine.version || '', message: engine.error || '' })
      void wakeEngine()
    }
  } finally {
    state.healthInFlight = false
    clearTimeout(state.healthTimer)
    const delay = state.engine.phase === 'ready' ? READY_POLL : DOWN_POLL
    state.healthTimer = setTimeout(() => {
      void checkHealth()
    }, delay)
  }
}

function applyEngine(next) {
  const previous = state.engine.phase
  const wasDown = previous === 'error' || previous === 'backend-offline'
  state.engine = { ...state.engine, ...next }
  const down = next.phase === 'error' || next.phase === 'backend-offline'
  if (down && !state.loaded && state.notebooksStatus === 'loading') {
    // Without a first load there is no list to keep; show the reason instead
    // of a skeleton that will never finish.
    state.notebooksStatus = 'error'
    state.notebooksError = t(next.phase === 'backend-offline' ? 'errors.offline' : 'errors.engine')
    renderNotebooks()
  }
  renderEngine()
  if (next.phase === 'ready' && previous !== 'ready') {
    if (!state.loaded) {
      state.loaded = true
      void loadNotebooks()
    } else if (wasDown) {
      setStatus(t('engine.back'), { tone: 'ok' })
      void reloadAfterRecovery()
    }
  }
}

async function wakeEngine() {
  if (state.waking) return
  state.waking = true
  try {
    await api('/api/notebooks', {}, { timeout: 12000 })
  } catch {
    // The health poll reports the real state.
  } finally {
    state.waking = false
  }
}

async function reloadAfterRecovery() {
  if (state.dirty) await flushSave()
  await loadNotebooks({ selectId: state.selectedNotebookId })
}

async function retryEngine() {
  setBusy('engine', true)
  setStatus(t('engine.recovering'), { sticky: true })
  try {
    await wakeEngine()
    await checkHealth()
  } finally {
    setBusy('engine', false)
  }
}

// --- notebooks ----------------------------------------------------------

async function loadNotebooks({ selectId = null } = {}) {
  const previousNotebook = state.selectedNotebookId
  const previousNote = state.selectedNoteId
  state.notebooksStatus = 'loading'
  renderNotebooks()
  try {
    const list = await api('/api/notebooks', {}, { timeout: 20000 })
    state.notebooks = Array.isArray(list) ? list : []
    state.notebooksStatus = state.notebooks.length ? 'ready' : 'empty'
    let selected = selectId && state.notebooks.some((item) => item.id === selectId) ? selectId : previousNotebook
    if (!state.notebooks.some((item) => item.id === selected)) selected = state.notebooks[0]?.id ?? null
    const changed = selected !== previousNotebook
    state.selectedNotebookId = selected
    if (!selected) {
      state.notes = []
      state.notesTotal = 0
      state.notesStatus = 'idle'
      state.selectedNoteId = null
      state.note = null
      state.noteStatus = 'idle'
      state.renderedNoteId = null
      renderNotebooks()
      renderNotes()
      renderNote()
      return
    }
    if (changed) {
      state.selectedNoteId = null
      state.note = null
      state.noteStatus = 'idle'
      state.renderedNoteId = null
    }
    renderNotebooks()
    await loadNotes({
      preferredId: changed ? null : previousNote,
      selectFirst: changed || !state.selectedNoteId,
    })
  } catch (error) {
    state.notebooksStatus = 'error'
    state.notebooksError = messageFor(error, 'errors.loadNotebooks')
    renderNotebooks()
    setStatus(state.notebooksError, { tone: 'error' })
  }
}

async function refreshNotebooks() {
  try {
    const list = await api('/api/notebooks', {}, { timeout: 20000 })
    state.notebooks = Array.isArray(list) ? list : []
    state.notebooksStatus = state.notebooks.length ? 'ready' : 'empty'
    if (!state.notebooks.some((item) => item.id === state.selectedNotebookId)) {
      state.selectedNotebookId = state.notebooks[0]?.id ?? null
    }
    renderNotebooks()
  } catch {
    // The current list stays visible; the next explicit load reports errors.
  }
}

async function selectNotebook(id) {
  if (!id || id === state.selectedNotebookId) return
  const saved = await flushSave()
  if (!saved) {
    state.focusTarget = null
    return
  }
  state.selectedNotebookId = id
  state.selectedNoteId = null
  state.note = null
  state.noteStatus = 'idle'
  state.renderedNoteId = null
  state.query = ''
  els.search.value = ''
  els.searchClear.hidden = true
  state.searchToken += 1
  renderNotebooks()
  await loadNotes({ selectFirst: true })
  state.focusTarget = 'notebooks'
  renderNotebooks()
}

async function createNotebook() {
  if (!isReady()) {
    setStatus(t('errors.engine'), { tone: 'error' })
    return
  }
  const name = await promptText({
    title: t('dialog.newNotebook.title'),
    body: t('dialog.newNotebook.body'),
    label: t('dialog.newNotebook.label'),
    placeholder: t('dialog.newNotebook.placeholder'),
    confirmText: t('dialog.newNotebook.confirm'),
    maxLength: 512,
  })
  if (name === null) return
  setBusy('create-notebook', true)
  try {
    const created = await api('/api/notebooks', jsonRequest('POST', { title: name }), { timeout: 20000 })
    await loadNotebooks({ selectId: created.id })
    state.focusTarget = 'notebooks'
    renderNotebooks()
  } catch (error) {
    setStatus(messageFor(error, 'errors.createNotebook'), { tone: 'error' })
  } finally {
    setBusy('create-notebook', false)
  }
}

async function renameNotebook() {
  const notebook = currentNotebook()
  if (!notebook || !isReady()) return
  const name = await promptText({
    title: t('dialog.renameNotebook.title'),
    body: t('dialog.renameNotebook.body', { name: notebook.title || t('common.untitled') }),
    label: t('dialog.renameNotebook.label'),
    value: notebook.title,
    confirmText: t('dialog.renameNotebook.confirm'),
    maxLength: 512,
  })
  if (name === null || name === notebook.title) return
  setBusy('rename-notebook', true)
  try {
    await api(
      `/api/notebooks/${encodeURIComponent(notebook.id)}`,
      jsonRequest('PATCH', { title: name }),
      { timeout: 20000 },
    )
    await refreshNotebooks()
  } catch (error) {
    setStatus(messageFor(error, 'errors.renameNotebook'), { tone: 'error' })
  } finally {
    setBusy('rename-notebook', false)
  }
}

async function deleteNotebook() {
  const notebook = currentNotebook()
  if (!notebook || !isReady()) return
  const ok = await confirmAction({
    title: t('dialog.deleteNotebook.title'),
    body: t('dialog.deleteNotebook.body', { name: notebook.title || t('common.untitled') }),
    confirmText: t('dialog.deleteNotebook.confirm'),
  })
  if (!ok) return
  const saved = await flushSave()
  if (!saved) return
  setBusy('delete-notebook', true)
  try {
    await api(`/api/notebooks/${encodeURIComponent(notebook.id)}`, { method: 'DELETE' }, { timeout: 20000 })
    state.selectedNotebookId = null
    state.selectedNoteId = null
    state.note = null
    state.noteStatus = 'idle'
    state.renderedNoteId = null
    await loadNotebooks()
    state.focusTarget = 'notebooks'
    renderNotebooks()
  } catch (error) {
    setStatus(messageFor(error, 'errors.deleteNotebook'), { tone: 'error' })
  } finally {
    setBusy('delete-notebook', false)
  }
}

// --- notes --------------------------------------------------------------

async function loadNotes({ preferredId = null, selectFirst = false, keepMissing = false } = {}) {
  const notebookId = state.selectedNotebookId
  if (!notebookId) {
    state.notes = []
    state.notesTotal = 0
    state.notesStatus = 'idle'
    renderNotes()
    return
  }
  state.notesStatus = 'loading'
  renderNotes()
  try {
    const result = await api(
      `/api/notes?notebookId=${encodeURIComponent(notebookId)}&limit=200`,
      {},
      { timeout: 20000 },
    )
    const items = Array.isArray(result.items) ? result.items : []
    state.notes = items
    state.notesTotal = Number.isFinite(result.total) ? result.total : items.length
    const keep = preferredId ?? state.selectedNoteId
    let nextId = items.some((item) => item.id === keep) ? keep : null
    if (!nextId && keepMissing) nextId = state.selectedNoteId
    if (!nextId) nextId = items[0]?.id ?? null
    state.notesStatus = items.length ? 'ready' : 'empty'
    if (nextId && nextId !== state.note?.id) {
      await openNote(nextId, { skipFlush: true })
    } else if (!nextId) {
      state.selectedNoteId = null
      state.note = null
      state.noteStatus = 'idle'
      state.renderedNoteId = null
      renderNote()
    }
    renderNotes()
  } catch (error) {
    state.notesStatus = 'error'
    state.notesError = messageFor(error, 'errors.loadNotes')
    renderNotes()
    setStatus(state.notesError, { tone: 'error' })
  }
}

function normalizeNote(note) {
  return {
    ...note,
    title: note.title || '',
    body: note.body || '',
    tags: Array.isArray(note.tags) ? note.tags : [],
    resources: Array.isArray(note.resources) ? note.resources : [],
    isTodo: Boolean(note.isTodo),
    todoCompleted: Boolean(note.todoCompleted),
  }
}

async function openNote(id, { skipFlush = false, force = false } = {}) {
  if (!id) {
    state.selectedNoteId = null
    state.note = null
    state.noteStatus = 'idle'
    state.renderedNoteId = null
    renderNote()
    renderNotes()
    return false
  }
  if (state.note?.id === id && !force) {
    state.selectedNoteId = id
    renderNotes()
    return true
  }
  if (!skipFlush) {
    const saved = await flushSave()
    if (!saved) {
      state.focusTarget = null
      return false
    }
  }
  state.selectedNoteId = id
  state.noteStatus = 'loading'
  state.note = null
  state.renderedNoteId = null
  const token = ++state.noteToken
  renderNote()
  renderNotes()
  try {
    const note = await api(`/api/notes/${encodeURIComponent(id)}`, {}, { timeout: 20000 })
    if (token !== state.noteToken) return false
    state.note = normalizeNote(note)
    state.noteStatus = 'ready'
    state.dirty = false
    state.saveStatus = 'saved'
    renderNote({ sync: true })
    return true
  } catch (error) {
    if (token !== state.noteToken) return false
    state.noteStatus = 'error'
    state.noteError = messageFor(error, 'errors.loadNote')
    renderNote()
    setStatus(state.noteError, { tone: 'error' })
    return false
  }
}

async function createNote() {
  if (!isReady()) {
    setStatus(t('errors.engine'), { tone: 'error' })
    return
  }
  if (!state.notebooks.length) {
    await createNotebook()
    if (!state.selectedNotebookId) return
  }
  const saved = await flushSave()
  if (!saved) return
  setBusy('create-note', true)
  try {
    const created = await api(
      '/api/notes',
      jsonRequest('POST', { notebookId: state.selectedNotebookId, title: '', body: '' }),
      { timeout: 20000 },
    )
    await refreshNotebooks()
    await loadNotes({ preferredId: created.id })
    els.title.focus()
    els.title.select()
  } catch (error) {
    setStatus(messageFor(error, 'errors.createNote'), { tone: 'error' })
  } finally {
    setBusy('create-note', false)
  }
}

async function deleteNote() {
  const note = state.note
  if (!note || !isReady()) return
  const ok = await confirmAction({
    title: t('dialog.deleteNote.title'),
    body: t('dialog.deleteNote.body', { name: noteName(note) }),
    confirmText: t('dialog.deleteNote.confirm'),
  })
  if (!ok) return
  clearTimeout(state.saveTimer)
  state.dirty = false
  setBusy('delete-note', true)
  try {
    await api(`/api/notes/${encodeURIComponent(note.id)}`, { method: 'DELETE' }, { timeout: 20000 })
    state.note = null
    state.noteStatus = 'idle'
    state.selectedNoteId = null
    state.renderedNoteId = null
    state.saveStatus = 'idle'
    await refreshNotebooks()
    await loadNotes({ selectFirst: true })
    state.focusTarget = 'notes'
    renderNotes()
  } catch (error) {
    setStatus(messageFor(error, 'errors.deleteNote'), { tone: 'error' })
  } finally {
    setBusy('delete-note', false)
  }
}

// --- save ---------------------------------------------------------------

function markDirty() {
  if (!state.note) return
  state.dirty = true
  state.saveStatus = 'idle'
  renderSaveState()
  clearTimeout(state.saveTimer)
  state.saveTimer = setTimeout(() => {
    void flushSave()
  }, SAVE_DELAY)
}

function flushSave() {
  saveChain = saveChain.then(saveLoop, saveLoop)
  return saveChain
}

async function saveLoop() {
  clearTimeout(state.saveTimer)
  if (!state.note || !state.dirty) return true
  if (!isReady()) return false
  while (state.note && state.dirty && isReady()) {
    const ok = await saveOnce()
    if (!ok) return false
  }
  return !state.dirty
}

async function saveOnce() {
  const note = state.note
  if (!note) return true
  const payload = { title: note.title, body: note.body }
  state.dirty = false
  state.saveStatus = 'saving'
  renderSaveState()
  try {
    await api(
      `/api/notes/${encodeURIComponent(note.id)}`,
      jsonRequest('PATCH', payload),
      { timeout: 20000 },
    )
    if (state.note?.id === note.id) {
      note.updatedTime = Date.now()
      state.saveStatus = 'saved'
      const item = state.notes.find((entry) => entry.id === note.id)
      if (item) {
        item.title = payload.title
        item.updatedTime = note.updatedTime
        syncNoteRow(note.id)
      }
      renderSaveState()
      renderNoteMeta()
    }
    return true
  } catch (error) {
    if (state.note?.id === note.id) {
      state.dirty = true
      state.saveStatus = 'error'
      renderSaveState()
      setStatus(messageFor(error, 'errors.save'), { tone: 'error', sticky: true })
    }
    return false
  }
}

async function toggleTodo() {
  const note = state.note
  if (!note || !isReady()) return
  const isTodo = !note.isTodo
  setBusy('todo', true)
  try {
    const payload = isTodo ? { isTodo } : { isTodo, todoCompleted: false }
    await api(`/api/notes/${encodeURIComponent(note.id)}`, jsonRequest('PATCH', payload), { timeout: 20000 })
    note.isTodo = isTodo
    if (!isTodo) note.todoCompleted = false
    const item = state.notes.find((entry) => entry.id === note.id)
    if (item) {
      item.isTodo = note.isTodo
      item.todoCompleted = note.todoCompleted
    }
    renderNote()
    renderNotes()
  } catch (error) {
    setStatus(messageFor(error, 'errors.save'), { tone: 'error' })
  } finally {
    setBusy('todo', false)
  }
}

async function toggleCompleted() {
  const note = state.note
  if (!note || !note.isTodo || !isReady()) return
  const todoCompleted = els.todoCompleted.checked
  setBusy('todo', true)
  try {
    await api(
      `/api/notes/${encodeURIComponent(note.id)}`,
      jsonRequest('PATCH', { todoCompleted }),
      { timeout: 20000 },
    )
    note.todoCompleted = todoCompleted
    const item = state.notes.find((entry) => entry.id === note.id)
    if (item) item.todoCompleted = todoCompleted
    renderNote()
    renderNotes()
  } catch (error) {
    els.todoCompleted.checked = !todoCompleted
    setStatus(messageFor(error, 'errors.save'), { tone: 'error' })
  } finally {
    setBusy('todo', false)
  }
}

// --- tags ---------------------------------------------------------------

async function addTag(event) {
  event.preventDefault()
  const note = state.note
  if (!note || !isReady()) return
  const title = els.tagInput.value.trim()
  if (!title) return
  if (note.tags.some((tag) => String(tag.title).toLowerCase() === title.toLowerCase())) {
    setStatus(t('errors.duplicateTag'), { tone: 'error' })
    return
  }
  const saved = await flushSave()
  if (!saved) return
  setBusy('tag', true)
  try {
    const tag = await api(
      `/api/notes/${encodeURIComponent(note.id)}/tags`,
      jsonRequest('POST', { title }),
      { timeout: 20000 },
    )
    note.tags.push({ id: tag.id, title: tag.title || title })
    els.tagInput.value = ''
    renderTags()
  } catch (error) {
    setStatus(messageFor(error, 'errors.addTag'), { tone: 'error' })
  } finally {
    setBusy('tag', false)
  }
}

async function removeTag(tagId) {
  const note = state.note
  if (!note || !isReady()) return
  const tag = note.tags.find((entry) => entry.id === tagId)
  if (!tag) return
  setBusy('tag', true)
  try {
    await api(
      `/api/notes/${encodeURIComponent(note.id)}/tags/${encodeURIComponent(tagId)}`,
      { method: 'DELETE' },
      { timeout: 20000 },
    )
    note.tags = note.tags.filter((entry) => entry.id !== tagId)
    renderTags()
  } catch (error) {
    setStatus(messageFor(error, 'errors.removeTag'), { tone: 'error' })
  } finally {
    setBusy('tag', false)
  }
}

// --- attachments --------------------------------------------------------

function guessMime(name) {
  const extension = String(name || '').split('.').pop().toLowerCase()
  const known = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    pdf: 'application/pdf',
    zip: 'application/zip',
    json: 'application/json',
    xml: 'application/xml',
    jex: 'application/x-joplin',
  }
  return known[extension] || ''
}

function resourceMarkup(resource) {
  const title = String(resource.title || '').replace(/[\[\]]/g, '')
  const target = `:/${resource.id}`
  return String(resource.mime || '').startsWith('image/') ? `![${title}](${target})` : `[${title}](${target})`
}

function appendResourceMarkup(resource) {
  const note = state.note
  if (!note) return
  const markup = resourceMarkup(resource)
  note.body = note.body ? `${note.body.replace(/\s+$/, '')}\n\n${markup}\n` : `${markup}\n`
  note.resources = Array.isArray(note.resources) ? note.resources : []
  note.resources.push({ id: resource.id, title: resource.title, mime: resource.mime, size: resource.size })
  els.body.value = note.body
  renderPreview()
  renderResources()
  markDirty()
}

async function attachFiles(fileList) {
  const note = state.note
  if (!note || !isReady()) return
  const files = Array.from(fileList || [])
  if (!files.length) return
  const accepted = []
  for (const file of files) {
    const mime = file.type || guessMime(file.name)
    if (!ALLOWED_MIME.test(mime)) {
      setStatus(t('errors.unsupportedFile'), { tone: 'error' })
      continue
    }
    if (file.size > MAX_UPLOAD) {
      setStatus(t('errors.fileTooLarge'), { tone: 'error' })
      continue
    }
    accepted.push(file)
  }
  if (!accepted.length) return
  const saved = await flushSave()
  if (!saved) return
  setBusy('attach', true)
  let attached = 0
  for (const file of accepted) {
    setStatus(t('attachments.uploading', { name: file.name }), { sticky: true })
    try {
      const resource = await uploadResource(note.id, file, { timeout: 30000 })
      appendResourceMarkup(resource)
      attached += 1
    } catch (error) {
      setStatus(messageFor(error, 'errors.addAttachment'), { tone: 'error', sticky: true })
    }
  }
  setBusy('attach', false)
  if (attached) {
    setStatus(
      attached === 1 ? t('attachments.addedOne') : t('attachments.added', { count: attached }),
      { tone: 'ok' },
    )
    void flushSave()
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function removeResource(resourceId) {
  const note = state.note
  if (!note || !isReady()) return
  const resource = note.resources.find((entry) => entry.id === resourceId)
  if (!resource) return
  const ok = await confirmAction({
    title: t('dialog.deleteAttachment.title'),
    body: t('dialog.deleteAttachment.body', {
      name: resource.title || resource.mime || resourceId,
    }),
    confirmText: t('dialog.deleteAttachment.confirm'),
  })
  if (!ok) return
  const saved = await flushSave()
  if (!saved) return
  setBusy('attach', true)
  try {
    await api(`/api/resources/${encodeURIComponent(resourceId)}`, { method: 'DELETE' }, { timeout: 20000 })
    note.resources = note.resources.filter((entry) => entry.id !== resourceId)
    const pattern = new RegExp(`!?\\[[^\\]]*\\]\\(:/${escapeRegExp(resourceId)}\\)\\n?`, 'g')
    note.body = note.body.replace(pattern, '').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '')
    els.body.value = note.body
    renderPreview()
    renderResources()
    markDirty()
  } catch (error) {
    setStatus(messageFor(error, 'errors.removeAttachment'), { tone: 'error' })
  } finally {
    setBusy('attach', false)
  }
}

// --- export -------------------------------------------------------------

async function tryDownload(file, name) {
  if (!file) return false
  try {
    // The export contract returns a bare file name, served by
    // /api/export/:file. Older builds returned an absolute path instead.
    const response = await fetch(`/api/export/${encodeURIComponent(name)}`)
    if (!response.ok) return false
    // Read by length: the runtime never ends a response body on its own, so
    // response.blob() can wait forever.
    const bytes = await readBytes(response)
    if (!bytes.length) return false
    const blob = new Blob([bytes])
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = name
    anchor.rel = 'noopener'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 15000)
    return true
  } catch {
    return false
  }
}

async function exportNotebook() {
  if (!isReady()) {
    setStatus(t('errors.engine'), { tone: 'error' })
    return
  }
  if (!state.notebooks.length) {
    setStatus(t('export.none'), { tone: 'error' })
    return
  }
  if (state.exporting) return
  const saved = await flushSave()
  if (!saved) return
  state.exporting = true
  updateControls()
  setStatus(t('export.running'), { sticky: true })
  try {
    const payload = { format: 'jex' }
    if (state.selectedNotebookId) payload.notebookId = state.selectedNotebookId
    const result = await api('/api/export', jsonRequest('POST', payload), { timeout: 120000 })
    const name = String(result.file || '').split(/[\\/]/).pop() || 'export.jex'
    const size = formatBytes(result.size)
    const downloaded = await tryDownload(result.file, name)
    setStatus(
      t(downloaded ? 'export.downloaded' : 'export.noDownload', { name, size }),
      { tone: downloaded ? 'ok' : 'info', sticky: true },
    )
  } catch (error) {
    setStatus(messageFor(error, 'errors.export'), { tone: 'error', sticky: true })
  } finally {
    state.exporting = false
    updateControls()
  }
}

// --- search -------------------------------------------------------------

async function runSearch(value) {
  const query = String(value || '').trim()
  els.searchClear.hidden = !value
  if (query === state.query) return
  const saved = await flushSave()
  if (!saved) return
  state.query = query
  if (!query) {
    if (state.selectedNotebookId) {
      await loadNotes({ preferredId: state.selectedNoteId, keepMissing: false })
    } else {
      state.notes = []
      state.notesTotal = 0
      state.notesStatus = 'idle'
      renderNotes()
    }
    return
  }
  await searchNotes(query)
}

async function searchNotes(query) {
  const token = ++state.searchToken
  state.notesStatus = 'loading'
  renderNotes()
  try {
    const result = await api(
      `/api/notes?query=${encodeURIComponent(query)}&limit=100`,
      {},
      { timeout: 20000 },
    )
    if (token !== state.searchToken || state.query !== query) return
    state.notes = Array.isArray(result.items) ? result.items : []
    state.notesTotal = Number.isFinite(result.total) ? result.total : state.notes.length
    state.notesStatus = state.notes.length ? 'ready' : 'filtered-empty'
    renderNotes()
  } catch (error) {
    if (token !== state.searchToken) return
    state.notesStatus = 'error'
    state.notesError = messageFor(error, 'errors.loadNotes')
    renderNotes()
    setStatus(state.notesError, { tone: 'error' })
  }
}

async function clearSearch() {
  clearTimeout(state.searchTimer)
  els.search.value = ''
  els.searchClear.hidden = true
  if (!state.query) return
  state.query = ''
  state.searchToken += 1
  const saved = await flushSave()
  if (!saved) return
  if (state.selectedNotebookId) {
    await loadNotes({ preferredId: state.selectedNoteId, keepMissing: false })
  } else {
    state.notes = []
    state.notesTotal = 0
    state.notesStatus = 'idle'
    renderNotes()
  }
}

// --- live refresh -------------------------------------------------------

// An action may have changed data the window is showing. Refreshes are
// serialized so two quick actions cannot interleave their list updates.
function requestDataRefresh() {
  refreshChain = refreshChain.then(refreshAfterDataChange, refreshAfterDataChange)
}

async function refreshAfterDataChange() {
  if (!state.loaded || !isReady()) return
  await refreshNotebooks()
  if (state.dirty) {
    // The editor owns the unsaved title and body. Only the lists may move.
    if (state.query) await searchNotes(state.query)
    else await refreshNoteList()
    return
  }
  if (state.query) {
    await searchNotes(state.query)
    return
  }
  const selected = state.selectedNoteId
  await loadNotes({ preferredId: selected, keepMissing: true })
  // A keystroke may have landed while the list was loading.
  if (selected && state.selectedNoteId === selected && !state.dirty) {
    await openNote(selected, { skipFlush: true, force: true })
  }
}

// Like loadNotes, but it never selects or opens a note, so a dirty editor
// keeps its text.
async function refreshNoteList() {
  const notebookId = state.selectedNotebookId
  if (!notebookId) {
    state.notes = []
    state.notesTotal = 0
    state.notesStatus = 'idle'
    renderNotes()
    return
  }
  try {
    const result = await api(
      `/api/notes?notebookId=${encodeURIComponent(notebookId)}&limit=200`,
      {},
      { timeout: 20000 },
    )
    const items = Array.isArray(result.items) ? result.items : []
    state.notes = items
    state.notesTotal = Number.isFinite(result.total) ? result.total : items.length
    state.notesStatus = items.length ? 'ready' : 'empty'
  } catch {
    // The visible list stays; the next explicit load reports errors.
  }
  renderNotes()
}

// --- health view --------------------------------------------------------

function openHealth() {
  if (state.audit.open) return
  state.audit.open = true
  els.healthPanel.hidden = false
  els.health.setAttribute('aria-expanded', 'true')
  els.healthHeading.focus({ preventScroll: true })
  for (const key of AUDIT_KEYS) void loadAuditReport(key)
}

function closeHealth({ restoreFocus = true } = {}) {
  if (!state.audit.open) return
  state.audit.open = false
  els.healthPanel.hidden = true
  els.health.setAttribute('aria-expanded', 'false')
  if (restoreFocus) els.health.focus({ preventScroll: true })
}

function toggleHealth() {
  if (state.audit.open) closeHealth()
  else openHealth()
}

async function loadAuditReport(key) {
  const report = state.audit.reports[key]
  const token = ++report.token
  report.status = 'loading'
  report.error = ''
  renderAuditSection(key)
  try {
    const data = await api(AUDIT_PATHS[key], { cache: 'no-store' }, { timeout: AUDIT_TIMEOUT })
    if (token !== report.token) return
    report.data = data
    report.status = 'ready'
  } catch (error) {
    if (token !== report.token) return
    report.status = 'error'
    report.error = messageFor(error, `health.errors.${key}`)
  }
  renderAuditSection(key)
}

async function openHealthNote(noteId) {
  if (!noteId) return
  // A failed flush keeps the panel open, so the editor and its unsaved text
  // stay where the user left them.
  const opened = await openNote(noteId, { force: true })
  if (!opened) return
  closeHealth({ restoreFocus: false })
  els.title.focus()
}

function auditNoteRow({ noteId, title, detail }) {
  const item = document.createElement('li')
  item.className = 'health-entry'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'link-button health-note'
  if (noteId) button.dataset.noteId = noteId
  button.textContent = title
  item.append(button)
  if (detail) {
    const text = document.createElement('span')
    text.className = 'health-detail'
    text.textContent = detail
    item.append(text)
  }
  return item
}

function renderAudit() {
  for (const key of AUDIT_KEYS) renderAuditSection(key)
}

function renderAuditSection(key) {
  const nodes = auditSections[key]
  const report = state.audit.reports[key]
  const status = report.status
  nodes.loading.hidden = status !== 'loading'
  nodes.error.hidden = status !== 'error'
  nodes.retry.hidden = status !== 'error'
  nodes.summary.hidden = status !== 'ready'
  if (status !== 'ready') {
    nodes.empty.hidden = true
    nodes.list.hidden = true
    nodes.list.replaceChildren()
    if (status === 'error') nodes.error.textContent = report.error || t(`health.errors.${key}`)
    return
  }
  const data = report.data || {}
  if (key === 'links') renderHealthLinks(nodes, data)
  else if (key === 'attachments') renderHealthAttachments(nodes, data)
  else if (key === 'tags') renderHealthTags(nodes, data)
  else renderHealthDuplicates(nodes, data)
}

function renderHealthLinks(nodes, data) {
  const broken = Array.isArray(data.broken) ? data.broken : []
  const checked = Number(data.checkedNotes) || 0
  nodes.summary.textContent = `${t('health.links.brokenCount', {
    count: broken.length,
  })} · ${plural('health.links.checkedOne', 'health.links.checked', checked)}`
  const clean = broken.length === 0
  nodes.empty.hidden = !clean
  nodes.empty.textContent = t('health.links.clean')
  nodes.list.hidden = clean
  const fragment = document.createDocumentFragment()
  for (const item of broken) {
    const id = String(item.targetId || '')
    let detail
    if (item.reason === 'missing') {
      detail = t(
        item.targetType === 'resource' ? 'health.links.missingResource' : 'health.links.missingNote',
        { id },
      )
    } else {
      detail = t('health.links.reason', { reason: item.reason || '', id })
    }
    fragment.append(
      auditNoteRow({
        noteId: item.noteId,
        title: item.title || t('common.untitled'),
        detail,
      }),
    )
  }
  nodes.list.replaceChildren(fragment)
}

function renderHealthAttachments(nodes, data) {
  const items = Array.isArray(data.items) ? data.items : []
  const resources = Number(data.resources) || 0
  nodes.summary.textContent = `${plural(
    'health.attachments.resourcesOne',
    'health.attachments.resources',
    resources,
  )} · ${t('health.attachments.issues', {
    missing: Number(data.missing) || 0,
    mismatched: Number(data.mismatched) || 0,
    orphaned: Number(data.orphaned) || 0,
  })}`
  const clean = items.length === 0
  nodes.empty.hidden = !clean
  nodes.empty.textContent = t('health.attachments.clean')
  nodes.list.hidden = clean
  const fragment = document.createDocumentFragment()
  for (const item of items) {
    const row = document.createElement('li')
    row.className = 'health-entry'
    const title = document.createElement('span')
    title.className = 'health-entry-title'
    title.textContent = item.title || t('health.attachments.untitled')
    const problem = document.createElement('span')
    problem.className = 'health-detail'
    const known = `health.problem.${item.problem}`
    const label = t(known)
    problem.textContent = label === known ? String(item.problem || '') : label
    row.append(title, problem)
    fragment.append(row)
  }
  nodes.list.replaceChildren(fragment)
}

function renderHealthTags(nodes, data) {
  const tags = Array.isArray(data.tags) ? data.tags : []
  const unused = Number(data.unused) || 0
  const untagged = Number(data.untagged) || 0
  nodes.summary.textContent = `${plural(
    'health.tags.countOne',
    'health.tags.count',
    tags.length,
  )} · ${plural('health.tags.unusedCountOne', 'health.tags.unusedCount', unused)} · ${plural(
    'health.tags.untaggedOne',
    'health.tags.untagged',
    untagged,
  )}`
  const clean = unused === 0 && untagged === 0
  nodes.empty.hidden = tags.length > 0
  nodes.empty.textContent = clean ? t('health.tags.clean') : t('health.tags.none')
  nodes.list.hidden = tags.length === 0
  const fragment = document.createDocumentFragment()
  for (const tag of tags) {
    const count = Number(tag.noteCount) || 0
    const row = document.createElement('li')
    row.className = 'health-entry health-tag'
    const title = document.createElement('span')
    title.className = 'health-tag-name'
    title.textContent = `#${tag.title}`
    const notes = document.createElement('span')
    notes.className = 'health-detail'
    notes.textContent = plural('health.tags.noteCountOne', 'health.tags.noteCount', count)
    row.append(title, notes)
    if (count === 0) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = t('health.tags.unused')
      row.append(badge)
    }
    fragment.append(row)
  }
  nodes.list.replaceChildren(fragment)
}

function renderHealthDuplicates(nodes, data) {
  const groups = Array.isArray(data.groups) ? data.groups : []
  nodes.summary.textContent = `${plural(
    'health.duplicates.countOne',
    'health.duplicates.count',
    groups.length,
  )} · ${plural(
    'health.duplicates.notesOne',
    'health.duplicates.notes',
    Number(data.duplicateNotes) || 0,
  )}`
  const clean = groups.length === 0
  nodes.empty.hidden = !clean
  nodes.empty.textContent = t('health.duplicates.clean')
  nodes.list.hidden = clean
  const fragment = document.createDocumentFragment()
  for (const group of groups) {
    const noteIds = Array.isArray(group.noteIds) ? group.noteIds : []
    const titles = Array.isArray(group.titles) ? group.titles : []
    const row = document.createElement('li')
    row.className = 'health-group'
    const size = document.createElement('p')
    size.className = 'health-group-size'
    size.textContent = plural(
      'health.duplicates.groupSizeOne',
      'health.duplicates.groupSize',
      noteIds.length,
    )
    const notes = document.createElement('ul')
    notes.className = 'health-list'
    noteIds.forEach((id, index) => {
      notes.append(
        auditNoteRow({ noteId: id, title: titles[index] || t('common.untitled') }),
      )
    })
    row.append(size, notes)
    fragment.append(row)
  }
  nodes.list.replaceChildren(fragment)
}

// --- rendering ----------------------------------------------------------

function renderAll() {
  els.language.value = getLocale()
  renderNotebooks()
  renderNotes()
  renderNote()
  renderEngine()
  renderAudit()
  updateSearchUI()
  updateControls()
}

function renderAppState() {
  if (state.engine.phase !== 'ready' && !state.notebooks.length) {
    els.app.dataset.state = state.engine.phase === 'starting' ? 'loading' : 'offline'
  } else if (state.notebooksStatus === 'loading') {
    els.app.dataset.state = 'loading'
  } else if (state.notebooksStatus === 'error') {
    els.app.dataset.state = 'error'
  } else if (state.notebooksStatus === 'empty') {
    els.app.dataset.state = 'empty'
  } else {
    els.app.dataset.state = 'ready'
  }
}

function renderEngine() {
  const phase = state.engine.phase
  els.app.dataset.engine = phase
  let text = ''
  let tone = 'info'
  if (phase === 'ready') {
    text = state.engine.version ? t('engine.readyVersion', { version: state.engine.version }) : t('engine.ready')
    tone = 'ok'
  } else if (phase === 'starting') {
    text = t('engine.starting')
  } else if (phase === 'backend-offline') {
    text = t('engine.backendOffline')
    tone = 'error'
  } else {
    text = t('engine.error')
    tone = 'error'
  }
  els.engineStatus.textContent = text
  els.engineStatus.dataset.tone = tone
  const showBanner = phase !== 'ready'
  els.engineBanner.hidden = !showBanner
  els.engineBanner.dataset.tone = tone
  els.engineBannerText.textContent =
    showBanner && phase === 'error' && state.engine.message
      ? t('engine.errorDetail', { message: state.engine.message })
      : showBanner
        ? text
        : ''
  els.engineRetry.hidden = phase === 'starting' || phase === 'ready'
  renderAppState()
  updateControls()
}

function renderNotebooks() {
  const status = state.notebooksStatus
  els.notebooksLoading.hidden = status !== 'loading'
  els.notebooksError.hidden = status !== 'error'
  els.notebooksEmpty.hidden = status !== 'empty'
  els.notebookList.hidden = status !== 'ready'
  els.notebooksErrorText.textContent = state.notebooksError || t('notebooks.error')
  els.notebooksCount.textContent =
    status === 'ready' || status === 'empty'
      ? plural('notebooks.countOne', 'notebooks.count', state.notebooks.length)
      : ''
  if (status === 'ready') {
    const fragment = document.createDocumentFragment()
    for (const notebook of state.notebooks) fragment.append(notebookRow(notebook))
    els.notebookList.replaceChildren(fragment)
    updateListTabindex(els.notebookList, state.selectedNotebookId)
  } else {
    els.notebookList.replaceChildren()
  }
  renderAppState()
  updateControls()
  restoreFocus('notebooks')
}

function notebookRow(notebook) {
  const item = document.createElement('li')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'row notebook-row'
  button.dataset.id = notebook.id
  button.dataset.testid = 'notebook-row'
  if (notebook.id === state.selectedNotebookId) button.setAttribute('aria-current', 'true')
  const title = document.createElement('span')
  title.className = 'row-title'
  title.textContent = notebook.title || t('common.untitled')
  const meta = document.createElement('span')
  meta.className = 'row-meta'
  meta.textContent = plural('notebooks.noteCountOne', 'notebooks.noteCount', Number(notebook.noteCount) || 0)
  button.append(title, meta)
  item.append(button)
  return item
}

function renderNotes() {
  const status = state.notesStatus
  els.notesLoading.hidden = status !== 'loading'
  els.notesError.hidden = status !== 'error'
  els.notesEmpty.hidden = !(status === 'idle' || status === 'empty' || status === 'filtered-empty')
  els.noteList.hidden = status !== 'ready'
  els.notesErrorText.textContent = state.notesError || t('notes.error')
  els.notesCount.textContent =
    status === 'ready' || status === 'empty' || status === 'filtered-empty'
      ? plural('notes.countOne', 'notes.count', state.notesTotal)
      : ''

  if (status === 'idle') {
    els.notesEmptyTitle.textContent = t('notes.selectNotebookTitle')
    els.notesEmptyBody.textContent = t('notes.selectNotebookBody')
    els.notesEmptyAction.hidden = true
  } else if (status === 'empty') {
    els.notesEmptyTitle.textContent = t('notes.emptyTitle')
    els.notesEmptyBody.textContent = t('notes.emptyBody')
    els.notesEmptyAction.hidden = false
    els.notesEmptyAction.dataset.action = 'create'
    els.notesEmptyAction.textContent = t('notes.emptyAction')
  } else if (status === 'filtered-empty') {
    els.notesEmptyTitle.textContent = t('search.emptyTitle', { query: state.query })
    els.notesEmptyBody.textContent = t('search.emptyBody')
    els.notesEmptyAction.hidden = false
    els.notesEmptyAction.dataset.action = 'clear'
    els.notesEmptyAction.textContent = t('search.clearAction')
  }

  if (status === 'ready') {
    const fragment = document.createDocumentFragment()
    for (const note of state.notes) fragment.append(noteRow(note))
    els.noteList.replaceChildren(fragment)
    updateListTabindex(els.noteList, state.selectedNoteId)
  } else {
    els.noteList.replaceChildren()
  }
  updateSearchUI()
  updateControls()
  restoreFocus('notes')
}

function noteRow(note) {
  const item = document.createElement('li')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'row note-row'
  button.dataset.id = note.id
  button.dataset.testid = 'note-row'
  if (note.id === state.selectedNoteId) button.setAttribute('aria-current', 'true')

  const line = document.createElement('span')
  line.className = 'row-line'
  const title = document.createElement('span')
  title.className = 'row-title'
  title.textContent = note.title || t('common.untitled')
  const time = document.createElement('span')
  time.className = 'row-time'
  time.textContent = formatListTime(note.updatedTime)
  line.append(title, time)
  button.append(line)

  if (note.excerpt) {
    const excerpt = document.createElement('span')
    excerpt.className = 'row-excerpt'
    excerpt.textContent = String(note.excerpt).replace(/\s+/g, ' ').trim().slice(0, 160)
    button.append(excerpt)
  }

  const meta = document.createElement('span')
  meta.className = 'row-meta'
  if (state.query) {
    const notebook = notebookName(note.notebookId)
    if (notebook) {
      const source = document.createElement('span')
      source.className = 'row-source'
      source.textContent = notebook
      meta.append(source)
    }
  }
  if (note.isTodo) {
    const badge = document.createElement('span')
    badge.className = `badge${note.todoCompleted ? ' done' : ''}`
    badge.textContent = note.todoCompleted ? t('notes.completed') : t('notes.todo')
    meta.append(badge)
  }
  if (meta.childNodes.length) button.append(meta)

  item.append(button)
  return item
}

function renderNote({ sync = false } = {}) {
  const status = state.noteStatus
  els.editorEmpty.hidden = !(status === 'idle' || (status === 'ready' && !state.note))
  els.editorLoading.hidden = status !== 'loading'
  els.editorError.hidden = status !== 'error'
  els.editorShell.hidden = !(status === 'ready' && state.note)
  if (status === 'error') {
    els.editorErrorText.textContent = state.noteError || t('editor.error')
  }

  const note = state.note
  if (!note) {
    state.renderedNoteId = null
    renderNoteMeta()
    renderSaveState()
    renderTodo()
    renderTags()
    renderResources()
    return
  }
  if (sync || state.renderedNoteId !== note.id) {
    els.title.value = note.title
    els.body.value = note.body
    state.renderedNoteId = note.id
    renderPreview()
  }
  renderNoteMeta()
  renderSaveState()
  renderTodo()
  renderTags()
  renderResources()
}

function renderNoteMeta() {
  const note = state.note
  els.noteTime.textContent = note ? t('note.updated', { time: formatDateTime(note.updatedTime) }) : ''
}

function renderSaveState() {
  if (!state.note) {
    els.saveState.textContent = ''
    els.saveState.dataset.tone = ''
    els.saveRetry.hidden = true
    return
  }
  let text = t('note.saveSaved')
  let tone = 'ok'
  if (state.saveStatus === 'saving') {
    text = t('note.saveSaving')
    tone = 'pending'
  } else if (state.saveStatus === 'error') {
    text = t('note.saveFailed')
    tone = 'error'
  } else if (state.dirty) {
    text = t('editor.unsaved')
    tone = 'pending'
  }
  els.saveState.textContent = text
  els.saveState.dataset.tone = tone
  els.saveRetry.hidden = state.saveStatus !== 'error'
}

function renderTodo() {
  const note = state.note
  const isTodo = Boolean(note?.isTodo)
  els.todoToggle.setAttribute('aria-pressed', String(isTodo))
  els.todoToggle.classList.toggle('active', isTodo)
  els.todoCompletedWrap.hidden = !isTodo
  els.todoCompleted.checked = Boolean(note?.todoCompleted)
}

function renderTags() {
  const tags = state.note?.tags || []
  const fragment = document.createDocumentFragment()
  for (const tag of tags) {
    const item = document.createElement('li')
    item.className = 'chip'
    const label = document.createElement('span')
    label.textContent = `#${tag.title}`
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'chip-remove'
    remove.dataset.tagId = tag.id
    remove.setAttribute('aria-label', t('tags.remove', { name: tag.title }))
    remove.title = t('tags.remove', { name: tag.title })
    remove.textContent = '×'
    item.append(label, remove)
    fragment.append(item)
  }
  els.tagList.replaceChildren(fragment)
  els.tagsEmpty.hidden = tags.length > 0
}

function renderResources() {
  const resources = state.note?.resources || []
  const fragment = document.createDocumentFragment()
  for (const resource of resources) {
    const item = document.createElement('li')
    item.className = 'resource'
    const link = document.createElement('a')
    link.className = 'resource-link'
    link.href = `/api/resources/${encodeURIComponent(resource.id)}`
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = resource.title || resource.mime || resource.id
    link.setAttribute('aria-label', t('attachments.open', { name: link.textContent }))
    const size = document.createElement('span')
    size.className = 'resource-size'
    size.textContent = formatBytes(resource.size)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'chip-remove'
    remove.dataset.resourceId = resource.id
    remove.setAttribute('aria-label', t('attachments.remove', { name: link.textContent }))
    remove.title = t('attachments.remove', { name: link.textContent })
    remove.textContent = '×'
    item.append(link, size, remove)
    fragment.append(item)
  }
  els.resourceList.replaceChildren(fragment)
  els.resourcesEmpty.hidden = resources.length > 0
}

function renderPreview() {
  const body = state.note?.body ?? ''
  if (!body.trim()) {
    const empty = document.createElement('p')
    empty.className = 'preview-empty'
    empty.textContent = t('editor.previewEmpty')
    els.preview.replaceChildren(empty)
    return
  }
  els.preview.innerHTML = renderMarkdown(body)
}

function updateSearchUI() {
  els.searchClear.hidden = !els.search.value
  els.searchSummary.hidden = !state.query
  if (state.query) {
    const count = plural('search.countOne', 'search.count', state.notesTotal)
    els.searchSummaryText.textContent = `${t('search.results', { query: state.query })} · ${count}`
  }
}

function updateControls() {
  const ready = isReady()
  const hasNotebooks = state.notebooks.length > 0
  const hasNotebook = Boolean(state.selectedNotebookId)
  const hasNote = Boolean(state.note)
  els.newNotebook.disabled = !ready || state.busy.has('create-notebook')
  els.renameNotebook.disabled = !ready || !hasNotebook
  els.deleteNotebook.disabled = !ready || !hasNotebook || state.busy.has('delete-notebook')
  els.newNote.disabled = !ready || !hasNotebooks || state.busy.has('create-note')
  els.newNoteList.disabled = !ready || !hasNotebooks || state.busy.has('create-note')
  els.emptyNewNote.disabled = !ready || !hasNotebooks || state.busy.has('create-note')
  els.export.disabled = !ready || !hasNotebooks || state.exporting
  els.deleteNote.disabled = !ready || !hasNote || state.busy.has('delete-note')
  els.attach.disabled = !ready || !hasNote || state.busy.has('attach')
  els.todoToggle.disabled = !ready || !hasNote || state.busy.has('todo')
  els.todoCompleted.disabled = !ready || !hasNote || state.busy.has('todo')
  els.tagInput.disabled = !ready || !hasNote || state.busy.has('tag')
  els.tagSubmit.disabled = !ready || !hasNote || state.busy.has('tag')
  els.engineRetry.disabled = state.busy.has('engine') || state.engine.phase === 'starting'
  els.export.setAttribute('aria-busy', String(state.exporting))
  els.newNote.setAttribute('aria-busy', String(state.busy.has('create-note')))
}

function updateListTabindex(container, selectedId) {
  const rows = [...container.querySelectorAll('.row')]
  let active = rows.findIndex((row) => row.dataset.id === selectedId)
  if (active < 0) active = 0
  rows.forEach((row, index) => {
    row.tabIndex = index === active ? 0 : -1
  })
}

function restoreFocus(kind) {
  if (state.focusTarget !== kind) return
  state.focusTarget = null
  const container = kind === 'notebooks' ? els.notebookList : els.noteList
  const id = kind === 'notebooks' ? state.selectedNotebookId : state.selectedNoteId
  const row = [...container.querySelectorAll('.row')].find((entry) => entry.dataset.id === id)
  if (row) row.focus({ preventScroll: true })
}

function syncNoteRow(id) {
  const row = [...els.noteList.querySelectorAll('.row')].find((entry) => entry.dataset.id === id)
  if (!row) return
  const note = state.notes.find((entry) => entry.id === id)
  if (!note) return
  const title = row.querySelector('.row-title')
  if (title) title.textContent = note.title || t('common.untitled')
  const time = row.querySelector('.row-time')
  if (time) time.textContent = formatListTime(note.updatedTime)
}

// --- events -------------------------------------------------------------

function onListKeydown(event, kind) {
  const container = kind === 'notebooks' ? els.notebookList : els.noteList
  const rows = [...container.querySelectorAll('.row')]
  const index = rows.indexOf(document.activeElement)
  if (index < 0) return
  let next = -1
  if (event.key === 'ArrowDown') next = Math.min(rows.length - 1, index + 1)
  else if (event.key === 'ArrowUp') next = Math.max(0, index - 1)
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = rows.length - 1
  else if (event.key === 'ArrowRight' && kind === 'notebooks') {
    const target = [...els.noteList.querySelectorAll('.row')].find(
      (row) => row.dataset.id === state.selectedNoteId,
    )
    if (target) {
      event.preventDefault()
      updateListTabindex(els.noteList, state.selectedNoteId)
      target.focus()
    }
    return
  } else if (event.key === 'ArrowLeft' && kind === 'notes') {
    const target = [...els.notebookList.querySelectorAll('.row')].find(
      (row) => row.dataset.id === state.selectedNotebookId,
    )
    if (target) {
      event.preventDefault()
      updateListTabindex(els.notebookList, state.selectedNotebookId)
      target.focus()
    }
    return
  }
  if (next < 0) return
  event.preventDefault()
  rows.forEach((row, position) => {
    row.tabIndex = position === next ? 0 : -1
  })
  rows[next].focus()
}

function hasFiles(event) {
  return Boolean(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'))
}

function bind() {
  els.newNotebook.addEventListener('click', guard(createNotebook))
  els.notebooksEmptyAction.addEventListener('click', guard(createNotebook))
  els.renameNotebook.addEventListener('click', guard(renameNotebook))
  els.deleteNotebook.addEventListener('click', guard(deleteNotebook))
  els.notebooksRetry.addEventListener('click', guard(() => loadNotebooks({ selectId: state.selectedNotebookId })))

  els.newNote.addEventListener('click', guard(createNote))
  els.newNoteList.addEventListener('click', guard(createNote))
  els.emptyNewNote.addEventListener('click', guard(createNote))
  els.notesEmptyAction.addEventListener('click', guard(async () => {
    if (els.notesEmptyAction.dataset.action === 'clear') await clearSearch()
    else await createNote()
  }))
  els.notesRetry.addEventListener('click', guard(() => loadNotes({ preferredId: state.selectedNoteId })))

  els.notebookList.addEventListener('click', guard((event) => {
    const row = event.target.closest?.('.row')
    if (!row) return
    state.focusTarget = 'notebooks'
    return selectNotebook(row.dataset.id)
  }))
  els.notebookList.addEventListener('keydown', (event) => onListKeydown(event, 'notebooks'))

  els.noteList.addEventListener('click', guard((event) => {
    const row = event.target.closest?.('.row')
    if (!row) return
    state.focusTarget = 'notes'
    return openNote(row.dataset.id)
  }))
  els.noteList.addEventListener('keydown', (event) => onListKeydown(event, 'notes'))

  els.title.addEventListener('input', () => {
    if (!state.note) return
    state.note.title = els.title.value
    markDirty()
    syncNoteRow(state.note.id)
  })
  els.title.addEventListener('blur', () => {
    void flushSave()
  })
  els.body.addEventListener('input', () => {
    if (!state.note) return
    state.note.body = els.body.value
    renderPreview()
    markDirty()
  })
  els.body.addEventListener('blur', () => {
    void flushSave()
  })
  els.body.addEventListener('paste', guard(async (event) => {
    const files = event.clipboardData?.files
    if (files && files.length) {
      event.preventDefault()
      await attachFiles(files)
    }
  }))

  els.saveRetry.addEventListener('click', guard(() => flushSave()))
  els.deleteNote.addEventListener('click', guard(deleteNote))
  els.todoToggle.addEventListener('click', guard(toggleTodo))
  els.todoCompleted.addEventListener('change', guard(toggleCompleted))
  els.attach.addEventListener('click', () => els.fileInput.click())
  els.fileInput.addEventListener('change', guard(async () => {
    const files = Array.from(els.fileInput.files || [])
    els.fileInput.value = ''
    await attachFiles(files)
  }))
  els.editorRetry.addEventListener('click', guard(() => openNote(state.selectedNoteId, { skipFlush: true, force: true })))
  els.tagForm.addEventListener('submit', guard(addTag))
  els.tagList.addEventListener('click', guard(async (event) => {
    const button = event.target.closest?.('[data-tag-id]')
    if (button) await removeTag(button.dataset.tagId)
  }))
  els.resourceList.addEventListener('click', guard(async (event) => {
    const button = event.target.closest?.('[data-resource-id]')
    if (button) await removeResource(button.dataset.resourceId)
  }))

  els.editorBody.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth += 1
    els.dropOverlay.hidden = false
  })
  els.editorBody.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    els.dropOverlay.hidden = false
  })
  els.editorBody.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1)
    if (!dragDepth) els.dropOverlay.hidden = true
  })
  els.editorBody.addEventListener('drop', guard(async (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth = 0
    els.dropOverlay.hidden = true
    await attachFiles(event.dataTransfer.files)
  }))

  els.searchForm.addEventListener('submit', guard((event) => {
    event.preventDefault()
    clearTimeout(state.searchTimer)
    return runSearch(els.search.value)
  }))
  els.search.addEventListener('input', () => {
    els.searchClear.hidden = !els.search.value
    clearTimeout(state.searchTimer)
    state.searchTimer = setTimeout(() => {
      void runSearch(els.search.value)
    }, 400)
  })
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.search.value) {
      event.preventDefault()
      void clearSearch()
    }
  })
  els.searchClear.addEventListener('click', guard(clearSearch))
  els.searchSummaryClear.addEventListener('click', guard(clearSearch))

  els.health.addEventListener('click', toggleHealth)
  els.healthClose.addEventListener('click', () => closeHealth())
  els.healthPanel.addEventListener('click', guard((event) => {
    const retry = event.target.closest?.('[data-audit-retry]')
    if (retry) return loadAuditReport(retry.dataset.auditRetry)
    const note = event.target.closest?.('[data-note-id]')
    if (note) return openHealthNote(note.dataset.noteId)
  }))
  document.addEventListener('joplin:data-changed', guard(requestDataRefresh))

  els.export.addEventListener('click', guard(exportNotebook))
  els.engineRetry.addEventListener('click', guard(retryEngine))
  els.messageDismiss.addEventListener('click', clearStatus)
  els.language.addEventListener('change', () => {
    if (!setLocale(els.language.value)) {
      els.language.value = getLocale()
      return
    }
    translate()
    renderAll()
  })

  document.addEventListener('keydown', (event) => {
    if (document.querySelector('.dialog')) return
    if (event.key === 'Escape' && state.audit.open) {
      event.preventDefault()
      closeHealth()
      return
    }
    if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'f') {
      event.preventDefault()
      els.search.focus()
      els.search.select()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.engine.phase !== 'ready') void checkHealth()
  })
}

async function start() {
  translate()
  els.language.value = getLocale()
  bind()
  renderAll()
  try {
    await registerActions()
  } catch (error) {
    console.error(error)
  }
  void checkHealth()
}

void start().catch((error) => {
  console.error(error)
  setStatus(t('errors.generic'), { tone: 'error' })
})

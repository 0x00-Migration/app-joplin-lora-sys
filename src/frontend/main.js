import { api, jsonRequest, uploadResource } from './api.js'
import { registerActions } from './actions.js'

const app = document.querySelector('#app')
const notebookList = document.querySelector('#notebook-list')
const noteList = document.querySelector('#note-list')
const noteTitle = document.querySelector('#note-title')
const noteBody = document.querySelector('#note-body')
const preview = document.querySelector('#preview')
const tagsBox = document.querySelector('#tags')
const tagInput = document.querySelector('#tag-input')
const saveState = document.querySelector('#save-state')
const engineStatus = document.querySelector('#engine-status')
const message = document.querySelector('#message')
const noteCount = document.querySelector('#note-count')

const state = {
  notebooks: [],
  notebookId: null,
  notes: [],
  note: null,
  query: '',
  dirty: false,
  saving: false,
  saveTimer: null,
}

function setMessage(text, isError = false) {
  message.textContent = text
  message.dataset.error = String(isError)
}

function setSaveState(text, kind = '') {
  saveState.textContent = text
  saveState.dataset.state = kind
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag)
  Object.assign(node, props)
  for (const child of children) node.append(child)
  return node
}

async function loadHealth() {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const health = await api('/api/health')
      if (health.engine.state === 'ready') {
        engineStatus.textContent = `Engine ${health.engine.version}`
        return true
      }
      if (health.engine.state === 'error') {
        engineStatus.textContent = health.engine.error || 'Engine failed'
        setMessage(health.engine.error || 'Engine failed', true)
        return false
      }
    } catch {
      // The backend may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  engineStatus.textContent = 'Engine did not start'
  setMessage('Engine did not start', true)
  return false
}

async function loadNotebooks() {
  state.notebooks = await api('/api/notebooks')
  renderNotebooks()
  if (!state.notebookId && state.notebooks.length) {
    await selectNotebook(state.notebooks[0].id)
  } else if (!state.notebooks.length) {
    app.dataset.state = 'empty'
    document.querySelector('#editor-empty').hidden = false
  }
}

function renderNotebooks() {
  notebookList.replaceChildren()
  for (const notebook of state.notebooks) {
    const item = el('li', {
      role: 'option',
      tabIndex: 0,
      ariaSelected: String(notebook.id === state.notebookId),
      textContent: notebook.title,
    })
    item.dataset.id = notebook.id
    item.append(el('span', { className: 'meta', textContent: `${notebook.noteCount} notes` }))
    item.addEventListener('click', () => selectNotebook(notebook.id))
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        selectNotebook(notebook.id)
      }
    })
    notebookList.append(item)
  }
  document.querySelector('#notebook-empty').hidden = state.notebooks.length > 0
}

async function selectNotebook(id) {
  if (state.dirty) await saveNow()
  state.notebookId = id
  state.note = null
  state.query = ''
  document.querySelector('#search').value = ''
  renderNotebooks()
  await loadNotes()
  app.dataset.state = 'ready'
}

async function loadNotes() {
  const params = new URLSearchParams()
  if (state.notebookId && !state.query) params.set('notebookId', state.notebookId)
  if (state.query) params.set('query', state.query)
  params.set('limit', '100')
  const result = await api(`/api/notes?${params}`)
  state.notes = result.items
  renderNotes(result.total)
  if (state.note && !state.notes.some((note) => note.id === state.note.id)) {
    // Keep the open note visible after a refresh.
    if (state.note.notebookId === state.notebookId) state.notes.unshift(state.note)
  }
}

function renderNotes(total) {
  noteList.replaceChildren()
  noteCount.textContent = String(total ?? state.notes.length)
  for (const note of state.notes) {
    const item = el('li', {
      role: 'option',
      tabIndex: 0,
      ariaSelected: String(note.id === state.note?.id),
    })
    item.dataset.id = note.id
    item.append(el('span', { className: 'title', textContent: note.title || 'Untitled' }))
    const date = note.updatedTime ? new Date(note.updatedTime).toLocaleDateString() : ''
    item.append(el('span', { className: 'meta', textContent: note.isTodo ? `To-do · ${date}` : date }))
    item.addEventListener('click', () => openNote(note.id))
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openNote(note.id)
      }
    })
    noteList.append(item)
  }
  document.querySelector('#note-empty').hidden = state.notes.length > 0
}

function renderEditor() {
  const note = state.note
  document.querySelector('#editor-empty').hidden = Boolean(note)
  for (const selector of ['#note-title', '#note-body', '#attach', '#delete-note', '#toggle-todo', '#tag-input']) {
    document.querySelector(selector).disabled = !note
  }
  if (!note) {
    noteTitle.value = ''
    noteBody.value = ''
    preview.replaceChildren()
    tagsBox.replaceChildren()
    setSaveState('')
    return
  }
  noteTitle.value = note.title || ''
  noteBody.value = note.body || ''
  renderPreview()
  renderTags()
  document.querySelector('#toggle-todo').setAttribute('aria-pressed', String(Boolean(note.isTodo)))
  setSaveState(note.isTodo ? 'To-do' : '')
}

function renderTags() {
  tagsBox.replaceChildren()
  for (const tag of state.note?.tags || []) {
    const chip = el('span', { className: 'tag' })
    chip.append(el('span', { textContent: tag.title }))
    const remove = el('button', { type: 'button', title: `Remove ${tag.title}`, textContent: '×' })
    remove.addEventListener('click', () => removeTag(tag))
    chip.append(remove)
    tagsBox.append(chip)
  }
}

async function openNote(id) {
  if (state.dirty) await saveNow()
  state.note = await api(`/api/notes/${encodeURIComponent(id)}`)
  renderEditor()
  renderNotes(Number(noteCount.textContent) || state.notes.length)
  app.dataset.state = 'ready'
}

async function createNote() {
  if (!state.notebookId) {
    setMessage('Create or select a notebook first.', true)
    return
  }
  const created = await api('/api/notes', jsonRequest('POST', {
    notebookId: state.notebookId,
    title: 'Untitled',
    body: '',
  }))
  await loadNotes()
  await openNote(created.id)
  noteTitle.focus()
  noteTitle.select()
}

async function createNotebook() {
  const title = prompt('Notebook name', 'New notebook')
  if (!title?.trim()) return
  const created = await api('/api/notebooks', jsonRequest('POST', { title: title.trim() }))
  await loadNotebooks()
  await selectNotebook(created.id)
}

async function saveNow() {
  if (!state.note || !state.dirty || state.saving) return
  state.saving = true
  setSaveState('Saving…')
  const body = {
    title: noteTitle.value,
    body: noteBody.value,
  }
  try {
    await api(`/api/notes/${encodeURIComponent(state.note.id)}`, jsonRequest('PATCH', body))
    state.note.title = body.title
    state.note.body = body.body
    state.note.updatedTime = Date.now()
    state.dirty = false
    setSaveState('Saved', 'saved')
    const listed = state.notes.find((note) => note.id === state.note.id)
    if (listed) {
      listed.title = body.title
      listed.updatedTime = state.note.updatedTime
      renderNotes(Number(noteCount.textContent) || state.notes.length)
    }
  } catch (error) {
    setSaveState('Save failed', 'error')
    setMessage(error.message, true)
  } finally {
    state.saving = false
  }
}

function scheduleSave() {
  if (!state.note) return
  state.dirty = true
  setSaveState('Unsaved')
  clearTimeout(state.saveTimer)
  state.saveTimer = setTimeout(() => void saveNow(), 700)
}

async function deleteNote() {
  if (!state.note) return
  if (!confirm(`Delete "${state.note.title || 'Untitled'}"? It moves to the trash.`)) return
  await api(`/api/notes/${encodeURIComponent(state.note.id)}`, { method: 'DELETE' })
  state.note = null
  state.dirty = false
  renderEditor()
  await loadNotes()
}

async function toggleTodo() {
  if (!state.note) return
  state.note.isTodo = !state.note.isTodo
  if (!state.note.isTodo) state.note.todoCompleted = false
  await api(`/api/notes/${encodeURIComponent(state.note.id)}`, jsonRequest('PATCH', {
    isTodo: state.note.isTodo,
    todoCompleted: state.note.todoCompleted,
  }))
  renderEditor()
}

async function addTag(event) {
  event.preventDefault()
  const title = tagInput.value.trim()
  if (!title || !state.note) return
  const tag = await api(`/api/notes/${encodeURIComponent(state.note.id)}/tags`, jsonRequest('POST', { title }))
  if (!state.note.tags.some((item) => item.id === tag.id)) state.note.tags.push(tag)
  tagInput.value = ''
  renderTags()
}

async function removeTag(tag) {
  await api(`/api/notes/${encodeURIComponent(state.note.id)}/tags/${encodeURIComponent(tag.id)}`, { method: 'DELETE' })
  state.note.tags = state.note.tags.filter((item) => item.id !== tag.id)
  renderTags()
}

async function attachFile(file) {
  if (!file || !state.note) return
  setSaveState('Uploading…')
  try {
    if (state.dirty) await saveNow()
    await uploadResource(state.note.id, file)
    state.note = await api(`/api/notes/${encodeURIComponent(state.note.id)}`)
    noteBody.value = state.note.body
    renderPreview()
    setSaveState('Attached', 'saved')
  } catch (error) {
    setSaveState('Attach failed', 'error')
    setMessage(error.message, true)
  }
}

async function exportNotes() {
  setMessage('Exporting…')
  try {
    const result = await api('/api/export', jsonRequest('POST', { format: 'jex' }))
    setMessage(`Exported ${(result.size / 1024 / 1024).toFixed(2)} MiB`)
  } catch (error) {
    setMessage(error.message, true)
  }
}

async function search(event) {
  event.preventDefault()
  if (state.dirty) await saveNow()
  state.query = document.querySelector('#search').value.trim()
  await loadNotes()
  if (state.query) {
    document.querySelector('#notes-heading').textContent = 'Search results'
  } else {
    document.querySelector('#notes-heading').textContent = 'Notes'
  }
}

function renderPreview() {
  const body = noteBody.value || ''
  preview.innerHTML = markdown(body)
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function inline(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => `<img alt="${alt}" src="${src.replace(':/', '/api/resources/')}">`)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${href.replace(':/', '/api/resources/')}">${label}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
}

function markdown(source) {
  const lines = escapeHtml(source).split('\n')
  const output = []
  let code = false
  let list = false
  let paragraph = []

  const flushParagraph = () => {
    if (!paragraph.length) return
    output.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }
  const closeList = () => {
    if (list) output.push('</ul>')
    list = false
  }

  for (const line of lines) {
    if (line.startsWith('```')) {
      flushParagraph()
      closeList()
      if (code) output.push('</code></pre>')
      else output.push('<pre><code>')
      code = !code
      continue
    }
    if (code) {
      output.push(line)
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      closeList()
      continue
    }
    if (/^#{1,3} /.test(line)) {
      flushParagraph()
      closeList()
      const level = line.match(/^#+/)[0].length
      output.push(`<h${level}>${inline(line.slice(level + 1))}</h${level}>`)
      continue
    }
    if (line.startsWith('> ')) {
      flushParagraph()
      closeList()
      output.push(`<blockquote>${inline(line.slice(2))}</blockquote>`)
      continue
    }
    if (/^[-*] /.test(line)) {
      flushParagraph()
      if (!list) {
        output.push('<ul>')
        list = true
      }
      output.push(`<li>${inline(line.slice(2))}</li>`)
      continue
    }
    closeList()
    paragraph.push(line.trim())
  }
  flushParagraph()
  closeList()
  if (code) output.push('</code></pre>')
  return output.join('\n')
}

function bind() {
  document.querySelector('#new-note').addEventListener('click', () => void createNote())
  document.querySelector('#new-notebook').addEventListener('click', () => void createNotebook())
  document.querySelector('#delete-note').addEventListener('click', () => void deleteNote())
  document.querySelector('#toggle-todo').addEventListener('click', () => void toggleTodo())
  document.querySelector('#attach').addEventListener('click', () => document.querySelector('#file').click())
  document.querySelector('#file').addEventListener('change', (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void attachFile(file)
  })
  document.querySelector('#export').addEventListener('click', () => void exportNotes())
  document.querySelector('#search-form').addEventListener('submit', (event) => void search(event))
  document.querySelector('#tag-form').addEventListener('submit', (event) => void addTag(event))
  noteTitle.addEventListener('input', scheduleSave)
  noteBody.addEventListener('input', () => {
    scheduleSave()
    renderPreview()
  })
  noteBody.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0]
    if (file) {
      event.preventDefault()
      void attachFile(file)
    }
  })
  noteBody.addEventListener('dragover', (event) => event.preventDefault())
  window.addEventListener('beforeunload', (event) => {
    if (state.dirty) event.preventDefault()
  })
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void saveNow()
    }
  })
}

async function start() {
  bind()
  renderEditor()
  void registerActions()
  const ready = await loadHealth()
  if (!ready) {
    app.dataset.state = 'empty'
    return
  }
  try {
    await loadNotebooks()
    if (!state.notebooks.length) {
      app.dataset.state = 'empty'
    } else {
      app.dataset.state = 'ready'
      await loadNotes()
    }
  } catch (error) {
    setMessage(error.message, true)
  }
}

void start()

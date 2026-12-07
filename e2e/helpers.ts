import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, type AppWindow } from 'acdev/test'

export const EVIDENCE_DIR = '/tmp/joplin-page-evidence'

// A 1×1 transparent PNG, enough to exercise the image path end to end.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

export async function waitReady(app: AppWindow): Promise<void> {
  await expect(app.getByTestId('new-notebook')).toBeEnabled({ timeout: 60000 })
}

// The test host runs with a Chinese browser locale. Switch through the real
// control so assertions use one language and the switch itself is exercised.
export async function useEnglish(app: AppWindow): Promise<void> {
  await app.getByTestId('language').selectOption('en')
  await expect(app.getByRole('heading', { name: 'Notebooks' })).toBeVisible({ timeout: 20000 })
}

export async function createNotebook(app: AppWindow, name: string): Promise<void> {
  await app.getByTestId('new-notebook').click()
  await expect(app.getByTestId('dialog')).toBeVisible()
  await app.getByTestId('dialog-input').fill(name)
  await app.getByTestId('dialog-confirm').click()
  await expect(app.getByTestId('dialog')).toBeHidden()
  await expect(app.getByTestId('notebook-row').filter({ hasText: name })).toBeVisible({ timeout: 20000 })
}

export async function createNote(app: AppWindow, title: string, body: string): Promise<void> {
  await app.getByTestId('new-note').click()
  await expect(app.getByTestId('note-title')).toBeVisible({ timeout: 30000 })
  const saved = app.waitForRequest(/\/api\/notes\/[^/]+$/, { method: 'PATCH', timeout: 30000 })
  await app.getByTestId('note-title').fill(title)
  await app.getByTestId('note-body').fill(body)
  await saved
  await expect(app.getByTestId('save-state')).toHaveText('Saved', { timeout: 20000 })
}

// Create a note through the HTTP backend from the page, as a Butler action
// does, without touching the editor. The runtime's fetch body never signals its
// end, so read it by content-length the way src/frontend/api.js does.
export async function createNoteInBackend(app: AppWindow, title: string, body: string): Promise<void> {
  await app.evaluate(`(() => {
    window.__actionNote = null
    window.__actionError = null
    const readJson = async (response) => {
      const header = response.headers.get('content-length')
      const length = header === null ? Number.NaN : Number(header)
      let bytes
      if (!response.body || !Number.isFinite(length) || length < 0) {
        bytes = new Uint8Array(await response.arrayBuffer())
      } else {
        const reader = response.body.getReader()
        const chunks = []
        let total = 0
        while (total < length) {
          const part = await reader.read()
          if (part.done) break
          chunks.push(part.value)
          total += part.value.length
        }
        bytes = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
          bytes.set(chunk, offset)
          offset += chunk.length
        }
      }
      return JSON.parse(new TextDecoder().decode(bytes))
    }
    ;(async () => {
      const notebooks = await readJson(await fetch('/api/notebooks'))
      const response = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          notebookId: notebooks.data[0].id,
          title: ${JSON.stringify(title)},
          body: ${JSON.stringify(body)},
        }),
      })
      const note = await readJson(response)
      window.__actionNote = note.data.id
    })().catch((error) => {
      window.__actionError = String((error && error.message) || error)
    })
    return 0
  })()`)

  await expect
    .poll(() => app.evaluate<string | null>('window.__actionError || window.__actionNote'), {
      timeout: 20000,
    })
    .toBeTruthy()
  const error = await app.evaluate<string | null>('window.__actionError')
  if (error) throw new Error(`the backend note could not be created: ${error}`)
}

export function writePng(name = 'attach.png'): string {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  const path = `${EVIDENCE_DIR}/${name}`
  writeFileSync(path, PNG)
  return path
}

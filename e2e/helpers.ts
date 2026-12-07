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

export function writePng(name = 'attach.png'): string {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  const path = `${EVIDENCE_DIR}/${name}`
  writeFileSync(path, PNG)
  return path
}

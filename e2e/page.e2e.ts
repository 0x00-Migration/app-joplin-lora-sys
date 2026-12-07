import { expect, test } from 'acdev/test'
import { createNote, createNotebook, useEnglish, waitReady, writePng } from './helpers'

test(
  'creates a notebook and note, autosaves, searches, tags, and completes a to-do',
  { timeout: 180000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Research')
    await createNote(page, 'Meeting notes', '# Agenda\n\n- budget\n- hiring')

    await expect(page.getByTestId('preview')).toContainText('Agenda')

    // Reload to prove the autosave reached the engine, not just the DOM.
    await page.reload()
    await waitReady(page)
    await useEnglish(page)
    await expect(page.getByTestId('note-title')).toHaveValue('Meeting notes', { timeout: 30000 })
    await expect(page.getByTestId('note-body')).toHaveValue('# Agenda\n\n- budget\n- hiring', {
      timeout: 30000,
    })

    await page.getByTestId('search').fill('budget')
    await expect(page.getByTestId('search-summary')).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('note-row').filter({ hasText: 'Meeting notes' })).toBeVisible({
      timeout: 20000,
    })
    await page.getByTestId('search-clear').click()
    await expect(page.getByTestId('search-summary')).toBeHidden({ timeout: 20000 })

    await page.getByTestId('tag-input').fill('work')
    await page.getByTestId('tag-submit').click()
    await expect(page.getByTestId('tag-list')).toContainText('#work', { timeout: 20000 })

    await page.getByTestId('todo-toggle').click()
    await expect(page.getByTestId('todo-toggle')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 20000,
    })
    await page.getByTestId('todo-completed').check()
    await expect(page.getByTestId('note-row').filter({ hasText: 'Completed' })).toBeVisible({
      timeout: 20000,
    })

    await page.getByTestId('language').selectOption('zh')
    await expect(page.getByRole('heading', { name: '笔记本' })).toBeVisible({ timeout: 20000 })
    await page.getByTestId('language').selectOption('en')
    await expect(page.getByRole('heading', { name: 'Notebooks' })).toBeVisible({ timeout: 20000 })
  },
)

test(
  'renames a notebook, exports it, and deletes the note and notebook',
  { timeout: 180000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Export test')
    await createNote(page, 'Export note', 'A note worth exporting.')

    await page.getByTestId('rename-notebook').click()
    await expect(page.getByTestId('dialog')).toBeVisible()
    await page.getByTestId('dialog-input').fill('Export test renamed')
    await page.getByTestId('dialog-confirm').click()
    await expect(page.getByTestId('notebook-row').filter({ hasText: 'Export test renamed' })).toBeVisible({
      timeout: 20000,
    })

    const exported = page.waitForRequest('/api/export', { method: 'POST', timeout: 60000 })
    await page.getByTestId('export').click()
    await exported
    await expect(page.getByTestId('message')).toContainText(/Export saved as|Downloaded/, {
      timeout: 60000,
    })

    await page.getByTestId('delete-note').click()
    await expect(page.getByTestId('dialog')).toBeVisible()
    await page.getByTestId('dialog-confirm').click()
    await expect(page.getByTestId('notes-empty')).toBeVisible({ timeout: 20000 })

    await page.getByTestId('delete-notebook').click()
    await expect(page.getByTestId('dialog')).toBeVisible()
    await page.getByTestId('dialog-confirm').click()
    await expect(page.getByTestId('notebooks-empty')).toBeVisible({ timeout: 20000 })
  },
)

test(
  'attaches a file through the attach button',
  { timeout: 120000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app, acde }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Attachments')
    await createNote(page, 'With a file', 'See the attached image.')

    await acde.chooseFiles(writePng())
    await page.getByTestId('attach').click()
    await expect(page.getByTestId('resource-list')).toContainText('attach.png', {
      timeout: 45000,
    })
  },
)

test(
  'shows the engine error state and recovers after the backend answers again',
  { timeout: 180000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app, acde }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)

    await page.route('/api/health', {
      json: { engine: { state: 'error', error: 'simulated failure' } },
    })
    await page.route('/api/notebooks', { abort: true })
    await page.reload()
    await expect(page.getByTestId('engine-banner')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('engine-banner')).toContainText('Engine error', {
      timeout: 30000,
    })
    await expect(page.getByTestId('notebooks-error')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('new-notebook')).toBeDisabled()

    await acde.unroute()
    await page.reload()
    await expect(page.getByTestId('engine-banner')).toBeHidden({ timeout: 60000 })
    await expect(page.getByTestId('new-notebook')).toBeEnabled({ timeout: 60000 })
    await expect(page.getByTestId('notebooks-empty')).toBeVisible({ timeout: 30000 })
  },
)

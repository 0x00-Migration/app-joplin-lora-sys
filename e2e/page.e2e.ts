import { expect, test } from 'acdev/test'
import {
  createNote,
  createNoteInBackend,
  createNotebook,
  useEnglish,
  waitReady,
  writePng,
} from './helpers'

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
  'refreshes the lists when an action reports a data change',
  { timeout: 120000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Live refresh')

    await createNoteInBackend(page, 'From an action', 'created outside the editor')

    const row = page.getByRole('button', { name: /From an action/ })
    await expect(row).toHaveCount(0)

    await page.evaluate(
      `document.dispatchEvent(new CustomEvent('joplin:data-changed', { detail: { reason: 'create_note' } }))`,
    )
    await expect(row).toBeVisible({ timeout: 20000 })
  },
)

test(
  'keeps unsaved editor text when an action refreshes the lists',
  { timeout: 120000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app, acde }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Dirty refresh')
    await createNote(page, 'Draft note', 'saved body')

    // Keep the editor dirty by failing the autosave PATCH.
    await page.route(/\/api\/notes\/[^/]+$/, { abort: true }, { method: 'PATCH' })
    await page.getByTestId('note-body').fill('unsaved words')
    await expect(page.getByTestId('save-state')).toContainText('Save failed', { timeout: 20000 })

    await createNoteInBackend(page, 'Action note', 'from a butler action')
    await page.evaluate(
      `document.dispatchEvent(new CustomEvent('joplin:data-changed', { detail: { reason: 'create_note' } }))`,
    )

    await expect(page.getByRole('button', { name: /Action note/ })).toBeVisible({ timeout: 20000 })
    await expect(page.getByTestId('note-body')).toHaveValue('unsaved words')
    await acde.unroute()
  },
)

test(
  'shows the four health reports and opens a duplicate note',
  { timeout: 180000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Health audit')
    await createNote(page, 'Broken link note', 'See [gone](:/0123456789abcdef0123456789abcdef).')
    await createNote(page, 'Duplicate note', 'identical body')
    await createNote(page, 'Duplicate note', 'identical body')

    await page.getByTestId('tag-input').fill('health')
    await page.getByTestId('tag-submit').click()
    await expect(page.getByTestId('tag-list')).toContainText('#health', { timeout: 20000 })

    await page.getByRole('button', { name: 'Health', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Health' })
    await expect(panel).toBeVisible({ timeout: 20000 })
    // The panel is not modal: the editor stays available.
    await expect(page.getByTestId('note-body')).toBeVisible()

    const links = panel.getByRole('region', { name: 'Broken links' })
    await expect(links).toContainText('1 broken', { timeout: 30000 })
    await expect(links.getByRole('button', { name: 'Broken link note' })).toBeVisible()

    const attachments = panel.getByRole('region', { name: 'Attachments' })
    await expect(attachments).toContainText('0 resources', { timeout: 30000 })
    await expect(attachments).toContainText('0 missing')
    await expect(attachments).toContainText('No attachment problems')

    const tags = panel.getByRole('region', { name: 'Tags' })
    await expect(tags).toContainText('1 tag', { timeout: 30000 })
    await expect(tags).toContainText('0 unused')
    await expect(tags).toContainText('2 notes untagged')
    await expect(tags).toContainText('#health')
    await expect(tags).toContainText('1 note')

    const duplicates = panel.getByRole('region', { name: 'Duplicates' })
    await expect(duplicates).toContainText('1 group', { timeout: 30000 })
    await expect(duplicates).toContainText('2 duplicate notes')
    await expect(duplicates).toContainText('2 notes')
    await expect(duplicates.getByRole('button', { name: 'Duplicate note' })).toHaveCount(2)

    await duplicates.getByRole('button', { name: 'Duplicate note' }).first().click()
    await expect(panel).toBeHidden({ timeout: 20000 })
    await expect(page.getByTestId('note-title')).toHaveValue('Duplicate note', { timeout: 20000 })
  },
)

test(
  'shows one health section error while the others still render',
  { timeout: 180000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app, acde }) => {
    const page = app!
    await waitReady(page)
    await useEnglish(page)
    await createNotebook(page, 'Health errors')
    await createNote(page, 'Error check note', 'plain body')
    await page.getByTestId('tag-input').fill('errorcheck')
    await page.getByTestId('tag-submit').click()
    await expect(page.getByTestId('tag-list')).toContainText('#errorcheck', { timeout: 20000 })

    await page.route('/api/audit/tags', { abort: true })
    await page.getByRole('button', { name: 'Health', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Health' })

    const tags = panel.getByRole('region', { name: 'Tags' })
    await expect(tags).toContainText('Tag usage could not be checked.', { timeout: 30000 })
    await expect(tags.getByRole('button', { name: 'Retry' })).toBeVisible()

    await expect(panel.getByRole('region', { name: 'Broken links' })).toContainText('0 broken', {
      timeout: 30000,
    })
    await expect(panel.getByRole('region', { name: 'Duplicates' })).toContainText('0 groups')

    await acde.unroute()
    await tags.getByRole('button', { name: 'Retry' }).click()
    await expect(tags).toContainText('1 tag', { timeout: 30000 })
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

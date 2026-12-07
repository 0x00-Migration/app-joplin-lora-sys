import { mkdirSync } from 'node:fs'
import { expect, test } from 'acdev/test'
import { createNote, createNotebook, EVIDENCE_DIR, useEnglish, waitReady } from './helpers'

test(
  'captures light and dark screenshots of the empty and populated states',
  { timeout: 240000, localStorage: { 'joplin.locale': 'en' } },
  async ({ app, acde }) => {
    const page = app!
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    await waitReady(page)
    await useEnglish(page)
    await expect(page.getByTestId('notebooks-empty')).toBeVisible({ timeout: 30000 })

    await acde.emulate({ colorScheme: 'light' })
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 246, 244)')
    await page.screenshot({ path: `${EVIDENCE_DIR}/empty-light.png` })
    await acde.emulate({ colorScheme: 'dark' })
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(23, 23, 22)')
    await page.screenshot({ path: `${EVIDENCE_DIR}/empty-dark.png` })
    await acde.emulate({ colorScheme: 'light' })
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 246, 244)')

    await createNotebook(page, 'Research')
    await createNote(
      page,
      'Field notes',
      '# Field notes\n\nA short **summary** of the visit.\n\n- temperature\n- humidity',
    )
    await page.getByTestId('tag-input').fill('fieldwork')
    await page.getByTestId('tag-submit').click()
    await expect(page.getByTestId('tag-list')).toContainText('#fieldwork', { timeout: 20000 })
    await page.getByTestId('todo-toggle').click()
    await expect(page.getByTestId('todo-toggle')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 20000,
    })

    await createNote(page, 'Shopping list', '- coffee\n- oat milk')
    await page.getByTestId('note-row').filter({ hasText: 'Field notes' }).click()
    await expect(page.getByTestId('note-title')).toHaveValue('Field notes', { timeout: 20000 })

    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 246, 244)')
    await page.screenshot({ path: `${EVIDENCE_DIR}/populated-light.png` })
    await acde.emulate({ colorScheme: 'dark' })
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(23, 23, 22)')
    await page.screenshot({ path: `${EVIDENCE_DIR}/populated-dark.png` })

    // Populate the four health reports so the panel shows entries, not only
    // clean states.
    await createNote(page, 'Broken link', 'See [gone](:/0123456789abcdef0123456789abcdef).')
    await createNote(page, 'Weekly sync', 'same words')
    await createNote(page, 'Weekly sync', 'same words')
    await page.getByTestId('note-row').filter({ hasText: 'Field notes' }).click()
    await expect(page.getByTestId('note-title')).toHaveValue('Field notes', { timeout: 20000 })
    await page.getByRole('button', { name: 'Health', exact: true }).click()
    const health = page.getByRole('region', { name: 'Health' })
    await expect(health.getByRole('region', { name: 'Broken links' })).toContainText('1 broken', {
      timeout: 30000,
    })
    await expect(health.getByRole('region', { name: 'Duplicates' })).toContainText('1 group', {
      timeout: 30000,
    })
    await page.screenshot({ path: `${EVIDENCE_DIR}/health-dark.png` })

    await acde.emulate({ colorScheme: 'light' })
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 246, 244)')
    await page.screenshot({ path: `${EVIDENCE_DIR}/health-light.png` })
  },
)

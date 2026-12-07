import { mkdirSync } from 'node:fs'
import { expect, test } from 'acdev/test'
import { createNote, createNotebook, EVIDENCE_DIR, waitReady } from './helpers'

test(
  'captures light and dark screenshots of the empty and populated states',
  { timeout: 240000 },
  async ({ app, acde }) => {
    const page = app!
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    await waitReady(page)
    await expect(page.getByTestId('notebooks-empty')).toBeVisible({ timeout: 30000 })

    await acde.emulate({ colorScheme: 'light' })
    await page.screenshot({ path: `${EVIDENCE_DIR}/empty-light.png` })
    await acde.emulate({ colorScheme: 'dark' })
    await page.screenshot({ path: `${EVIDENCE_DIR}/empty-dark.png` })
    await acde.emulate({ colorScheme: 'light' })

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

    await page.screenshot({ path: `${EVIDENCE_DIR}/populated-light.png` })
    await acde.emulate({ colorScheme: 'dark' })
    await page.screenshot({ path: `${EVIDENCE_DIR}/populated-dark.png` })
  },
)

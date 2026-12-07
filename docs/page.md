# Page client

The page is the Dopame app surface for the Joplin migration. It is a plain ES module
client with no framework and no build step: `index.html` loads `src/frontend/main.js`,
which imports the API helper, the dialog helper, the Markdown renderer, and the i18n
catalogs. The page talks only to the local Bun backend over `/api`; it never opens the
SQLite profile and never sees an absolute path.

## Files

| Path | Responsibility |
| --- | --- |
| `index.html` | Static three-pane shell, `data-i18n` hooks, `data-testid` hooks for tests |
| `src/frontend/main.js` | State machine, data loading, autosave, rendering, bindings |
| `src/frontend/api.js` | `fetch` wrapper, JSON errors, body reading, raw uploads |
| `src/frontend/dialogs.js` | In-page dialog layer with focus management |
| `src/frontend/markdown.js` | Escape-first Markdown renderer for the preview |
| `src/frontend/actions.js` | The six registered actions from `acde.config.jsonc` |
| `src/i18n.js` | Locale selection, `t()`, plural, date and byte formatting |
| `src/locales/en.js`, `src/locales/zh.js` | Message catalogs |

## States

The root element carries two attributes, `data-state` and `data-engine`.

- `data-state`: `loading`, `ready`, or `error`. It drives the skeleton lists and the
  editor placeholder.
- `data-engine`: `starting`, `ready`, `error`, or `offline`. It drives the engine
  banner, the editing controls, and the status bar text.

Every list and the editor has explicit `loading`, `empty`, `error`, and content states.
The empty state differs for "no notebooks", "no notes in this notebook", and "no
results for this search". A failed request shows the backend message plus a retry
button; it does not clear the current selection or the editor text.

### Engine health

`checkHealth()` polls `GET /api/health`. The backend reports `starting` until something
asks the engine to start, so a `starting` response triggers `wakeEngine()`, a real call
that starts the host. `ready` is trusted even when `stats` is `null`: stats is a
convenience snapshot and a failed query does not make the engine unusable.

When the engine is down, the banner shows the reason and a **Restart engine** button.
Recovery is polled at 4 s while down and 20 s while ready. After a restart the page
reloads the notebook list and the open note, so the UI recovers without a manual
refresh.

## Data flow and autosave

- The notebook list is the source of truth for the selected notebook; the note list
  reloads when the selection changes.
- Edits to the title or body mark the note dirty. A serialized save loop writes after
  800 ms of quiet (`SAVE_DELAY`), one request at a time. Switching notes flushes a
  pending save first, so a note never loses its last keystrokes.
- The save state shows `Saving`, `Saved`, or `Retry save`. A failed save keeps the
  text in the editor and offers a retry.
- Note excerpts and timestamps come from the list response. Excerpts are only present
  on search results, because the backend list route does not return a body excerpt.

## i18n

`src/i18n.js` selects the locale from `localStorage('joplin.locale')`, then
`navigator.language`, defaulting to English. The header select switches languages at
runtime and persists the choice. `translate(root)` rewrites `data-i18n`,
`data-i18n-placeholder`, `data-i18n-aria-label`, and `data-i18n-title` nodes.
Dates and byte sizes are formatted with `Intl` for the active locale.

## Accessibility

- Both lists are `role="list"` with roving `tabindex`. Arrow keys move the selection,
  Home/End jump to the ends, Enter opens, and Delete asks for confirmation.
- Dialogs are a fixed overlay with `role="dialog"`, `aria-modal="true"`, a labelled
  title, Escape to cancel, and focus moved into the dialog and restored on close.
- Every input has a label (visible or `sr-only`); icon buttons carry
  `aria-label` and `title`.
- Focus is visible on all interactive elements. `prefers-reduced-motion` removes
  transitions and skeleton animation. A skip link jumps to the editor.
- The light and dark themes use tokenized colors with WCAG AA contrast for text and
  controls.

## Dialogs and status

The runtime has no working `alert`, `confirm`, or `prompt`. The page uses
`dialogs.js` for text prompts (create/rename) and confirmations (delete note, delete
notebook, remove attachment, discard a pending save). Feedback that does not need a
decision goes to the status bar, which is `role="status"` and dismissible.

## Actions

`src/frontend/actions.js` registers the six actions declared in `acde.config.jsonc`:
`create_notebook`, `create_note`, `update_note`, `tag_note`, `attach_image`, and
`search_notes`. Each handler validates its input strictly (unknown fields, types,
lengths), calls the same HTTP routes as the UI, and returns `{ ok: true, output }` or
`{ error: { code, message } }`. `attach_image` enforces the image MIME allowlist, the
32 MiB limit, and the magic-byte check before upload. `tag_note` resolves a removal to
the real tag id from `GET /api/tags`.

## Export

Export posts to `POST /api/export` with `{ format: 'jex', notebookId }`, then downloads the
archive from `GET /api/export/:file` and saves it.

## Tests and evidence

End-to-end tests use `acdev test` and run against the real backend and engine on
Linux x64. They use semantic locators (`getByRole`, `getByText`, `getByLabel`), never
CSS ids or coordinates.

```sh
acdev test e2e --timeout 90000
```

Last run on `acam-lab` (2026-12-07), merged branch `feat/joplin-bootstrap`:

```text
e2e/screenshots.e2e.ts
(pass) captures light and dark screenshots of the empty and populated states [17140.95ms]

e2e/page.e2e.ts
(pass) creates a notebook and note, autosaves, searches, tags, and completes a to-do [18860.92ms]
(pass) renames a notebook, exports it, and deletes the note and notebook [13956.33ms]
(pass) attaches a file through the attach button [9176.05ms]
(pass) shows the engine error state and recovers after the backend answers again [13233.86ms]

5 tests in 2 files: 5 passed, 0 failed
```

`--vm` cannot run these files: they set the window size and `localStorage` through
`test.use`, which a real guest window does not allow.

| File | Covers |
| --- | --- |
| `e2e/page.e2e.ts` | Create notebook and note, autosave across reload, search, tag, to-do, rename, export, delete note and notebook, attach a file, engine error state and recovery |
| `e2e/screenshots.e2e.ts` | Empty and populated states in light and dark |
| `e2e/helpers.ts` | Shared waits, notebook/note creation, PNG fixture |

The tests run with `localStorage: { 'joplin.locale': 'en' }` and also switch language
through the visible control, so the switch is exercised.

Screenshots are written to `/tmp/joplin-page-evidence/` (`empty-light.png`,
`empty-dark.png`, `populated-light.png`, `populated-dark.png`). They are not committed.

## Backend integration

The page uses the routes in `docs/architecture.md`. The export download route and the
engine host registry fix landed after the page branch; the end-to-end suite runs against
both. Search excerpts come from the engine's search results; the note list shows title,
notebook and timestamps.

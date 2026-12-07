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

## Health view

The topbar **Health** button opens a non-modal side panel. The three-pane layout and the
editor stay usable; Escape or the close button dismisses the panel and returns focus to
the button. The panel loads four read-only reports in parallel from
`GET /api/audit/links`, `/attachments`, `/tags`, and `/duplicates`; see
`docs/new-features-plan.md` for what each report means.

- Every section has its own loading, error, and empty state. A failed report shows its
  message and a retry button for that section only, and the other three still render.
- Links show the note title, the missing target id, and the reason. Attachments show the
  resource title and the problem, never a file path. Tags show each tag with its note
  count, plus the unused and untagged counts. Duplicates show each group's size and its
  note titles.
- Note titles in Links and Duplicates are buttons. Choosing one closes the panel and
  opens that note in the editor.
- Summaries and entries use the active locale; switching language re-renders the panel.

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

A successful mutating handler (`create_notebook`, `create_note`, `update_note`,
`tag_note`, `attach_image`) dispatches one `joplin:data-changed` DOM event with
`{ reason }`. `main.js` listens and refreshes the notebook list, the note list, the open
note, and its tags. When the editor is dirty, the refresh updates only the lists, so
unsaved title and body text are never replaced. `search_notes` does not refresh. The
action's JSON answer is unchanged.

## Export

Export posts to `POST /api/export` with `{ format: 'jex', notebookId }`, then downloads the
archive from `GET /api/export/:file` and saves it. The download reads the response body by
its declared `content-length`, because the runtime does not end a response stream on its
own.

## Tests and evidence

End-to-end tests use `acdev test` and run against the real backend and engine on
Linux x64. They use semantic locators (`getByRole`, `getByText`, `getByLabel`), never
CSS ids or coordinates.

```sh
acdev test e2e --timeout 180000 --workers 1
```

`--workers 1` is required on this host. With the default of two workers, two
`acdev dev` copies stage into the same `~/.cache/acdev/dev/<name>-<hash>/test.next`
at once and one of them fails with
`ENOENT: no such file or directory, chmod '.../test.next/.../agents.js'`. The test
that lost its dev server then asserts against a page whose backend socket is gone
(`cannot connect to /run/user/992/acde/.../joplin/3000.sock`). This reproduced
three times in a row on 2026-12-07 and never with one worker; it is a race in
acdev 1.2.3's dev-copy staging, not in the app.

Last run on `acam-lab` (2026-12-07), commit `6f3c17c`, three files, one worker:

```text
e2e/semantics.e2e.ts
(skip) guest semantic operations > creates a notebook and note, tags it, and finds it by search
(skip) guest semantic operations > shows the four health reports from the engine
(skip) guest semantic operations > actions answer and the open window refreshes without a reload
(skip) guest semantic operations > keeps the notebook after the app restarts

 0 pass
 4 skip
 0 fail
Ran 4 tests across 1 file. [2.00ms]

acdev test: 9 tests in 3 files: 9 passed, 0 failed, 4 not run (skipped, todo, or not matched by -t)
```

`e2e/semantics.e2e.ts` skips without `ACDE_GUEST=1`; it is the only file that
drives the installed guest app (see `docs/evidence/semantic-e2e-guest.md`). The
earlier 9/9 run on branch `feat/page-audit` used the same two page files at the
default worker count and passed; the worker count is now explicit so a repeat
does not depend on timing.

`--vm` cannot run these files: they set the window size and `localStorage` through
`test.use`, which a real guest window does not allow.

| File | Covers |
| --- | --- |
| `e2e/page.e2e.ts` | Create notebook and note, autosave across reload, search, tag, to-do, rename, export, delete note and notebook, attach a file, live refresh after an action, unsaved text kept during refresh, the four health reports and opening a duplicate note, a health section error with retry, engine error state and recovery |
| `e2e/screenshots.e2e.ts` | Empty and populated states in light and dark, plus the health panel |
| `e2e/helpers.ts` | Shared waits, notebook/note creation, a backend note creation for the refresh tests, PNG fixture |

The tests run with `localStorage: { 'joplin.locale': 'en' }` and also switch language
through the visible control, so the switch is exercised.

Screenshots are written to `/tmp/joplin-page-evidence/` (`empty-light.png`,
`empty-dark.png`, `populated-light.png`, `populated-dark.png`, `health-light.png`,
`health-dark.png`). They are not committed.

## Backend integration

The page uses the routes in `docs/architecture.md`. The export download route and the
engine host registry fix landed after the page branch; the end-to-end suite runs against
both. Search excerpts come from the engine's search results; the note list shows title,
notebook and timestamps.

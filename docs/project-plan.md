# Joplin migration — project plan

Status values: `done`, `active`, `blocked`, `pending`.

## Score map

| Area | Points | Owner stream |
| --- | --- | --- |
| Upstream engine runs independently in a real Dopame OS client, real DB and attachment operations | 30 | Engine |
| Core features: notebooks, notes, Markdown editing, search, tags, attachments, import/export | 20 | Backend + Page |
| Actions (at least 3, real client verification) | 5 | Page + Backend |
| New features (4 audited, implemented) | 10 | Product |
| Reproducible build and CI artifacts | 5 | CI |
| Formal release and 3-round install acceptance | 10 | Release |
| Total target | 65 | |

The exact rubric lives in the Star Hunter rules; re-check it before the release application.

## Phase 0 — Bootstrap and feasibility

Deliverable: a committed contract, a headless engine spike on Linux, and a running skeleton.

- [x] Engine feasibility spike on `acam-lab`: `joplin@3.7.1` installs in 23 s; headless `BaseApplication` creates a notebook, a note, and a tag and reads the body back in ~0.5 s.
- [x] Pin upstream `v3.7.24` (`20301fdae662c52eae22ba6b2f008e83a00fd5bf`).
- [ ] Bootstrap branch merged: config, contracts, backend skeleton, page skeleton, runtime fetch script, smoke test.

Acceptance: `scripts/engine-smoke.sh` prints a JSON document with one notebook, one note, and one tag on Linux x64.

## Phase 1 — Engine host (critical path)

Deliverable: a production-grade `engine/host.js` and a reproducible runtime.

- NDJSON protocol implemented for every operation in `docs/architecture.md`.
- Attachment add/read/delete with real bytes and correct MIME.
- Export to `.jex`; DB backup; stats.
- Graceful shutdown, single-writer lock, crash restart from the backend.
- Runtime fetch verifies Node and npm tarball checksums; prunes docs/tests/maps.

Acceptance: `scripts/engine-smoke.sh` plus `tests/engine/host.test.mjs` pass from a clean runtime on `acam-lab`; a second process cannot write the same profile.

## Phase 2 — Backend API

Deliverable: `server.ts` exposing the contract, with the engine client.

- Spawn, readiness probe, request queue, timeout, restart, shutdown.
- Validation, size limits, error mapping, upload streaming.
- Static export download and health stats.

Acceptance: `tests/backend/api.test.ts` passes; `curl` health returns engine version and stats.

## Phase 3 — Page

Deliverable: usable three-pane Joplin client.

- Notebook tree, note list, Markdown editor with preview and save state.
- Search, tags, to-dos, attachments, drag and drop.
- Keyboard shortcuts, empty/error/loading states, semantic roles, accessible contrast.
- i18n (English and Chinese).

Acceptance: `e2e/page.e2e.ts` drives create/edit/search/tag/attach/delete through the real UI; screenshots in the PR.

## Phase 4 — Tests and docs

- Unit tests for host, backend, and page helpers.
- E2E: minimal, core, attachments, export, persistence across restart.
- Honest `docs/migration-audit.md`, `docs/core-acceptance.md`, `docs/final-acceptance.md`.

## Phase 5 — Actions

- Three Actions: `search_notes`, `create_note`, `export_notebook`.
- Real-client verification with `acdev` 1.2.3 on `acam-lab`; evidence stored under `docs/evidence/`.

## Phase 6 — New features

Four features, each with a migration value, not a toy:

1. Offline full-text search index with ranked results (SQLite FTS is already in the engine; expose ranking and snippets).
2. Markdown import folder → notebook tree, preserving attachments.
3. Note history and restore from Joplin revisions.
4. Encrypted local backup (`.jex` + checksum) with one-click restore.

Audit each against upstream Joplin behavior before implementation.

## Phase 7 — CI and release

- `.github/workflows/check.yml`: build on ubuntu-24.04, fetch runtime, unit tests, artifact upload.
- Tag `v1.0.0`, release notes, checksums.
- Three install-acceptance rounds on a real Dopame OS client from the CI artifact.
- Regression on the final package; freeze.

## Parallel workstreams

| Worktree | Branch | Owns | Depends on |
| --- | --- | --- | --- |
| `engine` | `feat/engine-host` | `engine/`, `scripts/`, `src/backend/engine/`, `tests/engine/` | bootstrap contract |
| `backend` | `feat/backend-api` | `server.ts`, `src/backend/` except `engine/`, `tests/backend/` | bootstrap contract |
| `page` | `feat/frontend-ui` | `index.html`, `src/frontend/`, `src/i18n.js`, `src/locales/`, `e2e/page.e2e.ts` | bootstrap contract |
| coordinator | `feat/joplin-bootstrap` | docs, config, CI, integration, acceptance | — |

Rules: one owner per path; no cross-worktree edits; contracts change only through the coordinator.

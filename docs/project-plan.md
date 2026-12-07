# Joplin migration — project plan

Status values: `done`, `active`, `blocked`, `pending`.

## Score map

Official target for tier B: 65 points.

| Area | Points | Owner |
| --- | --- | --- |
| Base migration: upstream engine runs on Dopame OS, real database and attachments | 20 | Engine |
| Butler semantic operations for the four core features | 10 | Page + VM E2E |
| Butler Actions (at least four core capabilities) | 15 | Page + Backend |
| Four audited new features | 20 | Backend + Page |
| Total | 65 | |

Reproducible CI, artifact integrity, and three-round install acceptance are mandatory delivery requirements; they are not extra points. Re-check the published rubric before the release application.

## Phase 0 — Bootstrap and feasibility

- [x] Headless `@joplin/lib` spike on `acam-lab`: init in 0.45 s; notebook, note, tag, resource, read-back all work.
- [x] Pin upstream `v3.7.24` (`20301fdae662c52eae22ba6b2f008e83a00fd5bf`); tag verified against the commit.
- [x] Contracts, runtime fetch, engine host, backend and page skeleton.
- [x] Bootstrap branch merged into `main`: PR #1, merge commit `3e33f58`.

## Phase 1 — Engine on the real client (critical path)

Deliverable: the upstream engine runs headlessly inside the Dopame OS guest, against a real profile, and every core operation can be repeated.

- [x] Bundled Node 22.23.4 starts `@joplin/lib` 3.7.4 in the guest; `database.sqlite` with the full Joplin schema is created.
- [x] Note, notebook, tag, attachment, and search operations pass in the guest.
- [x] Native Joplin search (`SearchEngine`) with correct index updates, including Chinese.
- [x] Attachment bytes and the original file name survive a host restart.
- [x] Single-writer lock and stale-lock recovery proven on the guest.
- [x] `scripts/engine-smoke.sh` and `tests/engine` (18 tests) pass on `acam-lab`; guest probe output recorded in `docs/evidence/phase1-guest-engine.md`.

Acceptance: `scripts/engine-smoke.sh` and `tests/engine` pass on `acam-lab`; a guest probe repeats the full operation set and records raw output. Nothing in the report may come from mocks.

## Phase 2 — Backend API

Deliverable: `server.ts` implements the HTTP contract in `docs/architecture.md`.

- Spawn, readiness probe, serialized queue, timeout, restart, shutdown.
- Validation, 32 MiB upload cap, MIME allowlist, error mapping.
- Binary resource responses and JEX export.

Acceptance: `bun test tests/backend` passes on Linux against the real engine. Done: 45 tests, 45 pass on `acam-lab` (`docs/backend.md`).

## Phase 3 — Page

Deliverable: three-pane Joplin client.

- Notebooks with counts, note list, Markdown editor with live preview and save state.
- Search, tags, to-dos, attachments (picker, drag-and-drop, paste), export.
- Loading, empty, error, and engine-down states; English and Chinese.
- Keyboard access, labels, focus, contrast, reduced motion.

Acceptance: `acdev test` passes; light and dark screenshots for empty and populated states; no `prompt()` or `confirm()`. Done: `9 passed, 0 failed, 4 not run` with `--workers 1` (`docs/page.md`); screenshots for empty, populated, and Health states.

## Phase 4 — Butler semantic E2E

Deliverable: `semantics.e2e.ts` drives the installed app in the real desktop session with `acdev inspect/query/act/screen --session vm`.

- One path per core feature: create notebook, create and edit a note, tag a note, attach an image, search.
- No CSS ids, coordinates, DOM injection, or backend API calls as a substitute.
- File-picker limits are recorded, not hidden.

Done: 4 guest tests pass twice (`docs/evidence/semantic-e2e-guest.md`); the harness skips itself without `ACDE_GUEST=1`.

## Phase 5 — Official Actions

Deliverable: six Actions in `acde.config.jsonc`: `create_notebook`, `create_note`, `update_note`, `tag_note`, `attach_image`, `search_notes`.

- Strict schemas; unknown fields and bad types rejected.
- Real ids returned; results verified in the database and the UI.
- Called with `acdev action joplin <name> '<json>' --session vm` through the system agent.

Done: six actions produce real ids in the guest (`docs/evidence/actions-guest.md`); round 3 of `docs/core-acceptance.md` calls two of them on the CI artifact.

## Phase 6 — New features

Four features from `docs/new-features-plan.md`, approved by the owner on 2026-12-07:

1. Link health check.
2. Attachment integrity audit.
3. Tag usage analysis.
4. Duplicate note detection.

Each has a fixture, a backend test, a UI path, and an acceptance entry.

Done: `audit.*` engine operations, `/api/audit/*` routes, backend tests (45 pass), and the Health panel on the installed app (`docs/core-acceptance.md`, round 2 and 3).

## Phase 7 — CI and artifact acceptance

- `check.yml`: build, fetch runtime, engine smoke, engine and backend tests, artifact.
- `release.yml`: tag-triggered build, tests, `tar.gz` asset plus `SHA256SUMS`, GitHub Release.
- Workflow changes approved by the project owner on 2026-12-07: two test steps added to `check.yml`; `release.yml` added, triggered only by `v*` tags.
- Integration job: backend and page E2E on Linux. The desktop part needs a self-hosted KVM runner; the same harness runs manually on `acam-lab` until one exists.
- Download the real CI artifact, verify SHA-256 against the GitHub digest, and install it three times in a clean guest.
- Record run id, artifact id, file manifest, and per-file hashes.

Done: run 47766371867, artifact SHA-256 `21f9eb8d…` matches the API digest, three install rounds pass (`docs/core-acceptance.md`). The `v1.0.0` tag build and its three regression rounds are recorded in Phase 8.

## Phase 8 — Release

- Tag `v1.0.0`; release notes from `CHANGELOG.md`; assets in GitHub Releases, not the repository.
- Three complete regression rounds on the published package.
- Formal delivery and freeze.

Done: tag `v1.0.0` on `3e33f58`; Release run 47786006146 published
`joplin-v1.0.0.acde.tar.gz` (SHA-256 `cd0418ba…`) and `SHA256SUMS`; three
regression rounds on that asset pass (`docs/core-acceptance.md`).

## Phase 9 — Documentation audit and freeze

Scope: delivery compliance only. No code, build, tag, or Release change.

- Read the official Star Hunter rules, participant guide, and README template; do not treat this repository's `AGENTS.md` as official text.
- Rewrite `README.md` to the official section order and cover the evidence the judges need.
- Audit every component in the released archive: license text, attribution, source availability, distribution duty.
- Check evidence consistency across README, CHANGELOG, acceptance docs, Release, CI artifact, and commit ids; never mark an unrun or skipped test as pass.
- Add one fresh-profile run of the release package with two core-feature passes and six Actions.

Done: README, `THIRD_PARTY_NOTICES.md`, `docs/license-audit.md`,
`docs/core-acceptance.md`, and `docs/final-acceptance.md` updated by a docs-only
PR; fresh-profile run passes on 2026-12-07. The freeze point is the `main` CI
run for that PR's merge commit.

## Workstreams

| Worktree | Branch | Owns | Status |
| --- | --- | --- | --- |
| `joplin-engine-audit` | `feat/engine-audit` | `engine/`, `tests/engine/`, `docs/engine.md` | merged 2026-12-07: `audit.*` and the search title fix; 26 tests pass on `acam-lab` |
| `joplin-backend-audit` | `feat/backend-audit` | `src/backend/`, `tests/backend/`, `docs/backend.md` | merged 2026-12-07: `/api/audit/*`; 45 tests pass on `acam-lab` |
| `joplin-page-audit` | `feat/page-audit` | `index.html`, `src/frontend/`, `src/i18n.js`, `src/locales/`, `e2e/`, `docs/page.md` | merged 2026-12-07: Health view and Action refresh; 9 e2e pass on `acam-lab` |
| coordinator | `feat/joplin-bootstrap` | docs, config, CI, VM acceptance, integration | merged 2026-12-07 as `3e33f58`; tagged `v1.0.0` |

Rules: one owner per path; no cross-worktree edits; contracts change only through the coordinator.

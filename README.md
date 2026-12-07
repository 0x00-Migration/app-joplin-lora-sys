# Joplin for Dopame OS

A Dopame OS app that runs the upstream Joplin engine locally. The app is a Bun backend plus a web page; the backend owns one headless Node process that loads `@joplin/lib` and writes the Joplin profile.

Status: in development. The engine starts in the real Dopame OS guest and creates a real Joplin database. The full operation set is being fixed and tested; see `docs/evidence/phase1-guest-engine.md` for what works and what does not.

## Architecture

```
page (index.html + src/frontend)  --fetch /api-->  server.ts (Bun)
                                                        |
                                                  stdio NDJSON
                                                        |
                                          engine/host.cjs (Node 22 + @joplin/lib)
                                                        |
                                             profile (database.sqlite, resources/)
```

- `engine/host.cjs` is the only writer of the Joplin profile. It is a long-lived child process.
- The engine has no listening port. The backend serializes requests to it.
- Data lives in `ACDE_APP_DATA`: the profile is `ACDE_APP_DATA/profile`, exports are `ACDE_APP_DATA/exports`.
- The page never reads SQLite and never receives absolute paths.
- Contracts are in `docs/architecture.md`.

## Requirements

- Dopame OS Linux x86_64, or a Linux x86_64 machine for development.
- Bun 1.4.5 for the backend and tests.
- acdev 1.2.3 to check, build, and test the app.
- The engine runtime is fetched, not committed: Node.js 22.23.4 and `joplin@3.7.1`.

## Build and run

```bash
bun install
scripts/fetch-runtime.sh     # Linux x86_64 only; downloads and verifies the runtime
acdev check --platform linux
acdev dev
```

Build a package with `acdev build`; the result is `.acde/`. The package includes the engine runtime because `acde.config.jsonc` lists `backend.files: ["engine"]`.

## Test

```bash
scripts/engine-smoke.sh      # real engine: init, CRUD, tags, attachment, search, export
node --test 'tests/engine/*.test.mjs'  # engine protocol tests
bun test tests/backend        # HTTP API tests
acdev test --workers 1       # page E2E (one worker; see docs/page.md)
```

The desktop checks run on a Linux host with KVM and acdev 1.2.3. They install the built package in the Dopame OS guest and drive the real app. They are not faked or replaced by API calls.

## Actions

The app declares six Actions for the system assistant: `create_notebook`, `create_note`, `update_note`, `tag_note`, `attach_image`, and `search_notes`. Each one uses real Joplin data ids and validates its input; see `acde.config.jsonc`.

## Privacy

The app makes no network request of its own. There is no account, telemetry, or sync. The engine talks only to the local profile.

## Upstream and licenses

- Upstream: https://github.com/laurent22/joplin at `v3.7.24` (`20301fdae662c52eae22ba6b2f008e83a00fd5bf`).
- The engine packages are AGPL-3.0-or-later; this repository is AGPL-3.0-or-later. See `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `docs/licenses/`.
- Migration enrollment: https://github.com/0x00-Migration/enroll/issues/305
- Project plan: `docs/project-plan.md`; upstream audit: `docs/migration-audit.md`.

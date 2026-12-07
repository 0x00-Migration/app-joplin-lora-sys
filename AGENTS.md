# AGENTS.md

## Project

- Migration project: Joplin
- App id: `joplin`
- Tier: B
- Target: Dopame OS Linux x86_64
- Target score: 65 / 65 under the current official rubric
- Migration repo: https://github.com/0x00-Migration/app-joplin-lora-sys
- Enrollment: https://github.com/0x00-Migration/enroll/issues/305
- Upstream: https://github.com/laurent22/joplin

The only goal is the official migration, core features, every scored extra, and formal delivery. Do not turn this into a separate product.

## Upstream pin

- Reference release: Joplin `v3.7.24`
- Reference commit: `20301fdae662c52eae22ba6b2f008e83a00fd5bf`
- Engine packages: `joplin@3.7.1` (CLI) with `@joplin/lib@3.7.x`, installed into the bundled runtime by `scripts/fetch-runtime.sh`.
- Runtime: Node.js `22.23.4` Linux x64.

Changing a pin requires a recorded reason in `docs/migration-audit.md`.

## Architecture

A Dopame app (web page) with a Bun backend and a local Joplin engine process.

```
page (index.html + src/frontend)  --fetch /api-->  server.ts (Bun)
                                                        |
                                                 stdio NDJSON
                                                        |
                                          engine/host.cjs (Node 22 + @joplin/lib)
                                                        |
                                             profile (database.sqlite, resources/)
```

- `engine/host.cjs` initializes `@joplin/lib` headlessly through `BaseApplication`. It is the only writer of the profile.
- The backend spawns exactly one host process and serializes requests to it. No listening port belongs to the engine.
- The page never reads the SQLite database directly and never sees absolute paths.
- App data lives under `ACDE_APP_DATA`; the Joplin profile is `ACDE_APP_DATA/profile`.
- Contracts: `docs/architecture.md`. Do not change a contract without updating that file first.

## Boundaries

- Do not modify the frozen yt-dlp or ExifTool repositories.
- Do not add telemetry, accounts, cloud sync, or network calls that are not required by Joplin itself.
- Do not commit `engine/runtime/`, `.data/`, profiles, databases, attachments, or secrets.
- Do not fabricate test results, screenshots, hashes, or install evidence.

## Build and test

Local macOS and Linux development:

```bash
bun install
bun run check          # acdev config check
bun run dev            # local runtime; engine runtime must exist
```

Linux x64 only (CI and the client machine):

```bash
scripts/fetch-runtime.sh     # Node + Joplin engine into engine/runtime/
scripts/engine-smoke.sh      # headless host smoke test
bun run build                # acdev build
```

Engine smoke test and full E2E run on `acam-lab` (Linux x86_64, KVM):

```bash
ssh acam-lab 'cd <worktree> && scripts/fetch-runtime.sh && scripts/engine-smoke.sh'
```

## Evidence rules

- `docs/migration-audit.md`, `docs/core-acceptance.md`, and `docs/final-acceptance.md` report only commands that were run and their real results.
- Every UI or desktop change carries before/after screenshots in its PR. Motion or automated interaction changes also carry a short recording.
- A failed check stays in the document with its output. Never rewrite a failure into a pass.

## Working agreements

- File ownership is declared per task. Do not edit files outside your ownership without asking the coordinator.
- Prefer the existing acdev guide at `.claude/skills/acdev/`.
- Comments explain why, not what.

# Final acceptance — Joplin for Dopame OS

Date: 2026-12-07
Target: tier B, 65 / 65 under the official rubric.
Delivery state: delivered. PR #1 merged as `3e33f58`, tagged `v1.0.0`, and the
`Release` workflow published the package; the released asset was installed in
three regression rounds on 2026-12-07. Nothing in this document was written
before it was run.

## Score map

| Area | Points | State | Evidence |
| --- | --- | --- | --- |
| Base migration: upstream engine on Dopame OS, real database, attachments | 20 | done | `docs/evidence/phase1-guest-engine.md`: engine 3.7.1 in the guest, full Joplin schema, resource upload and read-back, JEX export, Chinese search, restart, stale-lock takeover |
| Butler semantic operations for the four core features | 10 | done | `docs/evidence/semantic-e2e-guest.md`: 4/4 guest tests pass twice; refs and outputs recorded |
| Butler Actions, at least four core capabilities | 15 | done | `docs/evidence/actions-guest.md`: six actions with real ids; live refresh checked in the same record and again in round 3 below |
| Four audited new features | 20 | done | `docs/new-features-plan.md`: link health, attachment integrity, tag usage, duplicate detection; engine `audit.*` operations, backend tests, and the Health panel |
| Total | 65 | | |

## Mandatory delivery checks

| Check | State | Evidence |
| --- | --- | --- |
| Reproducible CI | pass | Runs [47766371867](https://github.com/0x00-Migration/app-joplin-lora-sys/actions/runs/47766371867) and 47777487924 on `check.yml`, both success |
| Artifact integrity | pass | `docs/core-acceptance.md`: 117,089,149 bytes, SHA-256 `21f9eb8d…` matches the artifact API digest |
| Three-round install acceptance | pass | `docs/core-acceptance.md`: fresh install, close/reopen, reinstall; profile ids match UI and Action output |
| Release workflow | pass | Run [47786006146](https://github.com/0x00-Migration/app-joplin-lora-sys/actions/runs/47786006146) on `v1.0.0`, success; release assets `joplin-v1.0.0.acde.tar.gz` and `SHA256SUMS` published |
| Published-package regression | pass | `docs/core-acceptance.md`: asset 104,984,729 bytes, SHA-256 `cd0418ba…` matches the release record; three install rounds on the released package keep the profile |

## Test totals on the delivered code

- Backend: `45 pass, 0 fail, 195 expect() calls` (`docs/backend.md`, run on
  `acam-lab` on 2026-12-07).
- Page E2E: `9 tests in 3 files: 9 passed, 0 failed, 4 not run` with
  `acdev test e2e --timeout 180000 --workers 1` (`docs/page.md`).
- Guest semantics: `4 pass, 0 fail`, twice (`docs/evidence/semantic-e2e-guest.md`).
- Engine smoke: `scripts/engine-smoke.sh` green in the same CI runs.

## What is not proven

- The native folder picker and the export dialog need a real GTK click; the
  AT-SPI tree does not expose them, so they are verified by hand and not by an
  automated test.
- Delete and failure paths for notebooks, notes, tags, and resources were not
  exercised in the guest.
- The published-package regression reused the profile from the CI-artifact
  rounds; it proves an upgrade path, not a fresh install of the release asset.

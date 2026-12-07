# Final acceptance — Joplin for Dopame OS

Date: 2026-12-07
Target: tier B, self-assessed 65 / 65 under the official rubric. The final score
comes from judge review.
Delivery state: `v1.0.0` released and frozen. PR #1 merged as `3e33f58`, tagged
`v1.0.0`, and the `Release` workflow published the package. The released asset
was installed in three regression rounds, then once on an empty app-data
directory with two full core-feature passes. This documentation audit changes
no code, no tag, and no Release.

## Score map

| Area | Points | State | Evidence |
| --- | --- | --- | --- |
| Base migration: upstream engine on Dopame OS, real database, attachments | 20 | done | `docs/evidence/phase1-guest-engine.md`: engine 3.7.1 in the guest, full Joplin schema, resource upload and read-back, JEX export, Chinese search, restart, stale-lock takeover |
| Butler semantic operations for the four core features | 10 | done | `docs/evidence/semantic-e2e-guest.md`: 4/4 guest tests pass twice; refs and outputs recorded |
| Butler Actions, at least four core capabilities | 15 | done | `docs/evidence/actions-guest.md`: six actions with real ids; live refresh re-verified on the release package on 2026-12-07 (`docs/core-acceptance.md`) |
| Four audited new features | 20 | done | `docs/new-features-plan.md`: link health, attachment integrity, tag usage, duplicate detection; engine `audit.*` operations, backend tests, and the Health panel; healthy-state panel counts recorded on the release package |
| Total | 65 | | Self-assessment; judge review pending |

## Mandatory delivery checks

| Check | State | Evidence |
| --- | --- | --- |
| Reproducible CI | pass | Audit merge run [47802190825](https://github.com/0x00-Migration/app-joplin-lora-sys/actions/runs/47802190825) on `check.yml`, commit `6875040`, success; earlier runs 47787726088, 47766371867, and 47777487924 also success |
| Artifact integrity | pass | `docs/core-acceptance.md`: 117,089,149 bytes, SHA-256 `21f9eb8d…` matches the artifact API digest; the artifact for commit `6875040` is `package-687504044a0210164d98269942ec94aaf68dfbf9`, 117,089,149 bytes, expires 2027-01-06 |
| Three-round install acceptance | pass | `docs/core-acceptance.md`: fresh install, close/reopen, reinstall; profile ids match UI and Action output |
| Release workflow | pass | Run [47786006146](https://github.com/0x00-Migration/app-joplin-lora-sys/actions/runs/47786006146) on `v1.0.0`, success; release assets `joplin-v1.0.0.acde.tar.gz` (104,984,729 bytes, SHA-256 `cd0418ba…`) and `SHA256SUMS` published |
| Published-package regression | pass | `docs/core-acceptance.md`: three install rounds on the released package keep the profile |
| Fresh-profile acceptance | pass | `docs/core-acceptance.md` “Fresh profile, release package”: empty app-data directory, release asset, two passes of all four core features, restart, and six Actions |
| Documentation audit | pass | README rewritten to the official template; notices corrected; `docs/license-audit.md` added; live-refresh claim backed by a recorded release-package run |

## Test totals on the delivered code

- Backend: `45 pass, 0 fail, 195 expect() calls` (`docs/backend.md`, run on
  `acam-lab` on 2026-12-07).
- Page E2E: `9 tests in 3 files: 9 passed, 0 failed, 4 not run` with
  `acdev test e2e --timeout 180000 --workers 1` (`docs/page.md`).
- Guest semantics: `4 pass, 0 fail`, twice (`docs/evidence/semantic-e2e-guest.md`).
- Engine smoke: `scripts/engine-smoke.sh` green in the same CI runs.

## What is not proven

- The real Butler natural-language call and its approval prompt were not
  available in this environment. The six declarations were driven through
  `acdev action`, which returns local debug output.
- The `添加附件` button opens a GTK file picker that exposes no AT-SPI nodes.
  The attachment feature was verified by dragging the image into the window;
  the picker itself was not driven.
- A Chinese attachment file name passed through `acdev drop` appeared as
  mojibake. The file opened; the cause is not identified.
- Delete and failure paths for notebooks, notes, tags, and resources were not
  exercised in the guest.
- The four new features are verified in the healthy state. Fault injection for
  a broken internal link, a missing resource, and a duplicate pair was not run
  in the guest.
- The release package contains no AGPL text, 113 installed packages declare a
  license without shipping its text, and four real packages have neither
  (`node-bitmap`, `tkwidgets`, `format`, `querystring`). See
  `docs/license-audit.md`. Closing this needs a new build and Release.
- Evidence screenshots are temporary R2 objects with a 90-day life. The
  commands in `docs/core-acceptance.md` regenerate the same evidence.
- The score is a self-assessment. Only judge review decides the award.

## Documentation audit

The audit read the official Star Hunter rules and README template, then checked
the repository against them. It changed documentation only:

- `README.md`: official sections, install steps, four core features with
  expected results, four new features, six Butler functions with parameters and
  real call output, AI tools, evidence, known limits, delivery state.
- `THIRD_PARTY_NOTICES.md`: corrected claims about the About view, Node
  `LICENSE-BlueOak`, sharp variants, and license pruning; added the dependency
  counts.
- `docs/license-audit.md`: new; records the scan of the released archive.
- `docs/core-acceptance.md`: new fresh-profile section and the honest gaps.
- `docs/final-acceptance.md`: this file.

The release package contains only `backend/`, `web/`, and `package.json`. The
README, notices, and `docs/` are not build inputs, so this audit cannot change
the installed files. The post-merge CI run on `main` is the freeze point.

The artifact for the pre-audit commit `f085224` and the artifact for the audit
merge `6875040` have the same 19,570 entries with the same names, CRC-32 values,
and sizes. Their central-directory manifest SHA-256 is
`5599009479f7477f083ae32edddc87d51272207eece304c8d58b432abc184f0c`, and both
archives are 117,089,149 bytes. Names, CRC-32 values, and sizes match for every
entry, so the documentation change did not alter the packaged files.

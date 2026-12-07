# Upstream audit

Date: 2026-12-07. Every command below was run on `acam-lab` (Linux x86_64) or read from the repository at the pinned commit.

## Pin

| Item | Value |
| --- | --- |
| Reference release | Joplin `v3.7.24` |
| Reference commit | `20301fdae662c52eae22ba6b2f008e83a00fd5bf` |
| CLI package | `joplin@3.7.1` |
| Resolved libraries | `@joplin/lib@3.7.4`, `@joplin/renderer@3.7.4`, `@joplin/utils@3.7.4` |
| Node.js | `22.23.4`, linux-x64 |

The tag resolves to the pinned commit:

```console
$ gh api repos/laurent22/joplin/commits/v3.7.24 --jq .sha
20301fdae662c52eae22ba6b2f008e83a00fd5bf
$ gh api repos/laurent22/joplin/git/ref/tags/v3.7.24 --jq '.object.type + " " + .object.sha'
commit 20301fdae662c52eae22ba6b2f008e83a00fd5bf
```

No pin change has been made. A later pin change needs a recorded reason here.

## Route decision

The project tested the three routes in section 7 of the task requirements on the Linux host.

| Route | Result |
| --- | --- |
| A: Joplin CLI per command | Works. Each command starts a new process and opens the profile. Measured 0.5–1.2 s for notebook and note creation. Output is terminal-oriented; there is no stable JSON contract for every operation. |
| B: `@joplin/lib` in a long-lived child process | Works. `BaseApplication` starts in 0.45 s, then notebook, note, tag, resource, search, and export operations answer over stdio. |
| C: Joplin Data API | Rejected. It needs the Clipper service, an enabled listener, and a token. The app must not expose a port. |

The project uses route B: one Node 22 child process runs `engine/host.cjs`, which loads `@joplin/lib` headlessly. The Bun backend speaks NDJSON to that process over stdio and is the only client. The page never sees the profile or the database file path.

## Initialization order

`engine/host.cjs` performs this order, which the spike proved necessary:

1. `Setting.setConstant` for `appId` and `appType`.
2. `shimInitCli` with `keytar: null` and the bundled SQLite driver.
3. `Logger.initializeGlobalLogger` and `initLib`.
4. `BaseItem.loadClass` for Note, Folder, Resource, Tag, NoteTag, MasterKey, and Revision.
5. fsDriver assignment for Logger, Resource, EncryptionService, and FileApiDriverLocal.
6. `new BaseApplication().start([...])` with the profile and log level.

Without step 4 the models fail with `Class has not been loaded: Folder`. Without step 5 resource reads fail.

## Runtime contents

`scripts/fetch-runtime.sh` downloads the official Node archive, verifies its SHA-256 against `SHASUMS256.txt`, and installs `joplin@3.7.1` with npm. Measured on 2026-12-07:

```console
$ du -sh engine/runtime
399M    engine/runtime
$ du -sh engine/runtime/node engine/runtime/app
203M    engine/runtime/node
196M    engine/runtime/app
```

The lockfile has 719 package entries. The installed tree contains three native modules:

```
node_modules/@img/sharp-linux-x64/lib/sharp-linux-x64.node
node_modules/keytar/build/Release/keytar.node
node_modules/sqlite3/lib/binding/napi-v6-linux-glibc-x64/node_sqlite3.node
```

- `sqlite3@5.1.6` uses N-API v6, so it does not depend on the Node ABI version.
- `sharp@0.34.5` and `keytar@7.9.0` ship prebuilt linux-x64 binaries.
- The host passes `keytar: null`; the engine does not use the system keyring.
- The SQLite build supports FTS4. Joplin creates `notes_fts` and `items_fts` as `fts4` virtual tables.

## Guest compatibility

The built package was installed and run in the Dopame OS guest under KVM:

| Item | Value |
| --- | --- |
| OS | Dopame (`ID=cachyos`) |
| Kernel | `7.3.5-1-ackernel` |
| glibc | 2.44 |
| User | `tester` (uid 1001) |
| acdevd | 0.5.0, active |

The bundled Node started, loaded Joplin 3.7.1, initialized an empty profile, and created a real `database.sqlite` with the full schema. See `docs/evidence/phase1-guest-engine.md` for the output, the defect found, and what is not yet proven.

## Licenses

- Joplin and its `@joplin/*` libraries: AGPL-3.0-or-later, copyright Laurent Cozic. The upstream notice is at `docs/licenses/joplin-LICENSE.txt`.
- This repository: AGPL-3.0-or-later. The full text is in `LICENSE`.
- The distributed dependency licenses and source locations are listed in `THIRD_PARTY_NOTICES.md`.

The app does not use the Joplin name or logo as its icon. The icon is the system icon `accessories-text-editor`.

## Open issues

- The engine host stops answering after `resources.add` on the bootstrap commit. The engine worktree is fixing this; the failure is recorded in the evidence file.
- `stats` throws instead of returning an error object.
- The runtime carries the Joplin CLI terminal UI dependencies (`terminal-kit`, `node-bitmap`). `node-bitmap` declares no license. The app does not load them. Pruning is under test; it will only land if the host still passes every engine test.

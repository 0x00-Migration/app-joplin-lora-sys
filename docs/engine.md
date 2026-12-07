# Engine host

`engine/host.cjs` runs `@joplin/lib` headlessly for the Dopame app. The backend
spawns one host process and sends newline-delimited JSON on stdio. The host is
the only writer of the profile. It opens no listening port.

The wire contract is in `docs/architecture.md`. This file records the engine
internals that the contract does not describe.

## Startup

`init` starts `BaseApplication` with `--profile <profileDir> --log-level error`.
The profile directory must be absolute. The runtime is the pinned Node.js and
`joplin@3.7.1` tree under `engine/runtime/`; `scripts/fetch-runtime.sh` builds it.

The host sets `console.log` and `console.info` to stderr before it loads any
Joplin module. Stdout carries protocol frames only.

## Profile lock

The host creates `<profileDir>/.app-engine.lock` with `O_EXCL` and writes
`{pid, startedAt}`. A second host on the same profile answers `ECONFLICT`.

On startup the host reads an existing lock. If the pid is alive, it fails with
`ECONFLICT`. If the pid is dead, the host removes the lock and continues, so a
`SIGKILL` does not require manual cleanup. `releaseLock` removes the file only
when it still belongs to this process.

## Request handling

Requests are serialized through one promise queue. Every handler error becomes
an error frame with a code from `EINVAL`, `ENOENT`, `ECONFLICT`, `EIO`, or
`EUNSUPPORTED`; an operation never crashes the host. Unknown operations return
`EUNSUPPORTED`.

`shutdown` closes the database and releases the lock. The process exits after
the response frame is written.

## Search

Search uses the upstream `SearchEngine`, not SQL `LIKE`:

1. `await SearchEngine.instance().syncTables()`
2. `await SearchEngine.instance().search(query, { appendWildCards: true })`

`syncTables()` indexes pending note changes first. `scheduleSyncTables` waits 10
seconds, so a note that is edited and then searched would be missed; the host
must call `syncTables()` directly.

`SearchEngine.determineSearchType_` selects the search path. Queries in Chinese,
Japanese, Korean, and Thai use the nonlatin (basic) path automatically. Joplin
creates FTS4 tables (`notes_fts`), not FTS5.

Search results carry `id`, `title`, `parent_id`, `user_updated_time`, `is_todo`,
and `todo_completed`; they do not carry `body`. The host loads the body for the
current page and trims it to a short excerpt around the match before it answers.
The result is `{items, total}`; `items` use the `notes.list` shape plus
`excerpt`.

## Attachments

`resources.add` accepts `base64` or a local `filePath`. The limit is 32 MiB.
The host writes base64 data to a temporary file, passes the user-facing name as
the resource title, and removes the temporary file. The title is stored as the
client's `fileName`, so it survives a restart; it never contains the temporary
file prefix. The note body receives the Joplin resource markup.

`resources.file` returns the absolute blob path. `resources.delete` removes the
metadata and the blob.

## Export

`export.jex` writes `JoplinExport-<timestamp>.jex` inside `targetDir` and
returns `{file, size}`. Joplin's JEX exporter treats its path as a file, so the
host creates the directory and builds the file name.

The optional `notebookId` restricts the export to that notebook and its child
notebooks. Without it, the host exports the whole profile. The host passes the
id as `sourceFolderIds`, which the upstream exporter expands recursively.

## Runtime fetch

`scripts/fetch-runtime.sh` installs the runtime on Linux x86_64:

- It verifies the pinned Node.js archive checksum.
- It uses `npm ci` when `scripts/runtime-package-lock.json` exists, otherwise
  `npm install`.
- It starts the real host on a temporary profile before pruning.
- It prunes documentation, source maps, TypeScript sources, and test fixtures.
- It starts the host again after pruning.

The runtime stays out of git.

## Tests

Linux x86_64, after `scripts/fetch-runtime.sh`:

```bash
node --test tests/engine/
scripts/engine-smoke.sh
```

`tests/engine/host.test.mjs` covers init, notebooks, notes, search (including a
Chinese query and an edit-then-search case), tags, resources, export (whole
profile and one notebook), stats, `ECONFLICT` for a second host, stale-lock
recovery after `SIGKILL`, and a restart that reads the stored resource title
back from `database.sqlite`.
`scripts/engine-smoke.mjs` runs every operation end to end and prints each
stage on stderr. On a failed or timed-out call it kills the host with `SIGKILL`
and reports the failing stage and the last completed stage, so the smoke test
always finishes within 90 seconds.

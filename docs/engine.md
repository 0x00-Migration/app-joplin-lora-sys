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

The same package was run in the Dopame OS guest (Node 22.23.4). The check
created a note titled `Mixed Case Title`, searched for `Mixed`, ran the FTS
sync path a second time, and searched again; both searches returned the title
unchanged:

```json
{
  "guest": true,
  "nodeVersion": "v22.23.4",
  "platform": "linux",
  "arch": "x64",
  "appVersion": "3.7.1",
  "createdTitle": "Mixed Case Title",
  "firstSearchTitle": "Mixed Case Title",
  "secondSearchTitle": "Mixed Case Title",
  "ok": true,
  "stderr": ""
}
```

Search results carry `id`, `title`, `parent_id`, `user_updated_time`, `is_todo`,
and `todo_completed`; they do not carry `body`. The FTS row normalizes its
title to lowercase, so the host loads `title`, `parent_id`, the todo fields,
the timestamps, and `body` from `notes` for the current page and maps the
response from those rows. It falls back to the search row only for an id the
note query does not return. The body is trimmed to a short excerpt around the
match before the host answers. The result is `{items, total}`; `items` use the
`notes.list` shape plus `excerpt`.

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

## Audit reports

`audit.links`, `audit.attachments`, `audit.tags`, and `audit.duplicates` are
read-only reports. They issue SQL `SELECT`s and `stat` the profile; they save no
model, write no file, and return no filesystem path. A report is computed from
the profile the host already owns, with no network call.

### Link resolution

`audit.links` scans every live note body (`notes.deleted_time = 0`) and extracts
each `:/<id>` and `joplin://<id>` occurrence, where `<id>` is exactly 32
lowercase hex characters. A trailing hex character rejects a longer id, and the
`joplin://` form is consumed before the `:/` form so one link is one occurrence.

The pinned schema has no `items` table, so the host resolves an id against the
two live tables that `items` would have covered: `notes` (type 1, live rows
only) and `resources` (type 4). Resources are deleted permanently, so every
resource row is live. An id found in either table is valid and is not reported.
An unresolved id is `missing`; `targetType` is `resource` when the occurrence
sits inside an image embed (`![alt](:/id)`), otherwise `note`. The same target
referenced twice by one note produces one entry per occurrence. `total` is the
number of broken entries and `checkedNotes` is the number of scanned notes.
External `http(s)` links are not audit input and are never fetched.

### Attachment files

Joplin stores a plain resource blob as `<profileDir>/resources/<id>` or
`<id>.<file_extension>`; an encrypted blob is `<id>.crypted`. The host treats a
resource as present when any file for its id exists, prefers the exact `<id>` or
`<id>.<file_extension>` name for the size check, and does not compare the size
of a `.crypted` blob. A missing blob is `missing_file`. A plain blob whose byte
size differs from `resources.size` (when `size > 0`) is `size_mismatch`. Only
one problem is reported per resource, and `missing_file` wins.

A file in `resources/` whose name is `<id>`, `<id>.<extension>`, or
`<id>.crypted`, and whose id has no live resource row, is `orphan_file`; the
item's `id` is the file name and its `title` is empty. `resources` is the number
of live resource rows.

### Tags and duplicates

`audit.tags` lists every tag, sorted by `title` then `id`. `noteCount` joins
through `note_tags` to live notes only; `unused` counts tags with a zero count,
and `untagged` counts live notes with no `note_tags` row.

`audit.duplicates` groups live, non-conflict notes (`deleted_time = 0`,
`is_conflict = 0`). It normalizes `title + "\n" + body`, trims, collapses every
whitespace run to one space, and lowercases, then hashes the result with
SHA-256 hex. A group has at least two notes; notes inside a group are sorted by
id and groups by hash. `duplicateNotes` counts the notes in groups and `total`
counts the groups. The report never merges or edits a note.

### Guest verification

The package was built with `acdev build`, pushed into the running Dopame OS
guest on `acam-lab`, and installed over the package the guest already used:
`/home/tester/.local/share/acde/packages/app-joplin-lora-sys` is a symlink to
`/tmp/joplin-release`, and this guest has no `packages/joplin` directory. The
probe ran as `tester` with the bundled Node 22.23.4, created a notebook, two
identical notes, one PNG resource, and one tag, then called the four
operations. Raw output:

```json
{
  "guest": true,
  "nodeVersion": "v22.23.4",
  "platform": "linux",
  "arch": "x64",
  "appVersion": "3.7.1",
  "links": {
    "checkedNotes": 2,
    "broken": [
      {
        "noteId": "1b5f13560d7c463dbb874d5685a53f80",
        "title": "Audit note",
        "targetId": "ffffffffffffffffffffffffffffffff",
        "targetType": "resource",
        "reason": "missing"
      },
      {
        "noteId": "1b5f13560d7c463dbb874d5685a53f80",
        "title": "Audit note",
        "targetId": "00000000000000000000000000000000",
        "targetType": "note",
        "reason": "missing"
      },
      {
        "noteId": "bb5b43857adf4723a3b0a29768d61d65",
        "title": "Audit note",
        "targetId": "ffffffffffffffffffffffffffffffff",
        "targetType": "resource",
        "reason": "missing"
      },
      {
        "noteId": "bb5b43857adf4723a3b0a29768d61d65",
        "title": "Audit note",
        "targetId": "00000000000000000000000000000000",
        "targetType": "note",
        "reason": "missing"
      }
    ],
    "total": 4
  },
  "attachments": {
    "resources": 1,
    "missing": 0,
    "mismatched": 0,
    "orphaned": 0,
    "items": []
  },
  "tags": {
    "tags": [
      {
        "id": "7a0ffa3563bf427eb0b4ba3c3d8ec1b1",
        "title": "audit",
        "noteCount": 1
      }
    ],
    "untagged": 1,
    "unused": 0
  },
  "duplicates": {
    "groups": [
      {
        "hash": "56e25dd17bfb07a716d07b6e1409c7a490466b7d291844d7d9b7c1741c388132",
        "noteIds": [
          "1b5f13560d7c463dbb874d5685a53f80",
          "bb5b43857adf4723a3b0a29768d61d65"
        ],
        "titles": [
          "Audit note",
          "Audit note"
        ]
      }
    ],
    "duplicateNotes": 2,
    "total": 1
  },
  "ok": true,
  "stderr": "",
  "protocolErrors": []
}
```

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
node --test tests/engine/host.test.mjs
scripts/engine-smoke.sh
```

Node 22 rejects a directory argument to `--test`, so the test file is named
directly.

`tests/engine/host.test.mjs` covers init, notebooks, notes, search (including a
Chinese query, an edit-then-search case, and a title-case check after the FTS
sync runs again), tags, resources, export (whole
profile and one notebook), stats, `ECONFLICT` for a second host, stale-lock
recovery after `SIGKILL`, and a restart that reads the stored resource title
back from `database.sqlite`. It also covers the four audit reports: broken note
and resource links, missing/mismatched/orphan attachment files, tag usage and
untagged notes, duplicate grouping, an unchanged profile across all four calls,
and the absence of absolute paths in every result.
`scripts/engine-smoke.mjs` runs every operation end to end and prints each
stage on stderr. On a failed or timed-out call it kills the host with `SIGKILL`
and reports the failing stage and the last completed stage, so the smoke test
always finishes within 90 seconds.

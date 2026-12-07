# Backend HTTP API

`server.ts` is a Bun HTTP server in front of one headless Joplin engine process.
`docs/architecture.md` is the contract; this document describes how the backend
implements it, the limits it enforces, and the engine quirks it compensates for.

## Responses

JSON responses always use one of these envelopes:

```json
{ "ok": true, "data": { } }
{ "ok": false, "error": { "code": "EINVAL", "message": "title is required" } }
```

Binary routes (`GET /api/resources/:id`, `GET /api/export/:file`) return the
bytes with their own `content-type` and `content-disposition` headers.

## Routes

| Method | Path | Request | `data` |
| --- | --- | --- | --- |
| GET | `/api/health` | — | `{engine:{state,version,error?},stats?}` |
| GET | `/api/notebooks` | — | `[{id,title,parentId,noteCount}]` |
| POST | `/api/notebooks` | `{title,parentId?}` | `{id,title,parentId}` |
| PATCH | `/api/notebooks/:id` | `{title?,parentId?}` | `{id,title,parentId}` |
| DELETE | `/api/notebooks/:id` | — | `{deleted:true}` |
| GET | `/api/notes` | `?notebookId&query&limit&offset` | `{items,total}` |
| POST | `/api/notes` | `{notebookId,title?,body?,isTodo?}` | `{id}` |
| GET | `/api/notes/:id` | — | `{id,title,body,notebookId,isTodo,todoCompleted,createdTime,updatedTime,tags,resources}` |
| PATCH | `/api/notes/:id` | `{title?,body?,isTodo?,todoCompleted?,notebookId?}` | `{id}` |
| DELETE | `/api/notes/:id` | `?permanent=1` | `{deleted:true}` |
| GET | `/api/tags` | — | `[{id,title,noteCount}]` |
| POST | `/api/notes/:id/tags` | `{title}` | `{id,title}` |
| DELETE | `/api/notes/:id/tags/:tagId` | — | `{removed:true}` |
| POST | `/api/notes/:id/resources` | raw bytes; `content-type`, `x-file-name` (percent-encoded UTF-8) | `{id,title,mime,size}` |
| GET | `/api/resources/:id` | — | raw bytes |
| DELETE | `/api/resources/:id` | — | `{deleted:true}` |
| POST | `/api/export` | `{format:"jex",notebookId?}` | `{file,size}` |
| GET | `/api/export/:file` | — | raw bytes |
| GET | `/api/stats` | — | `{notebooks,notes,tags,resources,dbBytes}` |
| GET | `/api/audit/links` | — | `{checkedNotes,broken,total}` |
| GET | `/api/audit/attachments` | — | `{resources,missing,mismatched,orphaned,items}` |
| GET | `/api/audit/tags` | — | `{tags,untagged,unused}` |
| GET | `/api/audit/duplicates` | — | `{groups,duplicateNotes,total}` |

`GET /api/export/:file` and the optional `notebookId` in `POST /api/export`
are additions on top of the table in `docs/architecture.md`. They are required
to keep absolute export paths out of the page: the export response carries a
bare file name, and the page downloads it from this route. The coordinator
should fold both into the contract.

## Limits and validation

- JSON bodies: 6 MiB. A larger declared `content-length` is rejected before the
  body is buffered; a larger streamed body is rejected while it is read.
- Uploads: 32 MiB, checked the same way. The bytes are sent to the engine as
  base64.
- Upload MIME allowlist: `image/*`, `audio/*`, `video/*`, `text/plain`,
  `text/markdown`, `text/x-markdown`, `application/pdf`, `application/zip`,
  `application/x-zip-compressed`. Parameters such as `; charset=utf-8` are
  ignored. Anything else is `EINVAL`.
- Uploads require a non-empty `x-file-name` (at most 255 characters after
  decoding). The name is percent-encoded UTF-8 because headers are Latin-1; a
  value that does not decode is `EINVAL`. Only its basename is used.
- `limit` and `offset` must be integers (`limit >= 1`, `offset >= 0`).
- Unknown JSON fields are ignored. Wrong JSON types are `EINVAL`.

## Error mapping

| Situation | Status | `error.code` |
| --- | --- | --- |
| Validation failure, malformed JSON, body over a cap | 400 | `EINVAL` |
| Unknown resource or note id from the engine | 404 | `ENOENT` |
| Profile already locked | 409 | `ECONFLICT` |
| Notebook title already used under the same parent | 409 | `ECONFLICT` |
| Unknown route | 404 | `ENOENT` |
| Known path, unsupported method | 405 | `EUNSUPPORTED` |
| Any other engine failure, including timeouts | 500 | engine code or `EIO` |

A 405 response carries an `Allow` header with the supported methods.

## Files and paths

- The page never receives an absolute filesystem path.
- `GET /api/notes/:id` removes the internal `file` field from every resource.
- `POST /api/export` returns `{file, size}` where `file` is the basename of the
  archive inside `ACDE_APP_DATA/exports`.
- `GET /api/export/:file` accepts a basename ending in `.jex` only; names with
  separators, `..`, or a leading dot are 404. The file is read from
  `ACDE_APP_DATA/exports`.
- `GET /api/resources/:id` streams the blob by id with `nosniff` and an inline
  `content-disposition`.
- Engine error messages are scrubbed of the app data directory, the engine root,
  and the working directory before they reach the page.

## Audit reports

The four `GET /api/audit/*` routes call the matching read-only engine operation
with `{}` and return its result unchanged. There is no caching and no
reshaping: `docs/architecture.md` defines each result shape and
`docs/new-features-plan.md` defines what each report means. The reports contain
no filesystem paths. An engine failure maps through the same error table as
every other route, so a host that does not implement an operation answers with
the engine's code (`EUNSUPPORTED`) instead of a fabricated report.

## Engine lifecycle

`src/backend/engine/client.js` (owned by the engine stream) spawns one host and
serializes every call through a queue. The backend relies on these properties:

- The first engine call starts the host; `GET /api/health` makes that call, so
  the page's readiness poll also starts the engine.
- A call has a 60 s timeout and a start has a 30 s timeout.
- If the host dies, its `exit` handler clears the child and the next call starts
  a new host. The profile lock is re-acquired, with stale-lock recovery.
- `SIGTERM`/`SIGINT` shut the host down before the backend exits.

## Engine quirks handled here

- `joplin@3.7` `Tag.addNoteTagByTitle` returns the NoteTag join row, not the
  tag. `POST /api/notes/:id/tags` re-reads the note and returns the tag's own
  `{id,title}`.
- The host stores the client's file name as the resource title, so a restart
  keeps the name the user chose.

## Engine fixes this branch depends on

`GET /api/notes` and `GET /api/stats` pass against the engine host that reads
the registry singleton as `reg`. The register bug that produced
`EIO Cannot read properties of undefined (reading 'db')` is fixed in
`engine/host.cjs`; see `docs/engine.md`.

## Tests

`tests/backend/api.test.ts` starts the real server with
`Bun.serve({ port: 0, fetch: app.fetch })` and the real engine host in a
temporary `ACDE_APP_DATA`. It covers every route, upload rejection, 404/405,
malformed and oversized bodies, binary bytes, concurrency, restart after a
killed host, and shutdown. The audit tests build their fixture through the
existing HTTP routes (notebook, notes, tag, image attachment, duplicate pair).

Linux x86_64 with `engine/runtime/` present:

```bash
scripts/fetch-runtime.sh            # once, or copy a warm runtime
bun test tests/backend              # full suite
timeout 90 bun test tests/backend   # CI-style cap
```

From a macOS checkout using the Linux test host:

```bash
scripts/lab-run.sh bash -c 'timeout 90 "$HOME/.bun/bin/bun" test tests/backend'
```

Last run on `acam-lab` (2026-12-07), with the UTF-8 file-name and duplicate
notebook cases:

```text
47 pass
0 fail
200 expect() calls
Ran 47 tests across 1 file. [2.83s]
```

An earlier run of the same file against the engine host without `audit.*`
handlers failed the four audit tests with
`500 {"code":"EUNSUPPORTED","message":"Unknown operation: audit.links"}`. The
tests were never skipped or weakened; they turned green when the engine
operations merged.

# Architecture and contracts

This file is the source of truth for every module boundary. Change it before changing a contract.

## 1. Components

| Component | Owner path | Responsibility |
| --- | --- | --- |
| Page | `index.html`, `src/frontend/` | Three-pane UI, keyboard, actions, rendering. |
| Backend | `server.ts`, `src/backend/` (except `engine/`) | HTTP JSON API, validation, uploads, export, engine lifecycle. |
| Engine host | `engine/host.cjs`, `src/backend/engine/` | Headless `@joplin/lib` process, NDJSON RPC, profile ownership. |
| Runtime fetch | `scripts/fetch-runtime.sh` | Node 22 linux-x64 + npm production tree + checksums. |

## 2. Engine protocol (stdio, one JSON object per line)

Request:

```json
{"id": 1, "op": "notes.list", "args": {"notebookId": "..."}}
```

Success:

```json
{"id": 1, "ok": true, "result": {}}
```

Failure:

```json
{"id": 1, "ok": false, "error": {"code": "ENOENT", "message": "..."}}
```

`code` is one of `EINVAL`, `ENOENT`, `ECONFLICT`, `EIO`, or `EUNSUPPORTED`.

### Operations

| op | args | result |
| --- | --- | --- |
| `init` | `{profileDir}` | `{appVersion, profileDir}` |
| `notebooks.list` | `{}` | `[{id,title,parentId,noteCount}]` |
| `notebooks.create` | `{title,parentId?}` | `{id,title,parentId}`; `ECONFLICT` when a live notebook with this title exists under the same parent |
| `notebooks.update` | `{id,title?,parentId?}` | `{id,title,parentId}` |
| `notebooks.delete` | `{id}` | `{deleted:true}` |
| `notes.list` | `{notebookId?,query?,limit?,offset?}` | `{items:[{id,title,notebookId,isTodo,todoCompleted,updatedTime}],total}` |
| `notes.get` | `{id}` | `{id,title,body,notebookId,isTodo,todoCompleted,createdTime,updatedTime,tags:[{id,title}],resources:[{id,title,mime,size,file}]}` |
| `notes.create` | `{notebookId,title?,body?,isTodo?}` | `{id}` |
| `notes.update` | `{id,title?,body?,isTodo?,todoCompleted?,notebookId?}` | `{id}` |
| `notes.delete` | `{id,permanent?}` | `{deleted:true}` |
| `tags.list` | `{}` | `[{id,title,noteCount}]` |
| `tags.add` | `{noteId,title}` | `{id,title}` |
| `tags.remove` | `{noteId,tagId}` | `{removed:true}` |
| `resources.add` | `{noteId,fileName,mime,base64?}` or `{noteId,filePath}` | `{id,title,mime,size}` |
| `resources.file` | `{id}` | `{file,title,mime,size}` (`file` is an absolute path readable only by the backend) |
| `resources.delete` | `{id}` | `{deleted:true}` |
| `export.jex` | `{targetDir,notebookId?}` | `{file,size}` |
| `stats` | `{}` | `{notebooks,notes,tags,resources,dbBytes}` |
| `audit.links` | `{}` | `{checkedNotes,broken:[{noteId,title,targetId,targetType,reason}],total}` |
| `audit.attachments` | `{}` | `{resources,missing,mismatched,orphaned,items:[{id,title,problem}]}` |
| `audit.tags` | `{}` | `{tags:[{id,title,noteCount}],untagged,unused}` |
| `audit.duplicates` | `{}` | `{groups:[{hash,noteIds,titles}],duplicateNotes,total}` |
| `shutdown` | `{}` | `{ok:true}` |

The four `audit.*` operations are read-only. They never write to the profile and return no filesystem paths. `docs/new-features-plan.md` defines each report.

The host returns `notes.get.body` as Markdown. The page renders Markdown; the host is the only place that touches Joplin models.

## 3. Backend HTTP API

Same-origin, JSON unless stated. Every response uses:

```json
{"ok": true, "data": {}}
{"ok": false, "error": {"code": "EINVAL", "message": "..."}}
```

| Method | Path | Body / query | Data |
| --- | --- | --- | --- |
| GET | `/api/health` | — | `{engine:{state,version,error?},stats?}` |
| GET | `/api/notebooks` | — | `[notebook]` |
| POST | `/api/notebooks` | `{title,parentId?}` | `notebook` |
| PATCH | `/api/notebooks/:id` | `{title?,parentId?}` | `notebook` |
| DELETE | `/api/notebooks/:id` | — | `{deleted:true}` |
| GET | `/api/notes` | `notebookId?,query?,limit?,offset?` | `{items,total}` |
| POST | `/api/notes` | `{notebookId,title?,body?,isTodo?}` | `{id}` |
| GET | `/api/notes/:id` | — | `note`; resource entries omit the internal `file` path |
| PATCH | `/api/notes/:id` | `{title?,body?,isTodo?,todoCompleted?,notebookId?}` | `{id}` |
| DELETE | `/api/notes/:id` | `?permanent=1` | `{deleted:true}` |
| GET | `/api/tags` | — | `[tag]` |
| POST | `/api/notes/:id/tags` | `{title}` | `tag` |
| DELETE | `/api/notes/:id/tags/:tagId` | — | `{removed:true}` |
| POST | `/api/notes/:id/resources` | raw bytes; headers `x-file-name` (percent-encoded UTF-8), `content-type` | `resource` |
| GET | `/api/resources/:id` | — | bytes; `content-type`, `content-disposition` |
| DELETE | `/api/resources/:id` | — | `{deleted:true}` |
| POST | `/api/export` | `{format:"jex",notebookId?}` | `{file,size}`; `file` is a bare name, never a path |
| GET | `/api/export/:file` | — | bytes; `content-type`, `content-disposition` |
| GET | `/api/stats` | — | `stats` |
| GET | `/api/audit/links` | — | `audit.links` |
| GET | `/api/audit/attachments` | — | `audit.attachments` |
| GET | `/api/audit/tags` | — | `audit.tags` |
| GET | `/api/audit/duplicates` | — | `audit.duplicates` |

Errors map `EINVAL` to 400, `ENOENT` to 404, `ECONFLICT` to 409, everything else to 500. `EUNSUPPORTED` is 405 with an `Allow` header.

JSON bodies are capped at 6 MiB; uploads at 32 MiB. Accepted upload types: images, PDF, audio, video, plain text, Markdown, ZIP. Reject other types with `EINVAL`. Field limits: title 512 characters, body 5,000,000 characters, tag 128, uploaded file name 255.

## 4. Data layout

```
ACDE_APP_DATA/
  profile/            Joplin profile: database.sqlite, resources/, settings.json
  runtime-state.json  engine version and last start, non-sensitive
  exports/            .jex exports
```

`engine/runtime/` is build output, never committed:

```
engine/runtime/
  node/bin/node       Node 22.23.4 linux-x64
  app/node_modules/   production dependency tree (joplin@3.7.1)
  app/package.json
```

## 5. Security

- The backend binds only to the runtime-provided port and is reached by same-origin `fetch`.
- The engine process has no network listener and is killed when the backend exits.
- The page never receives absolute filesystem paths except display names chosen by the user.
- No shell interpolation for user values; engine arguments are JSON, never command strings.

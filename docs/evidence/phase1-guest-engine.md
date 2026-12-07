# Phase 1 — engine in the Dopame OS guest

Date: 2026-12-07
Host: `acam-lab` (Linux x86_64, KVM), acdev 1.2.3, guest running.

## What was run

The package built from `feat/joplin-bootstrap` (`dde0482`) was pushed into the guest and installed at
`/home/tester/.local/share/acde/packages/joplin`. A probe started the bundled Node 22.23.4 with
`backend/engine/host.cjs` as the `tester` user, sent `init`, `notebooks.list`, and `stats` over
NDJSON, and used a dedicated profile at `/home/tester/.local/share/acde/apps/joplin-verify`.

```sh
acdev vm push .acde /tmp/joplin-package
acdev vm run -- sh -c "cp -a /tmp/joplin-package /home/tester/.local/share/acde/packages/joplin; chown -R tester:tester ..."
acdev vm run -- runuser -u tester -- .../runtime/node/bin/node /tmp/guest-engine-probe.mjs ...
```

## Result

The upstream engine starts inside the guest and creates a real Joplin database.

```json
{
  "guest": true,
  "nodeVersion": "v22.23.4",
  "platform": "linux",
  "arch": "x64",
  "appVersion": "3.7.1",
  "notebooks": [],
  "ok": false,
  "error": "stats: {\"code\":\"EIO\",\"message\":\"Cannot read properties of undefined (reading 'db')\"}",
  "stderr": "",
  "protocolErrors": []
}
```

The profile contains the full Joplin schema, created by `@joplin/lib` 3.7.4:

```
alarms  chat_conversations  chat_messages  conflict_note_states  deleted_items
folders  item_changes  items_fts  key_values  master_keys  migrations  note_resources
note_tags  notes  notes_fts  resource_local_states  resources  revisions  settings
sync_items  table_fields  tags  version
folders=0
notes=0
database.sqlite = 442368 bytes
```

## Defects found

- `stats` returns `EIO: Cannot read properties of undefined (reading 'db')`. The engine host must
  answer this operation without crashing.
- The probe killed the host after the error, so `.app-engine.lock` stayed in the profile. The next
  start must recover a stale lock whose process is gone.
- The smoke test on `feat/joplin-bootstrap` stops answering after `resources.add` and then waits
  forever for the child process. This is a host defect plus a smoke-script defect; both are assigned
  to the engine worktree.

## Not yet proven

Full CRUD, tags, attachments, and export in the guest wait for the engine fixes above. Nothing in
this document claims those operations work.

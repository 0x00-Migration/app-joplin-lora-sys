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

## Second run — merged engine (`adb8ca1`)

The package was rebuilt from the merged `feat/joplin-bootstrap` and installed over the previous one.
The same guest, the same `tester` user, a fresh profile at `/home/tester/.local/share/acde/apps/joplin-full`.
Probe: `/tmp/guest-engine-probe2.mjs`.

```text
init                        ok   1471 ms   appVersion 3.7.1
notebooks.create            ok     11 ms
notes.create                ok     10 ms
tags.add                    ok     27 ms
notes.get (tag present)     ok      1 ms
notes.create zh             ok      9 ms
search "Guest"              ok    144 ms   total 1
search "会议"                ok    104 ms   total 1, correct id
resources.add (png)         ok     31 ms   title pixel.png, size 70
resources.file              ok     10 ms   file exists, 70 bytes
notes.get after resource    ok      4 ms   resources ["pixel.png"], body has :/
export.jex                  ok          size 9728
export.jex notebook         ok          size 9728
stats                       ok          notebooks 1, notes 2, tags 1, resources 1
restart init                ok    453 ms
restart read                ok      4 ms   title, tag, resource title, notes 2 survive
search "会议" after restart  ok    152 ms   same id
stale lock (pid 999999)     ok    443 ms   new lock pid written
protocolErrors: []
```

The first run's defects are fixed: `stats` answers, the stale lock is taken over, attachments keep the
client's file name, and the host survives the full cycle. Chinese search returns the right note through
Joplin's own search engine.

## Not yet proven

- The page, the HTTP backend, and the Actions have not run inside the guest. Only the engine host has.
- Deleting notebooks, notes, tags, and resources was not exercised in the guest.
- No screenshot of the app window exists yet.

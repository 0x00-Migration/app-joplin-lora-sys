# Actions in the Dopame OS guest

Date: 2026-12-07
Host: `acam-lab`, guest running, acdev 1.2.3 installed in the guest at `/usr/lib/acdev`.
Package: merged `feat/joplin-bootstrap` (`79ad70a`), built with `acdev build`, pushed to `/tmp/joplin-v2`,
installed as `tester` with `acdev install /tmp/joplin-v2`.

The app was opened with `acdev open joplin --session vm`, then each action ran with
`acdev action joplin <name> '<json>' --session vm`.

## Results

`create_notebook`:

```json
{"ok": true, "output": {"id": "e2890bff73874afab5f63c1cddc71f4f", "title": "Action Check"}}
```

`create_note` (resolved by notebook title):

```json
{"ok": true, "output": {"id": "a946b2bbd30f4692bd55c0adfc1e0d9c", "notebookId": "e2890bff73874afab5f63c1cddc71f4f", "title": "Action note"}}
```

`update_note`:

```json
{"ok": true, "output": {"id": "a946b2bbd30f4692bd55c0adfc1e0d9c", "title": "Action note renamed", "updatedTime": 1796622015981}}
```

`tag_note` (add):

```json
{"ok": true, "output": {"noteId": "a946b2bbd30f4692bd55c0adfc1e0d9c", "tag": "action", "tagged": true}}
```

`tag_note` (remove):

```json
{"ok": true, "output": {"noteId": "a946b2bbd30f4692bd55c0adfc1e0d9c", "tag": "action", "tagged": false}}
```

`attach_image` (1×1 PNG):

```json
{"ok": true, "output": {"markdown": "![action.png](:/a91b82ac454742a9a8111ac3851b5070)", "noteId": "a946b2bbd30f4692bd55c0adfc1e0d9c", "resourceId": "a91b82ac454742a9a8111ac3851b5070"}}
```

`search_notes`:

```json
{"ok": true, "output": {"items": [{"excerpt": "Created by a butler action\n\n![action.png](:/a91b82ac454742a9a8111ac3851b5070)", "id": "a946b2bbd30f4692bd55c0adfc1e0d9c", "notebookId": "e2890bff73874afab5f63c1cddc71f4f", "title": "action note renamed", "updatedTime": 1796622022101}], "total": 1}}
```

## What the window showed

After the actions, the open window still showed "0 个笔记本". Closing and reopening the window showed
"1 个笔记本", the note "Action note renamed", the tag and the image attachment in the editor. The data
persisted; the open page did not refresh itself. That defect is assigned to the page worktree.

The same run showed the search result title lowercased ("action note renamed") while the note itself
keeps "Action note renamed". Assigned to the engine worktree.

## Not proven

- Failure paths (invalid arguments, engine down) were not exercised in the guest; they are covered by
  unit tests only.
- No screenshots were taken in this run.

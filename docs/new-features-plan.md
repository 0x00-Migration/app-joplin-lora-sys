# New features plan

Status: approved by the project owner on 2026-12-07. All four features are in scope.

The four features are local, offline, and read-only. They use the Joplin profile the app already owns; they add no network call, no account, and no new write path. Each one answers a question that the pinned upstream Joplin does not answer in its core.

## Capability audit

Checked against `@joplin/lib@3.7.4` and the upstream repository at `20301fdae662c52eae22ba6b2f008e83a00fd5bf` on 2026-12-07.

| Query | Result |
| --- | --- |
| `grep -ril "broken link" node_modules/@joplin/lib --include=*.js` | no match |
| `grep -ril "duplicate note" node_modules/@joplin/lib --include=*.js` | no match |
| `grep -ril "tag usage" node_modules/@joplin/lib --include=*.js` | no match |
| `grep -ril "integrity" node_modules/@joplin/lib --include=*.js` | no match |
| GitHub code search `repo:laurent22/joplin "broken links"` | 0 |
| GitHub code search `repo:laurent22/joplin "tag usage"` | 0 |
| GitHub code search `repo:laurent22/joplin "attachment integrity"` | 0 |
| GitHub code search `repo:laurent22/joplin "duplicate notes"` | 1, a Markdown importer test about duplicate imports, not a feature |

The desktop app shows tags and note counts. It does not report link health, attachment consistency, tag usage, or duplicate groups. Community plugins exist for some of these, but they are not part of Joplin, are not installed here, and would not work in this app. The comparison in the acceptance report names the plugin when one exists.

## F-N1 Link health check

- Question: which notes contain links to a missing note or a missing attachment?
- Input: the whole profile, or one notebook.
- Method: parse each note body with the upstream link patterns (`:/<id>` and `joplin://<id>`), then check the id against `notes` and `resources`. Do not fetch the network, and do not treat external `http(s)` links as errors.
- Output: `{ checkedNotes, broken: [{ noteId, title, targetId, targetType, reason }], total }`.
- Upstream difference: Joplin renders a link even when the target is gone. No core view lists broken targets.
- Acceptance: a fixture with three notes and four links (two valid, one missing note, one missing resource) returns exactly two broken entries with the right reasons.

## F-N2 Attachment integrity audit

- Question: does every resource row have its file, and does every file have its row?
- Method: compare `resources.id`, `resources.size`, and `encryption_applied` with the files in `<profile>/resources/<id>` and `<id>.crypted`. Report `missing_file`, `size_mismatch`, and `orphan_file`.
- Output: `{ resources, missing, mismatched, orphaned, items: [...] }`.
- Upstream difference: sync can re-upload local data, but no local report compares the database with the resource directory.
- Acceptance: a fixture deletes one resource file, truncates another, and adds one stray file; the report finds exactly one of each.

## F-N3 Tag usage analysis

- Question: which tags are used, which notes have no tag, and which tags are stale?
- Method: use `tags`, `note_tags`, and `notes` (deleted notes excluded). Count notes per tag, list untagged notes, and mark tags with zero live notes.
- Output: `{ tags: [{ id, title, noteCount }], untagged: number, unused: number }`.
- Upstream difference: the tag list shows names only; it does not report usage or untagged notes.
- Acceptance: fixture with 3 tags, one unused, and 2 untagged notes returns those exact counts.

## F-N4 Duplicate note detection

- Question: which notes have identical content?
- Method: normalize title and body (trim, collapse whitespace, lowercase), hash the pair, and group notes with the same hash. Deleted notes and conflict notes are excluded. The check is exact, so it does not guess.
- Output: `{ groups: [{ hash, noteIds, titles }], duplicateNotes, total }`.
- Upstream difference: Joplin creates conflict notes when two devices edit the same note. It has no duplicate finder in core. A community duplicate-detector plugin exists; it is not part of Joplin and is not used here.
- Acceptance: fixture with two identical notes and one similar-but-different note returns one group of two.

## Delivery shape

- Engine protocol gains four read-only operations: `audit.links`, `audit.attachments`, `audit.tags`, `audit.duplicates`. The host computes each report from the profile it already owns and returns JSON with no paths.
- The backend exposes them at `GET /api/audit/links`, `/api/audit/attachments`, `/api/audit/tags`, `/api/audit/duplicates` and returns the engine data unchanged.
- One "Health" view in the page shows four sections with counts and lists. Opening a listed note uses the normal editor.
- All four are read-only. No cleanup or delete action ships in this scope.
- Tests: a fixture builder plus one engine test per feature, a backend test per route, and one semantic E2E pass over the Health view.

## Risks

- Link parsing must follow the pinned Joplin renderer, not a home-made regex. The fixture includes the link forms that Joplin writes.
- Duplicate detection can group notes a user considers distinct. The result is a report, not an automatic merge.
- Attachment checks must tolerate encrypted resources; a `.crypted` file counts as present.

## Approval

Approved by the project owner on 2026-12-07: all four, as specified.

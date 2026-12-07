# Semantic E2E in the Dopame OS guest

Date: 2026-12-07
Host: `acam-lab`, guest running. acdev 1.2.3 in the guest at `/usr/lib/acdev`, acdevd 0.5.0.
Package: merged `feat/joplin-bootstrap` at `08de793`, built with `acdev build` (399 MB),
pushed to `/tmp/joplin-v3`, installed as `tester` with
`su tester -c 'acdev install /tmp/joplin-v3'`
(`installed app-joplin-lora-sys in /home/tester/.local/share/acde/packages/app-joplin-lora-sys (30 ms)`).

The app was opened with `acdev open joplin --session vm`. That command printed
`acdev: acdev runtime answered with null`; the window opened anyway
(`w4278190090`), and every later command answered. Every operation below was
performed on accessibility refs from `acdev inspect --find` and
`acdev act <ref> click|type|key`. No CSS selector, coordinate click, DOM event,
or backend call was used in place of the semantic operation.

## Core operations

Create a notebook: `新建笔记本` opened the modal `新建笔记本`; the textbox
`笔记本名称` received `语义验收 1207`, then `创建笔记本` created it.

```text
- button "语义验收 1207 0 条笔记" [focused] [current]
```

Create a note: `新建笔记` in the `笔记` region opened the editor with
`textbox "标题": "Untitled"`. `ctrl+a` then typing produced:

```text
~ - textbox "标题": "Semantic Acceptance Note" [focused]
~ - text "有未保存的更改"
```

The body `笔记正文` received `Written through the accessibility tree on Dopame OS. #语义`;
autosave reported `text "已保存"`.

Tag the note: the `添加标签` textbox took `验收`; `添加` produced
`text "#验收"` and `button "移除标签 验收"`, and the notebook count became `1 条笔记`.

Search: the searchbox took `Semantic`; Return returned
`button "Semantic Acceptance Note 14:26 … 语义验收 1207"` — the title kept its
case.

Export: `导出` reported `已下载 JoplinExport-2026-12-07T06-27-15-181Z.jex`. The real file:

```text
-rw-r--r-- 1 tester tester 5632 12月 7日 14:27 /home/tester/.local/share/acde/apps/joplin/exports/JoplinExport-2026-12-07T06-27-15-181Z.jex
a64d3a2d87a30fde1cf8760739cc23fd69c4463a76fe17dcf4e8fb012d5df3dd
1934f8afc9be4bda9bc0ff27e23e9a72.md
```

## Health view

`健康检查` expanded and loaded all four reports from the real backend:

```text
失效链接   0 条失效 · 已检查 2 条笔记
附件       1 个资源 · 0 个缺失 · 0 个大小不符 · 0 个孤立文件
标签       2 个标签 · 1 个未使用 · 1 条笔记未加标签
重复笔记   0 组 · 0 条重复笔记
```

## Actions against the same window

`search_notes` now returns the note title with its case; the defect recorded in
`docs/evidence/actions-guest.md` is gone:

```json
{"ok": true, "output": {"items": [{"excerpt": "Written through the accessibility tree on Dopame OS. #语义", "id": "7d71a158b8784330940bc9ea0534d120", "notebookId": "1934f8afc9be4bda9bc0ff27e23e9a72", "title": "Semantic Acceptance Note", "updatedTime": 1796624811085}], "total": 1}}
```

`create_notebook` with `{"title":"Action Refresh 1207"}` returned id
`852f75f9a6b7437c9b158de534d70294`. Two seconds later the open window showed it
without a reload — the stale-window defect recorded in `actions-guest.md` is gone:

```text
- button "Action Refresh 1207 0 条笔记" in list "笔记本"
```

`attach_image` on the semantic note returned:

```json
{"ok": true, "output": {"markdown": "![action.png](:/b1a74005967e437998fb664a2c2f42dc)", "noteId": "7d71a158b8784330940bc9ea0534d120", "resourceId": "b1a74005967e437998fb664a2c2f42dc"}}
```

The open editor refreshed in place:

```text
- textbox "笔记正文": "Written through the accessibility tree on Dopame OS. #语义 ![action.png](:/b1a74005967e437998fb664a2c2f42dc)"
- img "action.png" in region "预览"
- link "打开 action.png" in region "附件"
- button "移除附件 action.png" in region "附件"
```

## Restart

Closing the window (`acdev act w4278190090 close`) and running
`acdev open joplin --session vm` again gave a new window (`w4278190091`). The
notebook, its note, the tag, and the attachment were all still there:

```text
- button "语义验收 1207 1 条笔记" in list "笔记本"
```

## The committed harness

`e2e/semantics.e2e.ts` performs the same operations through `acdev inspect` and
`acdev act`. It runs only when the host has the guest, so a normal
`acdev test e2e` reports it as skipped instead of pretending it ran.

```bash
ACDE_GUEST=1 bun test ./e2e/semantics.e2e.ts
```

```text
(pass) guest semantic operations > creates a notebook and note, tags it, and finds it by search [8907.99ms]
(pass) guest semantic operations > shows the four health reports from the engine [1057.32ms]
(pass) guest semantic operations > actions answer and the open window refreshes without a reload [484.20ms]
(pass) guest semantic operations > keeps the notebook after the app restarts [5315.07ms]

 4 pass
 0 fail
 7 expect() calls
Ran 4 tests across 1 file. [15.77s]
```

A second run in the same guest passed again (4 pass, 0 fail, 15.76s). Without
`ACDE_GUEST=1` the same file reports `0 pass, 4 skip, 0 fail` and exits 0.

## Screenshots

Taken with `acdev screen --session vm`, kept on this machine, not committed:

- three-pane with the semantic note, tag, attachment, and the Health button
- Health panel with the four reports

## Not proven

- `添加附件` opens a native GTK file chooser (`xdg-desktop-portal-gtk`). The guest
  session has no AT-SPI (`this session has no AT-SPI, so native windows show no
  elements`) and `acdev act` cannot type into a window ref, so attaching through
  the picker was not driven. Attachments are covered by `attach_image` above and
  by the page e2e in the web runtime.
- Deleting notes and notebooks through the UI, and every failure path, were not
  exercised in the guest this round.
- The harness does not attach through the picker; it covers the five operations
  in Phase 4 and the Actions path, not the native dialog.
- No before/after screenshots or recording were captured for the Health view or
  the live refresh.

# Core acceptance — CI artifact installed in the Dopame OS guest

This document records only commands that were run and their output. The package
under test was built by GitHub Actions, downloaded, hash-checked, and installed
in the guest; nothing here was built ad hoc on the test machine.

## Environment

| Item | Value |
| --- | --- |
| Host | `acam-lab` (Linux x86_64, KVM) |
| Guest | Dopame OS, Wayland session, desktop user `tester` |
| acdev (host) | 1.2.3, `/home/lora/.acdev/bin/acdev` |
| acdev (guest) | 1.2.3, `/usr/lib/acdev/bin/acdev` |
| Workflow | `Check and build` (`check.yml`) |
| Run | [47766371867](https://github.com/0x00-Migration/app-joplin-lora-sys/actions/runs/47766371867), success |
| Commit | `6f3c17c7ce1f552efb06fd712f339dddf1e7af24` |
| Artifact | `package-6f3c17c…`, 117,089,149 bytes |
| Test time | 2026-12-07, 16:15–16:24 UTC |

The branch head `88f727c` (page E2E worker note) changes only `README.md` and
`docs/page.md`; neither file is packed into the package. Its CI run 47777487924
also succeeded and produced an artifact of the same size
(117,089,149 bytes, digest `ba9b350b…`, different from `21f9eb8d…` only because
the zip stores build time in its headers). The three rounds below used the
`6f3c17c` artifact; the release tag build is installed once more as regression
before delivery.

## Artifact identity

The artifact was downloaded through the GitHub artifact API (signed Azure Blob
URL) as 16 parallel byte ranges, reassembled, and hashed:

```
$ shasum -a 256 package.zip
21f9eb8da26c72db2a7c1ed066a9bc79d02afcedb94eb455e739778852480d79  package.zip

$ stat -f %z package.zip
117089149
```

The digest matches the artifact record returned by
`gh api repos/.../actions/artifacts/<id>`:

```
sha256:21f9eb8da26c72db2a7c1ed066a9bc79d02afcedb94eb455e739778852480d79
```

`unzip -t` reported no errors. The unpacked tree holds 19,570 files (401 MB).
Compared with a build of the same commit on `acam-lab`, 19,562 files are common
and every common hash matches except `node_modules/.package-lock.json`, which the
build regenerates; the artifact carries 8 additional optional `sharp` platform
packages. The join was made over `sha256sum` output with `join -t $'\t'`.

The same bytes were then copied to `acam-lab` and hashed again there:

```
21f9eb8da26c72db2a7c1ed066a9bc79d02afcedb94eb455e739778852480d79  /tmp/joplin-ci-artifact.zip
```

## Round 1 — fresh install

The guest held no Joplin app, package link, cache, or profile before this round;
only the unrelated ExifTool app was installed.

```
$ acdev vm push /tmp/joplin-package /home/tester/joplin-package
$ acdev vm run -- sh /tmp/install-joplin.sh
acdev: ok: app-joplin-lora-sys (app joplin)
acdev: installed app-joplin-lora-sys in /home/tester/.local/share/acde/packages/app-joplin-lora-sys (30 ms)
```

The app was opened with `acdev open joplin --session vm`. The accessibility tree
(w4278190103) showed the empty state:

```
- text "引擎已就绪 · Joplin 3.7.1"
- text "0 个笔记本"
- heading "还没有笔记本"
```

Notebook and note were created through semantic references, never through
coordinates or DOM events:

```
$ acdev act w4278190103.30 click --session vm       # button "新建笔记本"
$ acdev act w4278190103.176 type "验收第1轮" --session vm   # textbox "笔记本名称"
$ acdev act w4278190103.181 click --session vm      # button "创建笔记本" in dialog
$ acdev act w4278190103.14 click --session vm       # button "新建笔记" in region "笔记"
$ acdev act w4278190103.49 settext "验收第1轮笔记" --session vm
$ acdev act w4278190103.50 settext "这是通过 CI 制品安装后，在第一轮验收中写入的正文。The quick brown fox 验收 123。" --session vm
```

Resulting tree:

```
- text "1 个笔记本"
- button "验收第1轮 1 条笔记" [current]
- button "验收第1轮笔记 16:19" [current]
- textbox "标题": "验收第1轮笔记"
- text "已保存"
```

Screenshot: https://assets.lorasys.de5.net/temp/round1-guest-2026-12-07T08-47-17-473Z-7adbe72f2fe2.png (1280×800, captured with
`acdev screen --session vm`).

## Round 2 — close, reopen, verify persistence

The window was closed with `acdev act w4278190103 close`. `pgrep` for Joplin
processes returned nothing, and no test-owned listening socket remained. The app
was opened again (`w4278190104`):

```
- button "验收第1轮 1 条笔记" [current]
- button "验收第1轮笔记 16:19" [current]
- textbox "标题": "验收第1轮笔记"
- text "已保存"
- text "引擎已就绪 · Joplin 3.7.1"
```

The Health panel was opened with `acdev act w4278190104.72 click` (button
"健康检查") and reported:

```
- text "0 条失效 · 已检查 1 条笔记"
- text "0 个资源 · 0 个缺失 · 0 个大小不符 · 0 个孤立文件"
- text "0 个标签 · 0 个未使用 · 1 条笔记未加标签"
- text "0 组 · 0 条重复笔记"
```

Screenshot: https://assets.lorasys.de5.net/temp/round2-guest-2026-12-07T08-50-08-523Z-67dbcc9ecb0a.png.

## Round 3 — reinstall over the existing install

The window was closed, then the same package directory was installed again:

```
$ acdev vm run -- sh /tmp/install-joplin.sh
acdev: ok: app-joplin-lora-sys (app joplin)
acdev: installed app-joplin-lora-sys in /home/tester/.local/share/acde/packages/app-joplin-lora-sys (26 ms)
```

Reopening (`w4278190105`) showed the same notebook and note, `已保存`, and the
engine ready. The Health panel reported the same counts as round 2.

Two Butler Actions were then called against the installed app:

```
$ acdev action joplin search_notes '{"query":"验收 123"}' --session vm
{ "ok": true,
  "output": { "items": [ { "id": "4359c89bec1746a8ba4ab99d21f0771f",
                            "notebookId": "74d121f5d535401caca7f3515f75de8c",
                            "title": "验收第1轮笔记", … } ], "total": 1 } }

$ acdev action joplin create_notebook '{"title":"验收第3轮"}' --session vm
{ "ok": true, "output": { "id": "7d6be47615854a0ea5a0d7daac49fe52",
                          "title": "验收第3轮" } }
```

After the create call the open page showed `2 个笔记本` and the new notebook
without a reload, proving the live refresh path on the installed build.

The profile was inspected directly in the guest:

```
$ sqlite3 /home/tester/.local/share/acde/apps/joplin/profile/database.sqlite \
    "select id,title from folders order by created_time;"
74d121f5d535401caca7f3515f75de8c|验收第1轮
7d6be47615854a0ea5a0d7daac49fe52|验收第3轮

$ sqlite3 … "select id,title,length(body) from notes;"
4359c89bec1746a8ba4ab99d21f0771f|验收第1轮笔记|54
```

Both ids match the values the UI and the Action returned. The notebook created
through the Action and the note created through the UI live in the same
database, written only by `engine/host.cjs`.

Screenshot: https://assets.lorasys.de5.net/temp/round3-guest-2026-12-07T08-50-13-611Z-39d67f68ada6.png.

## Published package regression — v1.0.0

PR #1 was merged into `main` as `3e33f58` and tagged `v1.0.0`. The `Release`
workflow run 47786006146 succeeded and published
`joplin-v1.0.0.acde.tar.gz` (104,984,729 bytes) with `SHA256SUMS`. The asset was
downloaded on `acam-lab` from the public release URL and verified:

```
$ sha256sum -c /tmp/SHA256SUMS
joplin-v1.0.0.acde.tar.gz: 成功
$ sha256sum /tmp/joplin-v1.0.0.acde.tar.gz
cd0418ba074c657a8e6d0f1a1641b94551d0ee2ed948e4f86a12ce8e9c5a765c  /tmp/joplin-v1.0.0.acde.tar.gz
```

The digest matches the release asset record
(`sha256:cd0418ba…`). These three rounds ran in the same guest on top of the
profile created in rounds 1–3, so they also prove that installing the release
package keeps an existing profile:

1. Install and open: `acdev: ok: app-joplin-lora-sys (app joplin)`, the page
   showed `2 个笔记本`, the note with its body, `已保存`, and `引擎已就绪`.
   The Health panel reported the same four counts as round 3.
   Screenshot: https://assets.lorasys.de5.net/temp/round4-guest-2026-12-07T09-09-29-910Z-530e015d97fd.png
2. Close and reopen (window `w4278190107`): both notebooks and the note
   persisted; `已保存` and the engine ready line were present.
3. Reinstall the same release package (`25 ms`), reopen (`w4278190108`): data
   and Health counts unchanged.
   Screenshot: https://assets.lorasys.de5.net/temp/round6-guest-2026-12-07T09-09-36-515Z-7041b5e30944.png

## Fresh profile, release package (2026-12-07)

This run closes the “not on a virgin one” gap above. It uses the public
`v1.0.0` asset, an empty app-data directory, and two full passes of the four
core features.

Package verification:

```
$ sha256sum -c SHA256SUMS
joplin-v1.0.0.acde.tar.gz: 成功
$ sha256sum joplin-v1.0.0.acde.tar.gz
cd0418ba074c657a8e6d0f1a1641b94551d0ee2ed948e4f86a12ce8e9c5a765c
```

The app-data and package directories were removed:

```
$ rm -rf /home/tester/.local/share/acde/apps/joplin
$ rm -rf /home/tester/.local/share/acde/packages/app-joplin-lora-sys
$ rm -rf /home/tester/joplin-package
```

The verified archive was extracted to `/home/tester/joplin-package` and
installed as `tester`:

```
acdev: installed app-joplin-lora-sys in /home/tester/.local/share/acde/packages/app-joplin-lora-sys (25 ms)
```

The first open reused an older instance that was still running when its profile
was deleted; the engine held the deleted database inode and its inspector showed
old notebooks. That was a test-harness error, not an app result. The window was
closed and the guest was checked again:

```
$ sh /home/tester/inspect-state.sh
--- joplin profile ---
no-profile-dir
--- sqlite files anywhere ---
--- joplin processes ---
```

With no profile and no Joplin process, the app was opened again. The engine
created a new profile; the first notebook created in the page then showed
`1 个笔记本`, which confirms the list started empty.

Pass 1, four core features:

1. Created notebook `交付验收笔记本` and note `第一轮验收笔记` with a Markdown
   body (heading, list, bold, inline code). The preview rendered all four; the
   status showed `已保存`.
2. Added tag `验收标签`; searching `tag:验收标签` showed
   `“tag:验收标签”的搜索结果 · 1 条结果`.
3. Dropped `acceptance-image.png` into the window. The body got
   `![acceptance-image.png](:/8046608f0293491cb58dd1c6ed2ded65)`; the attachment
   region showed `acceptance-image.png` and `65.9 KB`.
4. Searched `行内代码`; the result bar showed `1 条结果` and listed the note.

The Health panel reported `0 条失效 · 已检查 1 条笔记`,
`1 个资源 · 0 个缺失 · 0 个大小不符 · 0 个孤立文件`,
`1 个标签 · 0 个未使用 · 0 条笔记未加标签`, and `0 组 · 0 条重复笔记`.

Screenshots:
[tag filter] https://assets.lorasys.de5.net/temp/guest-p1-tag-2026-12-07T10-13-41-112Z-9a25c89c422a.png ·
[full-text search] https://assets.lorasys.de5.net/temp/guest-p1-search-2026-12-07T10-13-49-016Z-3af6a3b97509.png ·
[Health] https://assets.lorasys.de5.net/temp/guest-p1-health-2026-12-07T10-13-56-749Z-81e3927731da.png

Restart: the window was closed; no Joplin or `host.cjs` process remained. On
reopen, the notebook, note body, tag, and attachment were present.

Pass 2, after the restart:

1. Created notebook `第二轮验收笔记本` and note `第二轮验收笔记` with a new
   Markdown body; added the same tag `验收标签` and dropped the same image.
2. Searching `tag:验收标签` now showed `2 条结果`, one per notebook.
3. Searching `跨笔记` showed `1 条结果` and opened the second note.
4. Health reported `0 条失效 · 已检查 2 条笔记`,
   `2 个资源 · 0 个缺失 · 0 个大小不符 · 0 个孤立文件`,
   `1 个标签 · 0 个未使用 · 0 条笔记未加标签`, and `0 组 · 0 条重复笔记`.

Screenshots:
[after restart, both notebooks] https://assets.lorasys.de5.net/temp/guest-p2-final-2026-12-07T10-14-02-595Z-aede3049e94d.png ·
[tag filter, 2 results] https://assets.lorasys.de5.net/temp/guest-p2-tag2-2026-12-07T10-14-09-383Z-a36e64fd8ea7.png ·
[Health after two passes] https://assets.lorasys.de5.net/temp/guest-p2-health-2026-12-07T10-14-18-293Z-255dd497e519.png

Six Butler Actions then ran on the same release package with
`acdev action joplin <name> --session vm`:

```
create_notebook → {"id":"67925251bfa84613a4e6dc9e709f3ac2","title":"Action 检查 1207"}
create_note     → {"id":"dacf37ff82984390ba5dd04c12c16e2b","notebookId":"67925251bfa84613a4e6dc9e709f3ac2","title":"Action 笔记"}
update_note     → {"id":"dacf37ff82984390ba5dd04c12c16e2b","title":"Action 笔记（改名）","updatedTime":1796637966101}
tag_note        → {"noteId":"dacf37ff82984390ba5dd04c12c16e2b","tag":"action","tagged":true}
attach_image    → {"markdown":"![action.png](:/b0a9cb3e5f3d4afab8821c9cd4ab2561)","resourceId":"b0a9cb3e5f3d4afab8821c9cd4ab2561"}
search_notes    → {"total":1}
```

After `create_notebook` the open window changed from `2 个笔记本` to
`3 个笔记本` without a reload. The page then showed `Action 检查 1207` with one
note, the new title, `#action`, and the `action.png` attachment.

Screenshot: [after the six Actions] https://assets.lorasys.de5.net/temp/guest-p2-actions2-2026-12-07T10-14-26-059Z-07d71681d505.png

Not covered by this run:

- The `添加附件` button opens the GTK file picker, which exposes no AT-SPI
  nodes; the attachment path was exercised by dragging the file into the
  window. The picker itself was not driven in this run; the 2026-12-07
  supplement below drives it with keyboard input.
- A Chinese file name passed through `acdev drop` appeared as mojibake in the
  attachment name; the file itself opened. The cause (app or drop tool) is not
  identified in this run; the supplement below traces it to the upload header.
- Delete, failure, and concurrent-writer paths were not exercised in this run.
- The natural-language Butler call and its approval prompt were not available
  in this run; the six declarations were driven through `acdev action`.

## Supplement — 2026-12-07: paths not exercised above

These tests ran on the same `acam-lab` guest with the same extracted `v1.0.0`
package. The release package, Tag, and Release were not changed.

### Engine crash and failure surface

The engine host is the `node .../engine/host.cjs` process. It was killed with
`kill -9`, and `新建笔记` was clicked in the open page.

- First case: the backend started a new host process (old PID 166631 gone; new
  PID present) and created the note. `1 条笔记` became `2 条笔记`.
- Second case: the engine was killed again and `engine/runtime/node/bin/node`
  was renamed to `node.bak` before the click. The page showed
  `无法创建笔记。`. After the next health poll the banner showed
  `引擎出错：Engine runtime missing. Run scripts/fetch-runtime.sh on Linux x86_64.`
  with a `重启引擎` button, and the status bar changed to `引擎出错`.
- After restoring the binary and clicking `重启引擎`, the page showed
  `正在重新连接…`, then `引擎已就绪 · Joplin 3.7.1`. A new host process started
  (PID 168523), and note creation worked again (`3 条笔记`).

Screenshots:
[create error](https://assets.lorasys.de5.net/temp/engine-fail2-2026-12-07T12-11-27-698Z-08be75905e72.png),
[error banner](https://assets.lorasys.de5.net/temp/engine-error-panel-2026-12-07T12-10-19-346Z-aceb3f36d96c.png),
[recovered page](https://assets.lorasys.de5.net/temp/engine-recovered-2026-12-07T12-10-26-269Z-54f9010340f2.png)

### Delete

- `删除笔记本` on the empty notebook `审批流测试 1207` opened a modal
  `删除笔记本？` with the text
  `“审批流测试 1207”及其中的笔记将移到回收站。` After the confirm click the
  header changed from `4 个笔记本` to `3 个笔记本`, and the notebook left the
  list.
- `删除笔记` on `Action 笔记（改名）` opened a modal `删除笔记？` with
  `“Action 笔记（改名）”将移到回收站。` After the confirm click the notebook
  showed `0 条笔记` and `这个笔记本还是空的`.
- Both paths ask before they delete. The page has no trash view, so the test
  stops at the page state; it does not read Joplin's trash in the database.

Screenshots: [after the notebook delete](https://assets.lorasys.de5.net/temp/del-result-2026-12-07T12-21-33-179Z-6ccf62faec1d.png),
[after the note delete](https://assets.lorasys.de5.net/temp/del-note-2026-12-07T12-23-30-288Z-4a4e738bd458.png)

### Concurrent writers

- Four `create_note` calls ran in parallel with `&` and `wait`. Each returned
  `ok` with a unique id (`9aff5cfc…`, `25fb435a…`, `acfb73ed…`, `af504b20…`).
  `search_notes` for `并发` returned `total: 4`, and the page changed from
  3 to 7 notes without a reload.
- Their `updatedTime` values increase monotonically (`1796642134304`,
  `1796642134329`, `1796642134348`, `1796642134349`), which matches the
  serialized engine calls.
- Two parallel `create_notebook` calls with title `并发笔记本` both returned
  `ok`; a third sequential call also returned `ok`. The action description says
  "Fails when a notebook with the same title already exists", but
  `engine/host.cjs:805` calls `Folder.save` directly and no duplicate check
  exists. The page then showed three notebooks with the same title.

Screenshot: [after the concurrent calls](https://assets.lorasys.de5.net/temp/concurrency-ui-2026-12-07T12-10-33-116Z-eb24e645a9e6.png)

This was an open defect in the delivered package: the action text promised a
check that the code did not make. It is fixed on `main`; the released `v1.0.0`
package still has the old behavior, and the fix ships with the next build.

### Chinese file name

A 70-byte PNG named `中文图片测试.png` was pushed into the guest and attached
through the real `添加附件` picker (Ctrl+L, path, Enter). The upload posted and
a second attachment appeared.

- The resource title and the note body show
  `ä¸­æå¾çæµè¯.png` in the page.
- SQLite stores the resource title as `C3A4C2B8C2AD…`, the UTF-8 encoding of
  the mojibake string. The value is double-encoded before it reaches the
  database.
- Cause: `src/frontend/api.js:101` sends the file name in `x-file-name`, and
  `src/backend/http/routes.js:140` reads it with `request.headers.get`, which
  decodes header bytes as Latin-1. The engine then stores that string.
- `attach_image` and drag-and-drop use the same `uploadBytes` path, so every
  upload route corrupts a non-ASCII name.

Screenshot: [two mojibake attachments](https://assets.lorasys.de5.net/temp/zh-native-mojibake-2026-12-07T12-10-42-899Z-11bd6cecc44f.png)

This was an application defect in the delivered package. It is fixed on `main`:
the page sends a percent-encoded name and the backend decodes it. The released
`v1.0.0` package still corrupts the name; the fix ships with the next build.

### Fix verification — 2026-12-07

Both fixes are on `main`. They were checked on `acam-lab` before merge:

- `node --test tests/engine/host.test.mjs`: `27 pass, 0 fail`. The new case
  creates a notebook, gets `ECONFLICT` for the same title under the same
  parent, accepts the same title under another parent, and accepts the title
  again after the first notebook is deleted.
- `bun test tests/backend`: `47 pass, 0 fail`. The new cases upload
  `中文图片测试.png` with a percent-encoded header and read the title back from
  the note, and reject a header that fails to decode.
- A build of this tree installed as `joplin-fix-test` in the guest attached
  `中文图片测试.png` through the real picker. The note body, the image alt text,
  the attachment link, and the attachment row all show `中文图片测试.png`. The
  application id `joplin-fix-test`, its package, and its storage were removed
  after the check; the released app was not touched.

Screenshot: [after the fix](https://assets.lorasys.de5.net/temp/fix-after-2026-12-07T13-03-51-398Z-45d942b4dd10.png)

### Native file picker automation

- `添加附件` opens `Joplin: 打开` (`xdg-desktop-portal-gtk`). `acdev inspect`
  reports no elements: "this session has no AT-SPI". `acdev choose open`
  refuses with "this backend asks the portal, it cannot be answered
  beforehand (host windows only)".
- Keyboard input does reach the dialog. `acdev input desktop` with Ctrl+L, the
  path typed in segments, and Return completed the upload and produced the
  POST. A single `text` event with a mixed path arrived out of order; typing
  `/tmp/`, the Chinese name, and `.png` as three events worked.
- The file must exist inside the guest. A host-only path fails in
  `acde_manager::server::files::lend` with `No such file or directory`, and the
  page receives no file.
- `acdev drop joplin <file>` printed `dropped 1 file`, but the page received no
  drop event and sent no POST, with the file present in the guest. The
  drag-in path is therefore still unverified with acdev 1.2.3.

Screenshots:
[picker with the Chinese path](https://assets.lorasys.de5.net/temp/picker8-2026-12-07T12-11-00-604Z-2a420a379b01.png),
[attachment after the picker](https://assets.lorasys.de5.net/temp/zh-native-mojibake-2026-12-07T12-10-42-899Z-11bd6cecc44f.png)

### Butler natural language and approval

Natural language:

- The real Super panel opened from the top bar and accepted
  `用 Joplin 建一个笔记本，标题是总管实测`.
- The turn failed with `没能完成这次请求：总管这一轮出错了，请再试一次。`
  The model menu then showed `pi 无可用模型`. The guest has no model service,
  so a natural-language turn cannot run here. This is an environment limit,
  not a Joplin result.

Screenshots:
[Super error](https://assets.lorasys.de5.net/temp/super-error-2026-12-07T12-11-10-742Z-e2ba1196027e.png),
[no model](https://assets.lorasys.de5.net/temp/super-no-model-2026-12-07T12-11-20-458Z-08218d9e4fc4.png)

Approval:

- The six delivered actions are `risky` or `readOnly`, so the system agent
  auto-approves them (rule 33) and records an audit id without a confirm page.
  Example: `a-2026-12-07-000044`.
- To exercise the click page, a test build was made in the guest from this
  repository with two changes: app id `joplin-approval-test`, and
  `update_note` marked `"destructive": true`. `acdev build` and
  `acdev install` created a separate app; it was uninstalled after the test.
  The released package and Tag were not touched.
- `acdev action joplin-approval-test update_note …` produced `operate-58`.
  The confirm page showed `app.operate`, app `joplin-approval-test`, action
  `update_note`, `risk_kind destructive`, and the buttons `拒绝` / `允许`.
- `允许`: the action returned the updated note (`title: 审批后`, exit 0).
  Audit `a-2026-12-07-000061` records `verdict=waiting_human … rule=34`, then
  `granted: a person said yes`. `acdev explain` ends with
  `action: click (rule 34)`.
- `拒绝`: the action returned `{"code":"denied","message":"the person said no"}`
  with exit 1, and the note title stayed `审批后`. Audit
  `a-2026-12-07-000064`.

Screenshot: [confirm page before the click](https://assets.lorasys.de5.net/temp/approval1-2026-12-07T12-11-05-766Z-4dc05d32cc67.png).
The capture for the deny run has the same pixels, so only one link is given.

### License texts

The released archive (`sha256 cd0418ba…`) was extracted again and scanned:

- 699 installed packages: 579 ship a license file, 113 declare a `license`
  field only, and 4 real packages have neither (`node-bitmap`, `tkwidgets`,
  `format`, `querystring`). Two more hits are example directories inside
  `@mapbox/node-pre-gyp` and `github-from-package`.
- No file in the package contains the AGPL text; 4 packages declare AGPL.
- The archive top level is `backend/`, `web/`, and `package.json`. There is no
  `LICENSE`, `COPYING`, or `THIRD_PARTY_NOTICES.md`.
- LGPL text appears only in `node-notifier/vendor/snoreToast/LICENSE`. The
  libvips and sharp variants ship none.

These gaps need a build change and a new Release. The delivered package is
unchanged.

## What these rounds do not prove

- The native export dialog was not driven. The native folder picker was, with
  keyboard input; see the supplement above.
- Delete, failure, and concurrent-writer paths were covered by the supplement
  above, not by the three release rounds.
- The natural-language Butler turn cannot run in this environment because the
  guest has no model service. The approval click page was proven with a
  temporary test build; see the supplement above.
- The rounds used the `6f3c17c` artifact; the `88f727c` artifact was only
  compared by digest (docs-only delta). The published `v1.0.0` package was
  first installed in three rounds on the same guest; the “Fresh profile,
  release package” section above adds one run on an empty app-data directory.

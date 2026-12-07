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

## What these rounds do not prove

- The native folder picker and the native export dialog were not part of these
  rounds; both need a real click on a GTK dialog that exposes no AT-SPI nodes.
- No delete, failure, or concurrent-writer path was exercised in these rounds.
- The rounds used the `6f3c17c` artifact; the `88f727c` artifact was only
  compared by digest (docs-only delta). The published `v1.0.0` package was
  installed in three more rounds on the same guest, not on a virgin one.

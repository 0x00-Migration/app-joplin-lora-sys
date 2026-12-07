# Joplin for Dopame OS

把 Joplin 的引擎完整装进一个 Dopame OS 应用：应用自带 Node.js 与 Joplin 引擎，页面、Bun 后端和引擎在本机运行，不依赖远程服务。

- 迁移等级：B
- 应用 id：`joplin`
- 自评：65 / 65（按官方评分表；最终以人工审核为准）
- 目标平台：Dopame OS Linux x86_64

## 原项目

| 项目 | 内容 |
| --- | --- |
| 名称 | Joplin |
| 地址 | https://github.com/laurent22/joplin |
| 参考版本 | `v3.7.24`，提交 `20301fdae662c52eae22ba6b2f008e83a00fd5bf` |
| 随包引擎包 | `joplin@3.7.1`（CLI）与 `@joplin/lib@3.7.4` |
| 作者 | Laurent Cozic |
| 许可证 | AGPL-3.0-or-later，见 `LICENSE` 与 `docs/licenses/joplin-LICENSE.txt` |

本应用不是 Joplin 桌面版；它复用 Joplin 的引擎和数据模型，不使用 Joplin 的图标或商标。

## 改了什么

上游源码不改写，也没有补丁文件；所有改动都是本仓库的适配层：

| 改动 | 位置 | 为什么 |
| --- | --- | --- |
| 无界面引擎宿主：用 `BaseApplication` 加载 `@joplin/lib`，以 NDJSON 在 stdio 上收发请求，是 profile 的唯一写入者 | `engine/host.cjs` | Dopame 应用不能运行 Electron 主进程；上游模型需要由同一进程串行写入 |
| Bun 后端：`/api` HTTP 接口、单引擎进程管理、请求串行化、超时与重启、JEX 导出、健康检查路由 | `server.ts`、`src/backend/` | 页面只能通过 HTTP 访问引擎；避免并发写数据库 |
| 三栏页面：笔记本、笔记、实时 Markdown 预览、保存状态、搜索、标签、附件、导出、中英文、健康检查 | `index.html`、`src/frontend/` | 用 Dopame 页面替换 Electron 渲染层 |
| 六个总管功能：声明与页面处理函数 | `acde.config.jsonc`、`src/frontend/actions.js` | 让总管按自然语言调用应用 |
| 运行时打包：固定 Node 22.23.4 与 Joplin npm 树，构建时下载并校验 | `scripts/fetch-runtime.sh`、`scripts/runtime-package*.json` | 干净机器上没有 Node 和 Joplin，必须随包携带 |
| 四个审计功能：链接健康、附件完整性、标签使用、重复笔记 | `engine/host.cjs`、`src/backend/http/routes.js`、`src/frontend/main.js` | 比赛要求的新功能，全部只读、离线 |

## 服务

随包带的：

| 服务 | 版本 | 通信方式 |
| --- | --- | --- |
| Joplin 引擎（`joplin` + `@joplin/lib`） | 3.7.1 / 3.7.4 | 由 Bun 后端作为子进程启动，stdin/stdout 上的 NDJSON；没有套接字，没有监听端口 |
| Node.js 运行时 | 22.23.4 linux-x64 | 与引擎同目录，由后端直接启动 |

现场安装的服务：无。应用不依赖外部服务，也没有账号、遥测或同步配置。

数据位置：`ACDE_APP_DATA/profile`（Joplin 数据库与 `resources/`），导出文件在 `ACDE_APP_DATA/exports`。

## 核心功能怎么验

前置：在 Dopame OS 上安装 `v1.0.0` 包并打开应用。左下角显示“引擎已就绪 · Joplin 3.7.1”后再操作。

1. **新建笔记本和 Markdown 笔记**
   - 左栏点“新建笔记本”，输入名称，点“创建笔记本”。
   - 点“新建笔记”，把标题改掉，在正文输入 Markdown（标题、列表、加粗、行内代码）。
   - 应该看到：笔记本出现在左栏并显示笔记数；右侧“预览”渲染标题、列表、加粗和行内代码；顶部显示“已保存”。

2. **加标签并按标签筛选**
   - 在笔记下方的“添加标签”输入框输入标签名，点“添加”。
   - 在顶部“搜索笔记”输入 `tag:标签名`，点“搜索”。
   - 应该看到：笔记出现 `#标签名`；结果栏显示“`tag:标签名` 的搜索结果 · N 条结果”，只列出带该标签的笔记；多篇笔记使用同一标签时全部列出。

3. **插入一张图片附件**
   - 点“添加附件”并在系统文件选择器里选一张图片；或把图片文件直接拖进窗口。
   - 应该看到：正文出现 `![文件名](:/资源id)`；右侧“附件”区显示文件名和大小；预览显示图片；关闭并重新打开应用后附件仍在。

4. **全文搜索找到笔记**
   - 在“搜索笔记”输入正文里独有的词，点“搜索”。
   - 应该看到：结果栏显示命中数量，列表包含目标笔记；点结果可打开该笔记并显示正文。

本仓库记录的验收：2026-12-07 在 `acam-lab` 的 Dopame OS 客机上，用发布包 `v1.0.0` 删除旧数据后全新安装，按上面四步走了两遍（第二遍在关闭并重新打开应用后创建新笔记本和笔记）。两遍都通过；标签筛选第一遍 1 条、第二遍 2 条，全文搜索两遍各 1 条。记录与截图见 `docs/core-acceptance.md` 的“Fresh profile, release package”一节。

## 新功能

四个功能都在“健康检查”面板里，只读、离线，不修改笔记。外部 `http(s)` 链接不在检查范围内；链接检查只看 Joplin 内部链接（`:/<id>` 与 `joplin://<id>`）。

1. **失效链接检查**：找出指向已删除笔记或缺失资源的内部链接。
   - 验证：打开“健康检查”，看“失效链接”显示“0 条失效 · 已检查 N 条笔记”。要制造一条坏链，可在另一篇笔记里写入 `[坏链](:/` 加 32 个不存在的十六进制字符 `)`，保存后重新打开面板，坏链会被列出。

2. **附件完整性**：对比资源记录与 `resources/` 里的文件，报告缺失文件、大小不符和孤立文件。
   - 验证：正常状态下“附件”区显示资源数、0 个缺失、0 个大小不符、0 个孤立文件。要看到异常，可在 profile 的副本上删除一个资源文件，再打开面板。

3. **标签使用**：统计未使用标签和未加标签的笔记。
   - 验证：添加一个不用于任何笔记的标签，打开“健康检查”，应看到“1 个标签 · 1 个未使用”；给笔记加标签后未使用数减少。

4. **重复笔记**：按标题与正文（忽略大小写和多余空白）分组，列出完全重复的笔记。
   - 验证：在同一笔记本创建两篇标题和正文相同的笔记，打开“健康检查”，应看到“1 组 · 2 条重复笔记”并列出标题。

`docs/new-features-plan.md` 记录范围与取舍；后端路由有测试覆盖。

## 总管

**总管能操作**：页面的主要控件都有可访问名称和角色，`acdev inspect` 能看到“新建笔记本”“新建笔记”“添加标签”“添加附件”“搜索笔记”“健康检查”等名称；总管按这些名字定位控件。

**总管能调用**：`acde.config.jsonc` 声明了六个功能，页面通过 `acde:actions` 的 `actions.handle(name, fn)` 登记处理函数。六个功能覆盖四条核心功能。

| 功能 | 用途 | 参数 | 返回 |
| --- | --- | --- | --- |
| `create_notebook` | 新建笔记本 | `title` | `id`、`title` |
| `create_note` | 在指定笔记本新建 Markdown 笔记 | `title`、`body`、`notebookId` 或 `notebookTitle`、`isTodo` | `id`、`notebookId`、`title` |
| `update_note` | 修改笔记标题、正文或待办状态 | `noteId`、`title`、`body`、`isTodo` | `id`、`title`、`updatedTime` |
| `tag_note` | 给笔记加标签或移除标签 | `noteId`、`tag`、`action`（`add`/`remove`） | `noteId`、`tag`、`tagged` |
| `attach_image` | 把 base64 图片存为资源并插入正文 | `noteId`、`fileName`、`mimeType`、`dataBase64` | `noteId`、`resourceId`、`markdown` |
| `search_notes` | 跨笔记本搜索标题和正文 | `query`、`limit` | `items`、`total` |

本地调用示例（2026-12-07 在发布包上实际执行）：

```bash
acdev action joplin create_notebook '{"title":"Action 检查 1207"}'
# {"ok":true,"output":{"id":"67925251bfa84613a4e6dc9e709f3ac2","title":"Action 检查 1207"},"untrusted":true}

acdev action joplin create_note '{"title":"Action 笔记","body":"由总管 Action 创建。","notebookTitle":"Action 检查 1207"}'
# {"ok":true,"output":{"id":"dacf37ff82984390ba5dd04c12c16e2b","notebookId":"67925251bfa84613a4e6dc9e709f3ac2","title":"Action 笔记"},"untrusted":true}

acdev action joplin update_note '{"noteId":"dacf37ff82984390ba5dd04c12c16e2b","title":"Action 笔记（改名）"}'
acdev action joplin tag_note '{"noteId":"dacf37ff82984390ba5dd04c12c16e2b","tag":"action","action":"add"}'
acdev action joplin attach_image '{"noteId":"dacf37ff82984390ba5dd04c12c16e2b","fileName":"action.png","mimeType":"image/png","dataBase64":"<base64>"}'
acdev action joplin search_notes '{"query":"总管 Action"}'
```

执行后打开着的窗口直接显示新笔记本、改名后的笔记、`#action` 标签和图片附件，无需刷新。`acdev action` 不经过总管审批；真实总管会按 `toolRisk` 决定是否请用户确认。

## AI 工具

- Claude Code（Anthropic）：主开发、代码审查、验收与文档。
- WorkBuddy AI DeepSeek V4.1 Flash：六个并行子 worktree 的实现任务。
- 修订与文档由上述代理生成，命令输出和截图均来自真实运行。

## 安装

发布包：https://github.com/0x00-Migration/app-joplin-lora-sys/releases/download/v1.0.0/joplin-v1.0.0.acde.tar.gz

| 项目 | 值 |
| --- | --- |
| 大小 | 104,984,729 字节 |
| SHA-256 | `cd0418ba074c657a8e6d0f1a1641b94551d0ee2ed948e4f86a12ce8e9c5a765c` |

```bash
sha256sum -c SHA256SUMS
mkdir joplin && tar -xzf joplin-v1.0.0.acde.tar.gz -C joplin
acdev install joplin
acdev open joplin
```

`SHA256SUMS` 与包在同一个 Release 里。安装后应用数据在 `ACDE_APP_DATA` 下，首次打开会自动创建 profile。

## 构建与测试

Linux x86_64：

```bash
bun install
scripts/fetch-runtime.sh          # 下载并校验 Node 22.23.4 与 Joplin 引擎
acdev check --platform linux
scripts/engine-smoke.sh           # 真实引擎：初始化、增删改查、标签、附件、搜索、导出
node --test tests/engine/host.test.mjs
bun run test                      # 全部引擎测试
bun test tests/backend
acdev test e2e --timeout 180000 --workers 1
acdev build                       # 产物在 .acde/
```

`acde.config.jsonc` 的 `backend.files: ["engine"]` 把引擎运行时放进包；`docs/architecture.md` 是模块之间的契约。

## 证据

- 主分支 CI（审计合并）：`47802190825`，提交 `6875040`，成功；Artifact `package-687504044a0210164d98269942ec94aaf68dfbf9`，117,089,149 字节，保留到 2027-01-06。
- 文档审计不改产物：审计前 `f085224` 与合并后 `6875040` 的 CI artifact 逐项一致（19,570 项，中央目录 manifest SHA-256 `55990094…`）。
- 发布流程：`47786006146`，标签 `v1.0.0`，提交 `3e33f58`，成功。
- CI 产物三轮安装验收：`docs/core-acceptance.md`（运行 `47766371867`，产物 SHA-256 `21f9eb8d…`）。
- 发布包三轮回归与全新 profile 两遍走查：`docs/core-acceptance.md`。
- 总管语义操作与 Actions 记录：`docs/evidence/semantic-e2e-guest.md`、`docs/evidence/actions-guest.md`。
- 许可证审计：`docs/license-audit.md`；第三方声明：`THIRD_PARTY_NOTICES.md`。
- 本次全新安装的截图（R2 临时对象，90 天）：
  - 第一遍标签筛选：https://assets.lorasys.de5.net/temp/guest-p1-tag-2026-12-07T10-13-41-112Z-9a25c89c422a.png
  - 第一遍全文搜索：https://assets.lorasys.de5.net/temp/guest-p1-search-2026-12-07T10-13-49-016Z-3af6a3b97509.png
  - 第一遍健康检查：https://assets.lorasys.de5.net/temp/guest-p1-health-2026-12-07T10-13-56-749Z-81e3927731da.png
  - 重启后的第二遍：https://assets.lorasys.de5.net/temp/guest-p2-final-2026-12-07T10-14-02-595Z-aede3049e94d.png
  - 第二遍标签筛选（2 条）：https://assets.lorasys.de5.net/temp/guest-p2-tag2-2026-12-07T10-14-09-383Z-a36e64fd8ea7.png
  - 两遍之后的健康检查：https://assets.lorasys.de5.net/temp/guest-p2-health-2026-12-07T10-14-18-293Z-255dd497e519.png
  - Actions 调用后的页面：https://assets.lorasys.de5.net/temp/guest-p2-actions2-2026-12-07T10-14-26-059Z-07d71681d505.png

## 已知限制与未验证项

- 65 / 65 是按公开评分表的自评，最终分数由人工审核决定。
- 真实总管的自然语言入口可以打开并接收请求，但客机没有模型服务（菜单显示 `pi 无可用模型`），这一轮返回“总管这一轮出错了”；自然语言调用因此未完成。动作层和审批流已另行验收：交付的六个动作是 `risky`/`readOnly`，系统代理按规则 33 自动放行并写审计记录；用测试构建把 `update_note` 标为 `destructive` 后，规则 34 的确认页可以允许或拒绝，两边结果和审计记录都已在客机复现。
- 系统文件选择器可以自动化：`添加附件` 打开 portal 对话框后，用 `acdev input desktop` 发送 Ctrl+L、路径和回车即可完成上传；文件必须先在客机内。`acdev drop` 没有把文件交给页面（页面没有收到 drop、没有上传请求），所以“拖入窗口”路径仍未走通。
- 中文文件名乱码已修复：原因是页面把文件名放在 `x-file-name` 头里，后端按 Latin-1 读取，UTF-8 文件名被双重编码。现在页面发送百分号编码的文件名，后端解码后再交给引擎；接口会拒绝无法解码的头。已发布的 `v1.0.0` 包仍带此缺陷，修复随下一次构建生效。
- 删除路径已验证：删除笔记本和笔记都会先确认，再进入回收站，计数同步更新。失败路径已验证：杀掉引擎后下一次请求会自动重启引擎并完成写入；引擎无法启动时页面显示“无法创建笔记。”和“引擎出错：Engine runtime missing…”，点“重启引擎”恢复。并发路径已验证：4 个并行 `create_note` 得到 4 个唯一 id，页面从 3 条变为 7 条。并发同名 `create_notebook` 原先会全部成功；现在同目录下的同名笔记本返回 `ECONFLICT`，与动作描述一致。已发布的 `v1.0.0` 包仍带旧行为，修复随下一次构建生效。
- Release 包内没有 AGPL 许可证文本；699 个 npm 包里 113 个只有 `license` 字段没有文本，4 个真实包既无字段也无文本（`node-bitmap`、`tkwidgets`、`format`、`querystring`）；未使用的 musl `sharp`/libvips 变体也被打包。详见 `docs/license-audit.md`。这些问题需要改构建后重新发版才能修复；本次只做文档审计，未改包。
- 截图链接是 R2 临时对象，90 天后失效；文档里的命令可以重新生成同样证据。
- 只支持 Linux x86_64。同步、端到端加密、插件、Web Clipper 等上游桌面功能不在迁移范围。
- 按标签筛选使用 Joplin 的搜索语法 `tag:名称`，没有单独的标签侧栏。

## 交付状态

`v1.0.0` 已发布，Tag 与 Release 不再改动。2026-12-07 的文档审计补齐 README、许可证说明和验收记录，通过 docs-only PR 合入主分支；主分支 CI 通过后冻结项目。审计不改变构建产物，也不重新发版。

# dsh-gui-tweaks

一个组合包，装着五件 Web GUI 增强功能。前四件合并前是四个独立包
（`dsh-file-filter` / `dsh-browser-bookmarks` / `dsh-session-delete` /
`dsh-sidebar-swap`），第五件是后加的；现在它们共用一行 Loader 条目和一份客户端
bundle。

| 功能 | Config 字段 | 默认 | 宿主半边 | 浏览器半边 |
|---|---|---|---|---|
| 文件过滤：@ 补全 + 右侧栏「文件」树按 gitignore 规则隐藏文件 | `fileFilter` | 开 | 包 `fileReferences.list` / `workspaceFiles.list`，另拦 `/sidebar/api/fs.tree` | 无（界面就是包页面的配置表单） |
| 右侧栏「书签」标签页 | `bookmarks` | 开 | `/api/browser-bookmarks/*` + `browser-bookmarks.json` | 标签页类型 + 会话头按钮 |
| 会话行（含已归档会话）的删除按钮 | `sessionDelete` | 开 | `/api/session-admin/delete`；包 `sessionQuery.listSessions` / `searchSessions` 把删掉的 id 从列表与搜索里滤掉 | CSS-module 后缀 + fiber 定位插按钮；删成功后另用 CSS 藏掉兜底的行 |
| 左右两栏整体对调 | `sidebarSwap` | 开 | 无 | 改 AppFrame 三列网格 + 「设置 → 通用」开关 |
| 工作区目录在系统文件管理器里打开 | `workspaceReveal` | 开 | 无（复用官方 Session Remote 的 `openWorkspacePath`） | 工作区行「...」菜单里补一项 |
| 排除表（`fileFilter` 用） | `exclude` | `['*.meta']` | 判定器 | 同一张表单 |

## 「在文件管理器中打开工作区」是怎么接的

工作区行（`dsh` / `monkey` / `fish-pet` 那几行）的「...」菜单由 ui-workspace 直接
写死两项（重命名 / 删除工作区），**没有 slot**，所以这一项是补到菜单 DOM 上的：

- 新菜单出现时（`MutationObserver`，只在新节点里含 `button[role="menuitem"]` 时才扫），
  克隆同一菜单里的一个菜单项 —— 这样主题类名、悬停样式、`role="menuitem"` 全都跟着
  走；换掉文案与外链箭头图标，插在带 `*_danger` 类的那一项（删除工作区）之前。
- 工作区目录从 React fiber 上读：菜单项 fiber 往上，**最近的**行 props 是
  `ProjectRowItem` 的 `group.cwd`（绝对路径）就用它；最近的若是会话行的 `node.id`，
  说明这是会话菜单，直接跳过（会话行在工作区分组之下，再往上也能撞见工作区的
  `group`，所以只认最近的第一个）。
- 点击在捕获阶段拦下并 `stopPropagation`（React 的委托监听挂在 portal 容器
  `document.body` 上，冒泡阶段才轮到它），然后关菜单、调 RPC。
- 打开动作走官方 Session Remote 的 `openWorkspacePath({ path, action: 'reveal' })`：
  宿主先校验这个路径，再交给桌面文件管理器定位（Windows 资源管理器 / macOS 访达 /
  Linux 的 xdg-open）。**本包宿主半边没有为此新增任何路由。**
- 失败（部署没有桌面、路径已失效）弹一条 4 秒的提示条，不静默。

`installWorkspaceReveal` 上挂了一个测试钩子 `apply.__test.workspacePathOf`，供
`tools/smoke.mjs` 用假 fiber 链钉住「由最近的行 props 决定」这条规则。

## 「删除会话」为什么删完还要自己藏行

宿主 `session.list` 返回的是 **`attached ∪ persisted`**（`dsh-api-session-controller`
的 `list.ts` 原话是 "every visible attached and persisted Session"），而 attach 过的
Session 只在**宿主进程结束**时才消失。所以 0.2.x 之后，只删掉
`sessions/<project>/<sessionId>/` 与 `storages/session_projcache/sessions/<id>.json`
已经不足以让会话消失 —— 侧栏那一行还在，刷新页面也还在，**内容搜索照样能命中**
（搜索索引把 live Session 收在 `temp.live_docs` 里，和磁盘无关）。浏览器插件拿不到
detach 的能力（`AgentHandle.dispose()` 只给创建者），所以分两层收：

宿主一层（正解，管列表也管搜索）：`lib/features/session-delete.js` 把删掉的 id 记在
模块级集合里，用 `ctx.inject(['sessionQuery'], …)` 包住 `listSessions` 与
`searchSessions` 两个方法，把它们的结果里这些 id 剔掉。这是唯一的公共收口：
`list.ts` 先问 `sessionQuery.listSessions()` 要可见 id，再拿同一个 provider 的
`searchSessions()` 结果，`!visibleIds.has(hit.header.id)` 的命中直接丢，所以过滤
列表就等于过滤搜索。集合只在宿主进程内有效 —— 正好对上它替代的那个 attachment；
进程重启后日志和 attachment 都不在了，也就不需要过滤。包装在卸载时恢复原方法
（原地字段写回、原型方法则删掉影子字段）。

浏览器一层（兜底）：删成功（含宿主返回 `not-found`，即日志已经不在了）就把这个 id 记进
`localStorage['dsh-session-delete:hidden']`，并生成一条
`[data-row-key="session:<id>"]{display:none!important}` 规则；行在任何一次重渲染和
刷新之后都不再出现，插件卸载时规则随之撤掉。宿主那层没装上（或旧版本没有
`sessionQuery`）时，至少行不会回来。

历史遗留的「日志已删、行还在、还能搜到」的会话，再点一次删除即可（宿主返回
not-found 也算成功，会同时进两张表）。真正干净的修法是上游提供 `session.delete`，
把这套过滤搬进内核。

`tools/verify-session-delete.mjs` 用一个能跑 `[class*=…]` / `[data-…]` 选择器的迷你
DOM 驱动真实流程：插按钮 → 确认 → 成功藏行；`not-found` 也藏行；被拒时才留在原地并
显示原因。`tools/smoke.mjs` 则钉住宿主那层：删掉的 id 从 `listSessions` 与
`searchSessions` 一起消失、被拒（运行中）时不过滤、卸载后方法恢复。

## 为什么只有一个开关，五个功能还是能分别关

一个包只能有一个客户端入口：client-modules 里 entry id == 包名、一个包一份
bundle，两行同名 Loader 行会直接判错（`package X resolves from multiple active
Loader sources`）。所以合并的代价就是**组合包只有一行、插件管理器里只有一个总开关**。

包内的 `Config` 布尔字段把这份粒度补回来了：

- 宿主半边（`lib/index.js`）按字段装载 —— `fileFilter` / `bookmarks` /
  `sessionDelete` 关掉就不挂对应路由与包装器。这几个字段**故意不标 volatile**，
  所以拨开关会让 Loader 重挂这一行、宿主侧随之增删。
- 浏览器半边（`lib/client.js`）订阅同一条配置 store，就地用 `ctx.plugin(...)`
  挂 / 卸四个浏览器功能（`fileFilter` 没有浏览器半边，`sidebarSwap` /
  `workspaceReveal` 是纯浏览器功能）。关掉 `sidebarSwap` 时「设置 → 通用」那一行
  会一起消失，关掉 `workspaceReveal` 时工作区菜单里的那一项不再出现。
- 包页面上的配置表单**永远挂载**：否则开关关掉之后再没有地方打开它。

`exclude` 仍标 volatile（同合并前的 file-filter）：改规则只换判定器，不重挂。

## 改代码

浏览器半边是拼出来的：

```
src/client.shell.js                    客户端条目壳（配置表单常驻 + 按开关挂载）
lib/features/bookmarks.client.js       四个浏览器功能，各自是一个 IIFE 常量
lib/features/session-delete.client.js
lib/features/sidebar-swap.client.js
lib/features/workspace-reveal.client.js
lib/features/config-form.client.js     包页面配置表单 + 设置命名空间探测
        ↓ node tools/build-client.mjs
lib/client.js                          产物，随包提交，不要直接编辑
```

宿主半边直接改 `lib/index.js` 与 `lib/features/*.js`，没有构建步骤。

```
node tools/build-client.mjs           # 重新拼 lib/client.js
node tools/build-client.mjs --check   # 只检查产物是否过期
node tools/smoke.mjs                  # 冒烟测试：宿主路由/过滤 + 客户端挂载/开关
node tools/verify-session-delete.mjs  # 行为测试：删除 → 藏行 / not-found / 被拒
```

`tools/smoke.mjs` 用桩 context 跑两半：宿主侧按开关核对四条路由、两个包装器与
`.meta` 过滤；客户端侧用桩 React/DOM 执行 `lib/client.js`，核对配置表单注册、
三个浏览器功能的挂载 / 卸载，以及拨开关后的即时响应。改完功能跑一遍再安装。

## 迁移自哪个包

| 原来 | 现在 |
|---|---|
| `plugins/file-filter`（`dsh-file-filter`） | `lib/features/file-filter.js` + `lib/ignore-rules.js`，Config 的 `exclude` / `fileFilter` |
| `plugins/browser-bookmarks` | `lib/features/bookmarks.js` + `bookmarks.client.js`，`browser-bookmarks.json` 文件名不变 |
| `plugins/session-delete` | `lib/features/session-delete.js` + `session-delete.client.js` |
| `plugins/sidebar-swap` | `lib/features/sidebar-swap.client.js`（本来就没有宿主逻辑） |

顺手修掉一处旧默认值：`DEFAULT_EXCLUDE` 从 `['.meta']` 改成 `['*.meta']`。排除表是
gitignore 语义，无斜杠模式匹配的是**名字**，`.meta` 只命中恰好叫 `.meta` 的文件，
`a.meta` 不在此列 —— 旧默认值其实一直空转，真正生效的是 profile patch 里那份
`*.meta`。合并包按文档意图改成了后缀写法。

## 安装

包放进 `plugins/gui-tweaks/`，在 profile 的 `package.json` 里加依赖
`"dsh-gui-tweaks": "link:./plugins/gui-tweaks"`，`node_modules` 里出现同名链接，然后：

```
plugin_manager { action: "install_bundle", target: "dsh-gui-tweaks" }
```

行 id 是 `gui-tweaks`；profile patch 里对这个 id 的 config 覆盖（排除表等）照常生效。

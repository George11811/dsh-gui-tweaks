# dsh-gui-tweaks

一个组合包，装着六件 Web GUI 增强功能。前四件合并前是四个独立包
（`dsh-file-filter` / `dsh-browser-bookmarks` / `dsh-session-delete` /
`dsh-sidebar-swap`），后两件是后加的；现在它们共用一行 Loader 条目和一份客户端
bundle。

| 功能 | Config 字段 | 默认 | 宿主半边 | 浏览器半边 |
|---|---|---|---|---|
| 文件过滤：@ 补全 + 右侧栏「文件」树按 gitignore 规则隐藏文件 | `fileFilter` | 开 | 包 `fileReferences.list` / `workspaceFiles.list`，另拦 `/sidebar/api/fs.tree` | 无（界面就是包页面的配置表单） |
| 右侧栏「书签」标签页 | `bookmarks` | 开 | `/api/browser-bookmarks/*` + `browser-bookmarks.json` | 标签页类型 + 会话头按钮 |
| 会话行（含已归档会话）的删除按钮 | `sessionDelete` | 开 | `/api/session-admin/delete`；包 `sessionQuery.listSessions` / `searchSessions` 把删掉的 id 从列表与搜索里滤掉 | CSS-module 后缀 + fiber 定位插按钮；删成功后另用 CSS 藏掉兜底的行 |
| 左右两栏整体对调 | `sidebarSwap` | 开 | 无 | 改 AppFrame 三列网格 + 「设置 → 通用」开关 |
| 工作区目录在系统文件管理器里打开 | `workspaceReveal` | 开 | 无（复用官方 Session Remote 的 `openWorkspacePath`） | 工作区行「...」菜单里补一项 |
| 右侧栏上下分栏（上面网页、下面终端） | 无（开关在「设置 → 通用」，记在本机浏览器） | 开 | 无 | 覆写停靠布局的网格 + 重放分隔条拖动 |
| 排除表（`fileFilter` 用） | `exclude` | `['*.meta']` | 判定器 | 同一张表单 |

## 「上下分栏」是怎么接的

右侧栏本来就能分栏，但分出来是**左右并排**：停靠引擎（`dsh-client-ui-dockkit` 的
`DockLayout`）只接受「一格，或两格横向」。它的数据模型其实两轴都支持
（`SplitAxis = 'row' | 'column'`，几何约束也算过 `column` 的余量），只是侧栏这条渲染
路径没接：根 split 的轴写死 `'row'`，`TabLayout` 按列网格摆位置，分隔条只认横向拖动。

所以这个功能**不碰产品文件**，等它渲染完之后在 DOM 上把布局转 90°：

- 根（`[data-dockkit-split]`）：`grid-template-columns` 换成单列，`grid-template-rows`
  用 `--dsh-stack-split-rows`。行比例**照抄布局自己的两格比例**（inline
  `grid-template-columns` 里那两个 `fr`），所以只有一份真相：拖动还是写回
  引擎的 `sizes`，刷新、撤销、切会话全都跟着原生的走。
- 两个宿主格（`[data-dockkit-host=dock][data-dockkit-column]`）：都收进第 1 列，
  `column=0` 放第 1 行、`column=1` 放第 3 行；中间第 2 行是 0px 的分隔轨。
- 分隔条（`[data-dockkit-divider]`）：挪到第 2 行、`width:auto`（产品给它写死
  `width:0`，横排时只靠一层 8px 伪元素当把手）、画一条水平细线、鼠标变 `row-resize`。
- 拖动：引擎按 `clientX` 算比例。这里在 `window` 捕获阶段吞掉真的 `pointermove`/`up`，
  再重放一份 `clientX = 起点 + 纵向位移 × 宽高比` 的合成事件 —— 竖着拖，比例却落在引擎
  自己的 row 轴上。引擎要是哪天不再管合成事件，拖完会在控制台留一条提示，而不是悄悄
  把两份尺寸写岔（行比例只有一份真相，见上）。
- 「分栏」按钮的图标转 90°，横线表示上下分。

坑（踩过一次，功能整个静默失效）：读 inline 值时**不能认 `minmax(0, …)` 这个形状**。
React 写进去的是 `minmax(0, 0.5fr)`，但 CSSOM 读回来是规范化后的
`minmax(0px, 0.5fr)`（`<length>` 的零值带单位），正则里写死 `0,` 就永远读不出比例、
于是连标记都不敢打，页面上一动不动。现在只数 `fr` 数字（中间那条 `0px` 没有 `fr`，
不干扰），并且**先打标记再解析**——解析失败也照样叠成 50/50，只在控制台喊一声。

侧栏里现有的 tab 类型（浏览器、终端、文件、文档）全都不用改：它们只是被放进不同的
格子里。

**那条「太窄不能分栏」的规则**（踩过一次）：引擎判定够不够分两格用的是
`格宽 / 2 >= fixed + 100`，而 `fixed = 条宽 - 标签区 - 弹簧`——标签条上的固定控件越多
越容易被判太窄。关掉「开始」页之后标签条会多出一个「+」按钮（没有引导页时才画），
正好能把面板挤出这条线：分栏按钮变灰、拖标签的落位也退化成「移入本格」，拖到哪儿都不
分栏。上下分栏时这条规则用错了轴（两格上下排，约束是高度），所以这里把标签条里那个
**不可见的弹簧**用 `transform:scaleX(12)` 放大测量宽度（不改布局、不画面素），
`fixed` 归零，规则退化成「格宽 > 100」。transform 不会触发 ResizeObserver，所以打开
开关后还会给弹簧换一帧 `height:1px`、催引擎重新量一次再还原。

**只有一格时怎么办**：这个功能凭空变不出第二格，所以开关打开的那一次（以及本机第一次
装上它之后）会**替用户按一下产品自己的「分栏」按钮** —— 新格、默认页、余量校验、记账、
持久化全都走产品原路，插件只负责随后的上下叠放。分过一次就记
`localStorage['dsh.stack-split.autosplit']='1'`：用户自己把两格合回一格之后不再插手，
下次想再要两格就关一下开关再打开（或手动点「分栏」）。

**拖标签时的落位**：产品给的两片提示叫「左分栏 / 右分栏」，落位判定也只认 `clientX`。
上下分栏时「上」＝引擎的左、「下」＝右，所以拖动越过某一格时把指针**按这一格的纵向比例
重放**一次（`clientX := 格左 + 纵向比例 × 格宽`），落位自然就变成上/下；标签条上的落位
（插到第几个）不换算，保持原生。两片提示的卡片被改成上下两条，卡片里自带的图标与
「左/右分栏」文案由样式表藏掉，换成画出来的「上半/下半小面板 + 上分栏/下分栏」。
这套东西的作用域是停靠面上的 `data-dsh-stack-mode`，**只有一格时也有**，所以在单格状态
下直接把标签拖到下半片，就能长出下格（上半片则是上格）。产品把停靠面限制在两格，
所以这里是「上/下」而不是「上下左右」四片：再分第三格本来就超出预算。

开关在「设置 → 通用 → 右侧栏上下分栏」，状态记在
`localStorage['dsh.stack-split.enabled']`（缺省开），关掉立刻回到产品默认的左右并排，
不用刷新。`tools/verify-stack-split.mjs` 用迷你 DOM 钉住：认领 → 行比例跟随 → 取消分栏
撤标记 → 拖动重放 → 卸载收回；分栏根的 inline 值一律按**规范化之后的形状**
（`minmax(0px, …)`）喂进去，上面那个坑才算被测试盖住。

四条控制台提示（各只喊一次，便于现场定位）：读不出两格比例、找不到「分栏」按钮、
分栏被余量规则拒绝、引擎不再接受重放的拖动事件。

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

## 为什么只有一个开关，六个功能还是能分别关

一个包只能有一个客户端入口：client-modules 里 entry id == 包名、一个包一份
bundle，两行同名 Loader 行会直接判错（`package X resolves from multiple active
Loader sources`）。所以合并的代价就是**组合包只有一行、插件管理器里只有一个总开关**。

包内的 `Config` 布尔字段把这份粒度补回来了：

- 五个布尔字段**全部标 `.volatile()`**。这不是风格问题：DSH 0.2.3 起设置写入口
  （`dsh-settings` 的 `SettingsForms.write`）只接受 volatile 路径，非 volatile 字段
  会被 `Config field "x" is not volatile` 直接拒绝；而且它下发的表单 schema 是
  `volatileForm(schema)`，**只含 volatile 字段** —— 非 volatile 的开关在包页面上既
  写不进去、也读不到值（一直显示「开」）。0.2.2 时代这套「拨开关让 Loader 重挂这一行」
  的写法到 0.2.3 就只剩「保存失败」。
- 换来的语义：拨开关**不重挂这一行**，值以 live 引用传到 `apply`（`config.x.get()`）。
  宿主三层包装与三条路由都常驻，**每次调用时**读一次开关（`lib/config-flag.js` 的
  `flagOf`）：`fileFilter` 关掉就不再过滤、`bookmarks` / `sessionDelete` 关掉对应的
  路由返回 `404 {error:'disabled'}`。
- 浏览器半边（`lib/client.js`）订阅同一条配置 store，就地用 `ctx.plugin(...)`
  挂 / 卸四个浏览器功能（`fileFilter` 没有浏览器半边，`sidebarSwap` /
  `workspaceReveal` 是纯浏览器功能）。关掉 `sidebarSwap` 时「设置 → 通用」那一行
  会一起消失，关掉 `workspaceReveal` 时工作区菜单里的那一项不再出现。
- 包页面上的配置表单**永远挂载**：否则开关关掉之后再没有地方打开它。

`exclude` 一直是 volatile（同合并前的 file-filter）：改规则只换判定器，不重挂。

第六件（上下分栏）没有宿主 `Config` 字段：它是纯浏览器功能，开关放在「设置 → 通用」
里、记在本机浏览器，所以拨它既不重挂 Loader 行，也不用刷新页面。它跟着组合包的客户端
条目常驻，卸载组合包时一起收回。

## 改代码

浏览器半边是拼出来的：

```
src/client.shell.js                    客户端条目壳（配置表单常驻 + 按开关挂载）
lib/features/bookmarks.client.js       四个浏览器功能，各自是一个 IIFE 常量
lib/features/session-delete.client.js
lib/features/sidebar-swap.client.js
lib/features/stack-split.client.js     右侧栏上下分栏（常驻，自带「设置 → 通用」开关）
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
node tools/verify-stack-split.mjs     # 行为测试：上下分栏的标记 / 行比例 / 拖动重放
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

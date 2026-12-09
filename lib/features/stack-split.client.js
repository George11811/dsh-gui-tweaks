		/**
		 * 右侧栏「上下分栏」：把侧栏里已经分出来的两格，从左右并排改成上下叠放。
		 *
		 * 为什么只能这么做：侧栏的停靠引擎（dockkit 的 DockLayout）写死了「一格或两格横向
		 * 分栏」——根 split 的轴是 row，渲染时按列网格摆位置，分隔条只认横向拖动。它的数据
		 * 模型其实两轴都支持（`SplitAxis = 'row' | 'column'`，几何约束也算过 column 的余量），
		 * 只是侧栏这条渲染路径没接。所以这里不动产品文件，等它渲染完之后覆写：
		 *
		 *   - 根（`[data-dockkit-split]`）：从「一列三轨」改成「一行三轨」，行比例照抄布局
		 *     自己的两格比例（inline `grid-template-columns` 里的两个 fr），于是拖动仍然写回
		 *     同一份布局，刷新后比例还在。
		 *   - 两格的宿主格（`[data-dockkit-host=dock][data-dockkit-column]`）：都收进第 1 列，
		 *     column=0 放第 1 行、column=1 放第 3 行（第 2 行是 0px 的分隔轨）。
		 *   - 分隔条（`[data-dockkit-divider]`）：挪到第 2 行、画成一条水平细线、竖着拖。
		 *   - 拖动：引擎按 clientX 算比例，这里在 window 的捕获阶段吞掉真的 pointermove/up，
		 *     再用一个「clientX = 起点 + 纵向位移 × 宽高比」的合成事件重放。于是竖着拖，比例
		 *     落在引擎自己的 row 轴上——落位、钳制、记账、持久化全是原生的。
		 *
		 * 行比例只有一份真相：根的 inline 列比例。所以这里不自己另存一份纵向尺寸——引擎要是
		 * 哪天不接受合成事件，拖完会在控制台留一条提示，而不是悄悄把两边写岔。
		 *
		 * 全部标记、样式、观察者、监听器在插件卸载时收回；开关记在本机浏览器里（默认开）。
		 */
		const installStackSplit = (() => {
			var h = React.createElement

			/** 样式标签、根上的标记属性、行比例变量、浏览器里的开关。 */
			var STYLE_ATTR = 'data-dsh-stack-split-css'
			var MARK = 'data-dsh-stack-split'
			var ROWS_VAR = '--dsh-stack-split-rows'
			var STORAGE_KEY = 'dsh.stack-split.enabled'
			/** 「本机已经自动分过一次栏」：用户自己把两格合回一格之后就不再插手。 */
			var AUTOSPLIT_KEY = 'dsh.stack-split.autosplit'
			/** 打在整个停靠面（`[data-dockkit-surface]`）上的「上下模式」标记：落位提示要用。 */
			var MODE_ATTR = 'data-dsh-stack-mode'
			/** 弹簧上的一次性记号：只催一次重新测量。 */
			var MEASURE_ATTR = 'data-dsh-stack-measured'
			/** 合成事件的记号：自己的捕获监听器见到它就直接放行。 */
			var SYNTHETIC = '__dshStackSplitSynthetic'
			/** 语言命名空间（设置行用）。 */
			var NS = 'dsh-stack-split'
			/**
			 * 只在这些节点挂载 / 卸载时重扫一遍：分栏根或分隔条出现、消失（分栏 / 合并），
			 * 以及整个停靠面出现（换会话时新面板挂上来，哪怕它只有一格）。
			 */
			var WATCH_SELECTOR = '[data-dockkit-split],[data-dockkit-divider],[data-dockkit-surface]'
			/** 分栏根所在的容器：只在右侧栏里面动手。 */
			var PANEL_SCOPE = '[data-sidebar-right-panel]'

			var zh = {
				title: '右侧栏上下分栏',
				description: '打开时如果侧栏只有一格，顺手把它分成上下两格（新格由产品自己的「分栏」创建）；之后两格永远是上下叠放、分隔条上下拖。关掉就回到产品默认的左右并排。开关记在本机浏览器里。',
				switchLabel: '右侧栏分栏改为上下',
				on: '上下',
				off: '左右',
				// 拖标签时的落位提示：产品只有「左/右分栏」，上下分栏时它们其实是上/下。
				'drop.top': '上分栏',
				'drop.bottom': '下分栏',
			}
			var en = {
				title: 'Stack the right sidebar panes',
				description: 'Turning it on also splits the sidebar once if it still has a single pane (through the product\'s own split control); from then on the two panes stack (page on top, terminal below) and the divider drags vertically. Kept in this browser.',
				switchLabel: 'Stack the right sidebar split vertically',
				on: 'Stacked',
				off: 'Side by side',
				'drop.top': 'Split above',
				'drop.bottom': 'Split below',
			}

			/** 绑定好的命名空间翻译，apply() 时替换。 */
			var boundT = null
			/** 应用的语言服务还没应答时，按浏览器语言兜底。 */
			var browserZh = String((typeof navigator !== 'undefined' && (navigator.language || navigator.userLanguage)) || 'en').toLowerCase().indexOf('zh') === 0

			/** 没有语言服务时用自带词典。 */
			function fallbackT(key) {
				var dict = browserZh ? zh : en
				return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key
			}

			/** 本插件命名空间里的一条文案。 */
			function t(key) {
				return boundT === null ? fallbackT(key) : boundT(key)
			}

			var CSS = `
	/* ---- 设置行：与「左右侧栏互换」那一行同一套行样式 ---- */
	.dshsp_row{border-bottom:.5px solid var(--dsw-alias-border-l2);align-items:center;gap:8px;padding:16px 0;display:flex}
	.dshsp_rowText{flex-direction:column;flex:1;gap:4px;min-width:0;padding-right:48px;display:flex}
	.dshsp_title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:400;line-height:22px}
	.dshsp_desc{color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:400;line-height:18px}
	.dshsp_control{align-items:center;gap:8px;display:inline-flex}
	.dshsp_switch{border-radius:var(--dsw-radius-md);box-sizing:border-box;height:36px;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:13px;line-height:18px;background:0 0;border:0;align-items:center;gap:8px;padding:0 8px;display:inline-flex}
	.dshsp_switch:hover{color:var(--dsw-alias-label-primary)}
	.dshsp_switch:focus-visible{outline:1px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
	.dshsp_track{background:var(--dsw-alias-border-l2);border-radius:9px;width:30px;height:18px;transition:background-color .12s var(--ds-ease-in-out);flex:none;display:inline-block;position:relative}
	.dshsp_track[data-on=true]{background:var(--dsw-alias-state-business-primary)}
	.dshsp_thumb{corner-shape:round;background:var(--dsw-alias-bg-layer-1);border-radius:50%;width:12px;height:12px;transition:transform .12s var(--ds-ease-in-out);position:absolute;top:3px;left:3px}
	.dshsp_track[data-on=true] .dshsp_thumb{transform:translate(12px)}
	.dshsp_state{white-space:nowrap}

	/* ---- 分栏根：一列三行；行比例跟着布局自己的两格比例走 ---- */
	[data-dsh-stack-split]{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:var(--dsh-stack-split-rows,0.5fr 0px 0.5fr)!important}

	/* ---- 一格一行的宿主格：都收进第 1 列；column=1 的那格在下（第 3 行） ---- */
	[data-dsh-stack-split]>[data-dockkit-host=dock]:not([data-dockkit-column="1"]){grid-column:1!important;grid-row:1!important}
	[data-dsh-stack-split]>[data-dockkit-host=dock][data-dockkit-column="1"]{grid-column:1!important;grid-row:3!important}
	[data-dsh-stack-split]>[data-dockkit-empty]{grid-column:1!important;grid-row:1!important}

	/* ---- 分隔条：横在中间那条 0px 轨上，画水平细线，鼠标变上下箭头 ----
	   产品给分隔条写死了 width:0（横排时它只要 0 宽，加一层 8px 的伪元素当把手就够了）；
	   上下排时要反过来：吃掉整行宽，高度交给那条 0px 轨。 ---- */
	[data-dsh-stack-split]>[data-dockkit-divider]{grid-column:1!important;grid-row:2!important;width:auto!important;cursor:row-resize!important}
	[data-dsh-stack-split]>[data-dockkit-divider]:before{width:auto!important;height:.5px!important;top:-.25px!important;bottom:auto!important;left:0!important;right:0!important;background:var(--dsw-alias-border-l4)!important}
	[data-dsh-stack-split]>[data-dockkit-divider]:after{inset:-4px 0!important;background:linear-gradient(to right,transparent,var(--dsw-alias-label-caption) 50%,transparent) center/100% 1px no-repeat!important}

	/* ---- 面板左缘的那条细线：产品只画在 column=0 那一格上，下半格补一条 ---- */
	[data-dsh-stack-split]>[data-dockkit-host=dock][data-dockkit-column="1"]>[data-dockkit-content]{border-left:.5px solid var(--dsw-alias-border-l4)!important}

	/* ---- 「分栏」按钮的图标：竖线换成横线，表示这一栏分成上下 ---- */
	[data-dsh-stack-split] [data-dockkit-split-button] svg{transform:rotate(90deg)}

	/* ---- 余量规则（产品只看宽度）----
	   引擎判定「这一格够不够分两格」用的是
	       halfWidth = 格宽 / 2  >=  fixed + 100，其中 fixed = 条宽 - 标签区 - 弹簧
	   也就是说：标签条上的固定控件越多，越容易被判「太窄」。上下分栏时这条规则用在了错的
	   轴上——两格是上下排的，约束是高度，不是宽度。这里把标签条里那个**不可见的弹簧**的
	   测量宽度放大（transform 不改布局，只改 getBoundingClientRect），fixed 归零，规则退化
	   成「格宽 > 100」，窄面板也能分。pointer-events:none 是为了别让放大后的命中区挡住
	   右侧的分栏/全屏/收起按钮。 ---- */
	[data-dsh-stack-mode] [data-dockkit-strip-fill]{transform:scaleX(12);transform-origin:left center;pointer-events:none!important}

	/* ---- 拖标签时的落位提示：产品只有左/右两片，上下分栏时它们其实是上/下 ----
	   作用域是停靠面（[data-dsh-stack-mode]），所以只有一格、还没有分栏根时也生效。 ---- */
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"],
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]{left:0!important;right:0!important;width:auto!important;height:50%!important;box-sizing:border-box}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]{top:0!important;bottom:auto!important;padding:8px 8px 4px!important}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]{top:auto!important;bottom:0!important;padding:4px 8px 8px!important}
	/* 卡片里自带的图标与「左/右分栏」文案换掉：上/下各画一条小面板 + 本地化文案 */
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]>div>svg,
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]>div>svg,
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]>div>span,
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]>div>span{display:none!important}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]>div::before,
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]>div::before{content:"";flex:none;width:20px;height:20px;box-sizing:border-box;border-radius:4px;border:1.5px solid currentColor;opacity:.9}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]>div::before{background:linear-gradient(to bottom,currentColor 50%,transparent 50%)}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]>div::before{background:linear-gradient(to top,currentColor 50%,transparent 50%)}
	[data-dsh-stack-mode] [data-dockkit-dock-zone="left"]>div::after,
	[data-dsh-stack-mode] [data-dockkit-dock-zone="right"]>div::after{content:attr(data-dsh-drop-label);max-width:100%;font-size:var(--dsh-content-font-size-secondary,13px);font-weight:500;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
	`

			/* ------------------------------------------------------------------ *
			 * 开关：一个布尔值，存在本机浏览器里。缺省「开」——装来就是为了上下分栏。
			 * ------------------------------------------------------------------ */
			var enabled = false
			var listeners = []

			/** 存着的开关值；读不到存储时按默认（开）。 */
			function readStored() {
				try {
					return window.localStorage.getItem(STORAGE_KEY) !== '0'
				} catch (error) {
					return true
				}
			}

			/** 存开关值；拒绝存储的浏览器至少当前页面还有这个开关。 */
			function writeStored(value) {
				try {
					window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
				} catch (error) {
					/* 存不下就算了：开关只是不跨刷新 */
				}
			}

			/** 本机是否已经自动分过一次栏（存不下时按「已分过」，免得反复插手）。 */
			function autoSplitDone() {
				try {
					return window.localStorage.getItem(AUTOSPLIT_KEY) === '1'
				} catch (error) {
					return true
				}
			}

			/** 记下已经自动分过一次栏。 */
			function writeAutoSplitDone() {
				if (autoSplitMarked) return
				autoSplitMarked = true
				try {
					window.localStorage.setItem(AUTOSPLIT_KEY, '1')
				} catch (error) {
					/* 同上：存不下只是下次可能再问一次 */
				}
			}

			/** @returns 取消订阅一个设置行的函数。 */
			function subscribe(listener) {
				listeners.push(listener)
				return function () {
					var at = listeners.indexOf(listener)
					if (at >= 0) listeners.splice(at, 1)
				}
			}

			/** 通知每个挂着的设置行。 */
			function publish() {
				for (var index = 0; index < listeners.length; index += 1) {
					try {
						listeners[index]()
					} catch (error) {
						console.error(NS + ': settings row listener failed', error)
					}
				}
			}

			/* ------------------------------------------------------------------ *
			 * 纯计算：列比例 ↔ 行比例、拖动位移 ↔ clientX。抽出来是为了能在 node 里断言。
			 * ------------------------------------------------------------------ */

			/**
			 * 从根的 inline `grid-template-columns` 里读两格的比例。
			 * 引擎写进去的是 `minmax(0, 0.5fr) 0px minmax(0, 0.5fr)`，但浏览器会把它规范化
			 * 后再读出来（Chromium 是 `minmax(0px, 0.5fr) 0px minmax(0px, 0.5fr)`），所以不
			 * 认 `minmax(...)` 的形状，只数 `fr` 数字：中间那条 `0px` 没有单位 fr，不影响。
			 * @param columns - inline 值。
			 * @returns 两个 fr 数字，或 null（不是预期的两格就一个都不动）。
			 */
			function fractionsOf(columns) {
				if (typeof columns !== 'string' || columns === '') return null
				var pattern = /([0-9]*\.?[0-9]+)fr/gi
				var sizes = []
				var match = pattern.exec(columns)
				while (match !== null) {
					sizes.push(Number(match[1]))
					match = pattern.exec(columns)
				}
				if (sizes.length !== 2) return null
				if (!(sizes[0] > 0) || !(sizes[1] > 0)) return null
				return sizes
			}

			/**
			 * 列比例 → 行比例（`0.4fr 0px 0.6fr`）。中间那条 0px 轨留给分隔条。
			 * @param sizes - 两格比例。
			 * @returns CSS 的 grid-template-rows 值。
			 */
			function rowsOf(sizes) {
				return sizes[0] + 'fr 0px ' + sizes[1] + 'fr'
			}

			/**
			 * 纵向拖动位移映射成引擎看得懂的 clientX。
			 * 引擎算的是 `(clientX - originX) / 容器宽`，这里要的是 `(clientY - originY) / 容器高`，
			 * 所以乘上宽高比。
			 * @param originX - 按下时的 clientX（引擎自己记的原点）。
			 * @param originY - 按下时的 clientY。
			 * @param clientY - 当前 clientY。
			 * @param scale - 容器宽 / 容器高。
			 * @returns 重放事件该带的 clientX。
			 */
			function remappedX(originX, originY, clientY, scale) {
				return originX + (clientY - originY) * scale
			}

			/* ------------------------------------------------------------------ *
			 * 壳上的覆写：标记、行比例、拖动重放。
			 * ------------------------------------------------------------------ */
			var styleTag = null
			var documentObserver = null
			/** 已标记的分栏根：Element -> MutationObserver。 */
			var rootObservers = new Map()
			/** 已标记的分栏根（顺序不重要）。 */
			var marked = []
			/** 每个根上次写下去的行比例：挡住自己写 style 又把自己叫醒的循环。 */
			var lastRows = new Map()
			var drag = null
			/** 只提示一次的「引擎不理合成事件」。 */
			var deafWarned = false
			/** 只提示一次的「读不出两格比例」。 */
			var parseWarned = false
			/** 只提示一次的「自动分栏没成功」。 */
			var autoSplitWarned = false
			/** 用户刚把开关打开：这一次无论如何要试着把栏分好。 */
			var autoSplitWanted = false
			/** 本页已经试过自动分栏（失败也不反复试）。 */
			var autoSplitTried = false
			/** 本页已经写过「自动分过栏」（避免每帧都写一次 localStorage）。 */
			var autoSplitMarked = false
			/** 已经打上「上下模式」标记的停靠面（`[data-dockkit-surface]`）。 */
			var modeSurfaces = []
			/** 正在拖的那个标签（拖动落位要按纵向重放）。 */
			var tabDrag = null
			var rafId = null
			/** 取消排队中那一帧（rAF 或退化的定时器）。 */
			var rafCancel = null
			var timers = []

			/** 装本插件的样式表（设置行与分栏覆写共用）。 */
			function installStyles() {
				if (styleTag !== null && styleTag.isConnected === true) return
				styleTag = document.createElement('style')
				styleTag.setAttribute(STYLE_ATTR, '')
				styleTag.textContent = CSS
				document.head.appendChild(styleTag)
			}

			/** 拆掉样式表。 */
			function removeStyles() {
				if (styleTag !== null) {
					styleTag.remove()
					styleTag = null
				}
			}

			/** 把一个根的行比例写成 CSS 变量。 */
			function writeRows(root, sizes) {
				var rows = rowsOf(sizes)
				if (lastRows.get(root) === rows) return
				lastRows.set(root, rows)
				root.style.setProperty(ROWS_VAR, rows)
			}

			/** 撤掉一个根上的标记，让它回到产品自己的列布局。 */
			function clearMark(root) {
				lastRows.delete(root)
				if (root.getAttribute(MARK) !== null) root.removeAttribute(MARK)
				if (typeof root.style.removeProperty === 'function') root.style.removeProperty(ROWS_VAR)
			}

			/**
			 * 同步一个根：还是分栏就标记 + 写行比例，不是分栏就撤标记。
			 * @param root - 分栏根（`[data-dockkit-split]` 的那个元素）。
			 */
			function syncRoot(root) {
				if (root.getAttribute('data-dockkit-split') === null) {
					clearMark(root)
					return
				}
				// 先标记：即使比例读不出来也要叠起来（CSS 里的缺省是 50/50），
				// 否则一个序列化差异就会让整个功能静默失效。
				if (root.getAttribute(MARK) === null) root.setAttribute(MARK, '')
				var sizes = fractionsOf(root.style.gridTemplateColumns)
				if (sizes === null) {
					if (!parseWarned) {
						parseWarned = true
						console.warn(NS + ': could not read the two pane fractions, stacking 50/50', JSON.stringify(root.style.gridTemplateColumns))
					}
					return
				}
				writeRows(root, sizes)
			}

			/** 观察一个根：inline 比例变化与「不再是分栏」都要跟着走。 */
			function observeRoot(root) {
				if (rootObservers.has(root)) return
				var observer = new MutationObserver(function () {
					schedule()
				})
				observer.observe(root, { attributes: true, attributeFilter: ['style', 'data-dockkit-split'] })
				rootObservers.set(root, observer)
			}

			/** 停止观察一个根。 */
			function unobserveRoot(root) {
				var observer = rootObservers.get(root)
				if (observer === undefined) return
				observer.disconnect()
				rootObservers.delete(root)
			}

			/** 一遍完整的对账：先撤掉不再分栏的根，再标记新出现的根。 */
			function sync() {
				if (!enabled) return
				for (var index = marked.length - 1; index >= 0; index -= 1) {
					var root = marked[index]
					if (root.isConnected !== false && root.getAttribute('data-dockkit-split') !== null) {
						syncRoot(root)
						continue
					}
					clearMark(root)
					unobserveRoot(root)
					marked.splice(index, 1)
				}
				// 只在右侧栏里动手：分隔组合选择符交给 closest，DOM 里任何选择器实现都认。
				var found = document.querySelectorAll('[data-dockkit-split]')
				for (var at = 0; at < found.length; at += 1) {
					var candidate = found[at]
					if (typeof candidate.closest !== 'function') continue
					if (candidate.closest(PANEL_SCOPE) === null) continue
					if (marked.indexOf(candidate) < 0) {
						marked.push(candidate)
						observeRoot(candidate)
					}
					syncRoot(candidate)
				}
				syncModes()
				if (marked.length > 0) {
					// 已经有两格：记下「自动分过栏」，之后用户自己合回去就不再插手。
					writeAutoSplitDone()
					return
				}
				// 只有一格：这个功能没办法凭空多出第二格，只能借用产品自己的「分栏」按钮。
				// 开关刚被打开的这次、或本机还没自动分过栏时，替用户点一下。
				if (!autoSplitTried && (autoSplitWanted || !autoSplitDone())) autoSplit()
			}

			/**
			 * 给右侧栏每个停靠面打「上下模式」标记：落位提示的改写与拖动重放都靠它，
			 * 而且**只有一格时也要有**（那时没有分栏根，但拖到下半片仍然要能新建下格）。
			 */
			function syncModes() {
				var surfaces = document.querySelectorAll('[data-dockkit-surface]')
				for (var index = 0; index < surfaces.length; index += 1) {
					var surface = surfaces[index]
					if (typeof surface.closest !== 'function') continue
					if (surface.closest(PANEL_SCOPE) === null) continue
					if (surface.getAttribute(MODE_ATTR) !== null) continue
					surface.setAttribute(MODE_ATTR, '')
					modeSurfaces.push(surface)
					nudgeMeasure(surface)
				}
			}

			/**
			 * 让引擎重新量一次余量。
			 * 那条「够不够分两格」的判定是 ResizeObserver 量出来的，而把弹簧的测量宽度放大
			 * （纯 transform）不会触发任何尺寸变化——属性变化也一样，所以打开开关后的第一次
			 * 判定会停留在旧值。这里给弹簧换一帧高度，触发一次观察，再复原；那是个空的透明
			 * 占位块，1px 高看不出任何区别。
			 * @param surface - 刚打上上下模式的停靠面。
			 */
			function nudgeMeasure(surface) {
				var fill = surface.querySelector('[data-dockkit-strip-fill]')
				if (fill === null || typeof fill.style !== 'object') return
				if (fill.getAttribute(MEASURE_ATTR) !== null) return
				fill.setAttribute(MEASURE_ATTR, '')
				var before = fill.style.height
				fill.style.height = '1px'
				nextFrame(function () {
					if (typeof fill.style === 'object') fill.style.height = before
				})
			}

			/** 下一帧（没有 rAF 的环境退化成 setTimeout，测试桩里也能跑）。 */
			function nextFrame(callback) {
				if (typeof window.requestAnimationFrame === 'function') {
					window.requestAnimationFrame(function () { callback() })
					return
				}
				setTimeout(callback, 16)
			}

			/** 撤掉所有「上下模式」标记（关掉开关 / 卸载时）。 */
			function clearModes() {
				for (var index = 0; index < modeSurfaces.length; index += 1) {
					var surface = modeSurfaces[index]
					if (surface.getAttribute(MODE_ATTR) !== null) surface.removeAttribute(MODE_ATTR)
					// 弹簧上的记号一起清掉：下次打开开关要重新催一次测量。
					var fills = typeof surface.querySelectorAll === 'function' ? surface.querySelectorAll('[data-dockkit-strip-fill]') : []
					for (var at = 0; at < fills.length; at += 1) {
						if (fills[at].getAttribute(MEASURE_ATTR) !== null) fills[at].removeAttribute(MEASURE_ATTR)
					}
				}
				modeSurfaces = []
				tabDrag = null
			}

			/**
			 * 替用户按一次产品的「分栏」按钮：新格由引擎和产品自己创建（含默认页、余量校验、
			 * 记账持久化），我们只负责随后的上下叠放。
			 */
			function autoSplit() {
				autoSplitTried = true
				autoSplitWanted = false
				var button = splitButton()
				if (button === null) {
					if (!autoSplitWarned) {
						autoSplitWarned = true
						console.warn(NS + ': no split control found in the right sidebar; split it by hand (the 分栏 button at the end of a tab strip)')
					}
					return
				}
				if (button.disabled === true) {
					if (!autoSplitWarned) {
						autoSplitWarned = true
						console.warn(NS + ': the pane is too narrow to split; widen the sidebar, then toggle this switch again')
					}
					return
				}
				button.click()
				// 点完没长出第二格（例如余量规则拒绝）：说一次，别让人对着「没反应」猜。
				// 计时器挂在 timers 上，卸载时一起撤掉，免得拆了还喊。
				timers.push(setTimeout(function () {
					if (marked.length > 0 || autoSplitWarned) return
					autoSplitWarned = true
					console.warn(NS + ': the split was refused (pane room); widen the sidebar, then toggle this switch again')
				}, 400))
			}

			/**
			 * 右侧栏里的「分栏」按钮，优先取展开着的那个面板（后台 Session 的面板也在 DOM 里）。
			 * @returns 按钮元素，或 null。
			 */
			function splitButton() {
				var found = document.querySelectorAll('[data-dockkit-split-button]')
				var fallback = null
				for (var index = 0; index < found.length; index += 1) {
					var candidate = found[index]
					if (typeof candidate.closest !== 'function') continue
					var panel = candidate.closest(PANEL_SCOPE)
					if (panel === null) continue
					if (fallback === null) fallback = candidate
					if (panel.getAttribute('data-sidebar-right-open') !== null) return candidate
				}
				return fallback
			}

			/** 每帧最多一遍（没有 rAF 的环境退化成 setTimeout，测试桩里也能跑）。 */
			function schedule() {
				if (rafId !== null) return
				var run = function () {
					rafId = null
					rafCancel = null
					sync()
				}
				if (typeof window.requestAnimationFrame === 'function') {
					rafId = window.requestAnimationFrame(run)
					rafCancel = function () {
						window.cancelAnimationFrame(rafId)
						rafId = null
					}
					return
				}
				rafId = setTimeout(run, 16)
				rafCancel = function () {
					clearTimeout(rafId)
					rafId = null
				}
			}

			/** 只在分栏根 / 分隔条进出文档时重扫；聊天流式输出不触发。 */
			function watches(node) {
				if (node === null || node.nodeType !== 1) return false
				if (typeof node.matches === 'function' && node.matches(WATCH_SELECTOR) === true) return true
				return typeof node.querySelector === 'function' && node.querySelector(WATCH_SELECTOR) !== null
			}

			/** 文档变动：只认分栏根与分隔条的增删。 */
			function onDocumentMutations(records) {
				for (var index = 0; index < records.length; index += 1) {
					var record = records[index]
					if (record.type !== 'childList') continue
					var added = record.addedNodes
					var removed = record.removedNodes
					for (var at = 0; at < added.length; at += 1) {
						if (watches(added[at])) {
							schedule()
							return
						}
					}
					for (var out = 0; out < removed.length; out += 1) {
						if (watches(removed[out])) {
							schedule()
							return
						}
					}
				}
			}

			/**
			 * 一次重放用的指针事件：形状与真事件一致，只换 clientX。
			 * @param type - `pointermove` 或 `pointerup`。
			 * @param source - 原始事件（pointerId / 按键 / 修饰键都照抄）。
			 * @param clientX - 换上去的横坐标。
			 * @returns 事件对象，或 null（环境没有指针事件构造器）。
			 */
			function replayedEvent(type, source, clientX) {
				var Constructor = window.PointerEvent
				if (typeof Constructor !== 'function') return null
				var clone = new Constructor(type, {
					bubbles: true,
					cancelable: true,
					composed: true,
					pointerId: source.pointerId,
					pointerType: source.pointerType,
					isPrimary: source.isPrimary,
					clientX: clientX,
					clientY: source.clientY,
					button: source.button,
					buttons: source.buttons,
					ctrlKey: source.ctrlKey,
					shiftKey: source.shiftKey,
					altKey: source.altKey,
					metaKey: source.metaKey,
				})
				clone[SYNTHETIC] = true
				return clone
			}

			/** 事件目标往上找一个分隔条。 */
			function dividerOf(node) {
				if (node === null || typeof node.closest !== 'function') return null
				return node.closest('[data-dockkit-divider]')
			}

			/** 事件目标往上找一个标签（chip）。 */
			function chipOf(node) {
				if (node === null || typeof node.closest !== 'function') return null
				return node.closest('[data-dockkit-tab]')
			}

			/** 点是否在一个矩形里（用视口坐标）。 */
			function insideRect(rect, x, y) {
				return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
			}

			/**
			 * 指针下的停靠格，只认右侧栏里、已经被打上「上下模式」的停靠面。
			 * @param x - 视口横坐标。
			 * @param y - 视口纵坐标。
			 * @returns 那个格子的元素，或 null。
			 */
			function paneCellAt(x, y) {
				var cells = document.querySelectorAll('[data-dockkit-host=dock]')
				for (var index = 0; index < cells.length; index += 1) {
					var cell = cells[index]
					if (typeof cell.closest !== 'function') continue
					var surface = cell.closest('[data-dockkit-surface]')
					if (surface === null || surface.getAttribute(MODE_ATTR) === null) continue
					if (cell.closest(PANEL_SCOPE) === null) continue
					if (insideRect(cell.getBoundingClientRect(), x, y)) return cell
				}
				return null
			}

			/**
			 * 落位提示的文案换掉：产品的两片叫「左/右分栏」，上下分栏时它们其实是上/下。
			 * 产品的图标与文案在自己的 span / svg 里，这里只挂一个本地化属性，样式表负责
			 * 隐藏原件、用伪元素画一条「上半/下半」的小面板 + 文案。
			 */
			function patchHints() {
				var zones = document.querySelectorAll('[data-dockkit-dock-zone]')
				for (var index = 0; index < zones.length; index += 1) {
					var zone = zones[index]
					var name = zone.getAttribute('data-dockkit-dock-zone')
					if (name !== 'left' && name !== 'right') continue
					if (typeof zone.closest !== 'function' || zone.closest('[data-dockkit-surface]') === null) continue
					var card = zone.firstElementChild
					if (card === null || typeof card.setAttribute !== 'function') continue
					var label = name === 'left' ? t('drop.top') : t('drop.bottom')
					if (card.getAttribute('data-dsh-drop-label') !== label) card.setAttribute('data-dsh-drop-label', label)
				}
			}

			/**
			 * 拖标签越过某格时：按纵向落位重放指针。
			 * 产品的落位判定只认 `clientX`（左/右），上下分栏时「上」＝引擎的左、「下」＝右，
			 * 所以把横坐标换成「这一格里相对高度的比例 × 宽度」，引擎自己就会选中正确的一半。
			 * 标签条上的落位（插入到第几个）保持原样，不要换算。
			 * @param event - 真的 pointermove / pointerup。
			 */
			function replayTabDrag(event) {
				var cell = paneCellAt(event.clientX, event.clientY)
				if (cell === null) return
				var strip = cell.querySelector('[data-dockkit-strip]')
				if (strip !== null && insideRect(strip.getBoundingClientRect(), event.clientX, event.clientY)) return
				var rect = cell.getBoundingClientRect()
				if (!(rect.width > 0) || !(rect.height > 0)) return
				event.stopPropagation()
				event.stopImmediatePropagation()
				patchHints()
				var replayed = replayedEvent(
					event.type,
					event,
					rect.left + ((event.clientY - rect.top) / rect.height) * rect.width,
				)
				if (replayed !== null) tabDrag.chip.dispatchEvent(replayed)
			}

			/**
			 * 按下：只认已标记的分栏根里的分隔条。真事件照样放过去——引擎要在 pointerdown
			 * 里按自己的原点、抓自己的指针。
			 */
			function onWindowPointerDown(event) {
				if (!enabled || event[SYNTHETIC] === true) return
				if (event.button !== 0 || typeof event.pointerId !== 'number') return
				var divider = dividerOf(event.target)
				if (divider !== null && divider.parentElement !== null) {
					var root = divider.parentElement
					var box = root.getBoundingClientRect()
					if (root.getAttribute(MARK) !== null && box.width > 0 && box.height > 0) {
						drag = {
							id: event.pointerId,
							root: root,
							divider: divider,
							originX: event.clientX,
							originY: event.clientY,
							scale: box.width / box.height,
							height: box.height,
							columns: root.style.gridTemplateColumns,
						}
						return
					}
				}
				// 拖标签：记下手势，后面的移动与抬起按纵向落位重放。
				var chip = chipOf(event.target)
				if (chip !== null && typeof chip.closest === 'function' && chip.closest(PANEL_SCOPE) !== null) {
					tabDrag = { id: event.pointerId, chip: chip }
				}
			}

			/** 移动：吞掉真的，换成横向位移等于纵向位移的那一份重放出去。 */
			function onWindowPointerMove(event) {
				if (event[SYNTHETIC] === true) return
				if (drag !== null && event.pointerId === drag.id) {
					event.stopPropagation()
					event.stopImmediatePropagation()
					var replayed = replayedEvent(
						'pointermove',
						event,
						remappedX(drag.originX, drag.originY, event.clientY, drag.scale),
					)
					if (replayed !== null) drag.divider.dispatchEvent(replayed)
					return
				}
				if (tabDrag !== null && event.pointerId === tabDrag.id) replayTabDrag(event)
			}

			/** 抬起：最后一帧重放，然后看引擎有没有真的改比例。 */
			function onWindowPointerUp(event) {
				if (event[SYNTHETIC] === true) return
				if (tabDrag !== null && event.pointerId === tabDrag.id) {
					replayTabDrag(event)
					tabDrag = null
					return
				}
				if (drag === null || event.pointerId !== drag.id) return
				event.stopPropagation()
				event.stopImmediatePropagation()
				var active = drag
				drag = null
				var replayed = replayedEvent(
					'pointerup',
					event,
					remappedX(active.originX, active.originY, event.clientY, active.scale),
				)
				if (replayed !== null) active.divider.dispatchEvent(replayed)
				// 诊断：拖得够远，引擎却一个比例都没改，说明它不再接受合成事件。不自己硬写行比例
				// ——那样会和「行比例照抄布局」这条唯一真相打架，宁可一条提示。
				setTimeout(function () {
					if (active.root.isConnected === false) return
					if (active.root.style.gridTemplateColumns !== active.columns) return
					if (!(active.height > 0)) return
					if (Math.abs(event.clientY - active.originY) < 4) return
					if (deafWarned) return
					deafWarned = true
					console.warn(NS + ': the dock layout ignored the replayed drag events; the divider no longer resizes')
				}, 0)
			}

			/** 指针被取消：这一手势什么也不写。 */
			function onWindowPointerCancel(event) {
				if (drag !== null && event.pointerId === drag.id) drag = null
				if (tabDrag !== null && event.pointerId === tabDrag.id) tabDrag = null
			}

			function addDragListeners() {
				window.addEventListener('pointerdown', onWindowPointerDown, true)
				window.addEventListener('pointermove', onWindowPointerMove, true)
				window.addEventListener('pointerup', onWindowPointerUp, true)
				window.addEventListener('pointercancel', onWindowPointerCancel, true)
			}

			function removeDragListeners() {
				window.removeEventListener('pointerdown', onWindowPointerDown, true)
				window.removeEventListener('pointermove', onWindowPointerMove, true)
				window.removeEventListener('pointerup', onWindowPointerUp, true)
				window.removeEventListener('pointercancel', onWindowPointerCancel, true)
			}

			/** 打开开关：全部根重扫一遍，等外壳的列宽动画落定再补两次。 */
			function applyPreference() {
				if (enabled) {
					schedule()
					timers.push(setTimeout(schedule, 120))
					timers.push(setTimeout(schedule, 600))
					return
				}
				for (var index = 0; index < marked.length; index += 1) clearMark(marked[index])
				for (var each = 0; each < marked.length; each += 1) unobserveRoot(marked[each])
				marked = []
				drag = null
				clearModes()
			}

			/** 记住用户的选择并立刻作用到页面上。 */
			function setEnabled(value) {
				var next = value === true
				writeStored(next)
				if (next === enabled) {
					publish()
					return
				}
				enabled = next
				if (next) {
					// 刚打开：如果侧栏还是一格，这一次一定要替用户分好。
					autoSplitWanted = true
					autoSplitTried = false
					autoSplitWarned = false
				}
				applyPreference()
				publish()
			}

			/** 装样式、读开关、开始盯外壳。 */
			function startShell() {
				installStyles()
				enabled = readStored()
				applyPreference()
				documentObserver = new MutationObserver(onDocumentMutations)
				documentObserver.observe(document.documentElement, { childList: true, subtree: true })
				window.addEventListener('resize', schedule)
				addDragListeners()
			}

			/** 收回这个功能在页面上留下的一切。 */
			function teardownShell() {
				// 先关掉开关：万一还有一帧排在 rAF 里没跑，它也不会再动手标记。
				enabled = false
				for (var index = 0; index < timers.length; index += 1) clearTimeout(timers[index])
				timers = []
				if (rafCancel !== null) rafCancel()
				rafId = null
				rafCancel = null
				if (documentObserver !== null) {
					documentObserver.disconnect()
					documentObserver = null
				}
				for (var at = 0; at < marked.length; at += 1) {
					clearMark(marked[at])
					unobserveRoot(marked[at])
				}
				marked = []
				window.removeEventListener('resize', schedule)
				removeDragListeners()
				drag = null
				clearModes()
				removeStyles()
			}

			/* ------------------------------------------------------------------ *
			 * 「设置 → 通用」里的那一行。
			 * ------------------------------------------------------------------ */
			/**
			 * 开关行：标题、说明、一个开关。
			 * @param props - 组合后的座位 props；有语言座位时用框架的 `t`。
			 * @returns 行元素树。
			 */
			function StackSplitRow(props) {
				var translate = typeof props.t === 'function' ? props.t : t
				var pair = React.useState(enabled)
				var value = pair[0]
				var setValue = pair[1]
				React.useEffect(function () {
					setValue(enabled)
					return subscribe(function () {
						setValue(enabled)
					})
				}, [])
				return h('div', { className: 'dshsp_row' },
					h('div', { className: 'dshsp_rowText' },
						h('div', { className: 'dshsp_title' }, translate('title')),
						h('div', { className: 'dshsp_desc' }, translate('description'))),
					h('div', { className: 'dshsp_control' },
						h('button', {
							type: 'button',
							role: 'switch',
							'aria-checked': value ? 'true' : 'false',
							'aria-label': translate('switchLabel'),
							className: 'dshsp_switch',
							onClick: function () {
								setEnabled(!value)
							},
						},
							h('span', {
								className: 'dshsp_track',
								'data-on': value ? 'true' : 'false',
								'aria-hidden': 'true',
							}, h('span', { className: 'dshsp_thumb' })),
							h('span', { className: 'dshsp_state' }, value ? translate('on') : translate('off')))))
			}

			/**
			 * 客户端功能体：接管分栏布局、贡献「设置 → 通用」里的开关。
			 * @param ctx - 客户端 cordis 上下文。
			 */
			function apply(ctx) {
				boundT = ctx.locale.bind(NS)
				ctx.effect(function () {
					return ctx.locale.register(NS, { zh: zh, en: en })
				}, NS + ': copy')
				startShell()
				ctx.effect(function () {
					return function () {
						teardownShell()
					}
				}, NS + ': shell overrides')
				ctx.effect(function () {
					return ctx.slots.inject('settings.general.item', function () {
						return ctx.slots.register({
							name: 'settings.general.item',
							id: 'stack-split',
							order: 14,
							label: function () {
								return t('title')
							},
							locale: NS,
						}, StackSplitRow)
					})
				}, NS + ': settings row')
			}

			// 测试钩子：纯计算部分在 node 里断言，不用真浏览器。
			apply.__test = {
				fractionsOf: fractionsOf,
				rowsOf: rowsOf,
				remappedX: remappedX,
				// 开关是设置行里点的；测试里直接调它，省掉渲染那一层。
				setEnabled: setEnabled,
			}
			return apply
		})()

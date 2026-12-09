/**
 * 合并包的客户端半边壳：由 tools/build-client.mjs 把 lib/features/*.client.js 拼进下面
 * 的 FEATURES 标记处（标记本身就是一行注释），生成 lib/client.js。
 *
 * 想改功能就改特性源文件，然后跑 `node tools/build-client.mjs`；不要直接编辑产物。
 *
 * 为什么必须合成一个条目：一个包只能有一个客户端入口（entry id == 包名，且同名两行
 * 会被 client-modules 直接判错），所以四个功能在这里汇成一个 cordis 条目：
 *
 *   - 包页面上的配置表单**永远**挂载 —— 开关关掉之后，总得还有地方打开。
 *   - 上下分栏（stackSplit）也常驻：它没有宿主 Config 字段，开关是「设置 → 通用」里
 *     一行、记在本机浏览器；挂成子 fiber 只是为了卸载组合包时能一起收回 DOM 覆写。
 *   - 三个浏览器功能按配置里的同名开关，用 ctx.plugin(...) 挂成子 fiber；关掉就是
 *     fiber.dispose()，它注册的 DOM、slot、locale 文案随 fiber 一起回收。
 *   - 设置镜像还没到位时全部放行，行为与合并前一致。
 */
window.__ModuleLoader__.load({
	id: 'dsh-gui-tweaks',
	factory: (require) => {
		const module = { exports: {} }
		const exports = module.exports
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

		const React = require('react')

		/** 包名（模块 id，也是 plugins.bundle.config 的 key）与 patch 里的行 id。 */
		const PACKAGE = 'dsh-gui-tweaks'
		const ROW_ID = 'gui-tweaks'

		/**
		 * Client half of the Browser Bookmarks bundle.
		 *
		 * A `bookmarks` tab type for the right Sidebar: one list of saved HTTP(S)
		 * addresses, add and remove controls, and a row click that opens the address as
		 * a new tab of the shipped Browser type. The list itself lives in the host half
		 * (`/api/browser-bookmarks/*`), so it survives reloads, plugin restarts, and a
		 * backup/restore to the other computer; this half keeps only the render state.
		 *
		 * Why a tab type rather than a bar inside the Browser body: the Browser's body
		 * is a keyed registration of `sidebar.right.pane.tab` with no nested slot, so
		 * nothing can draw inside it without replacing it. A sibling tab type is the
		 * documented extension path, and it can sit in the second pane beside the
		 * Browser, or open the page on top of itself.
		 *
		 * This is a non-dynamic client package: there is no `styles` builtin and no
		 * restricted global set, so styles are inline (theme tokens still resolve) and
		 * the host is reached over plain fetch.
		 */

		/** Feature body, adopted verbatim from the standalone client bundle. */
		const installBookmarks = (() => {
			const TAB_ID = 'dsh-browser-bookmarks'
			const TAB_KIND = 'bookmarks'
			const BROWSER_KIND = 'browser'
			const NS = 'browserBookmarks'
			const BASE = '/api/browser-bookmarks'
			const MAX_URL = 2048
			const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

			const S = {
				root: {
					height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column',
					background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-secondary)',
					fontFamily: 'inherit', fontSize: 13, lineHeight: 1.5,
				},
				head: {
					flex: 'none', display: 'flex', flexDirection: 'column', gap: 6,
					padding: '8px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)',
				},
				headRow: { display: 'flex', gap: 6, alignItems: 'center' },
				input: {
					minWidth: 0, height: 28, padding: '0 8px', borderRadius: 6,
					border: '1px solid var(--dsw-alias-border-l1)',
					background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
					font: 'inherit', fontSize: 12,
				},
				urlInput: { flex: '1 1 auto' },
				nameInput: { height: 26, fontSize: 12 },
				add: {
					flex: 'none', height: 28, padding: '0 12px', borderRadius: 6,
					border: '1px solid var(--dsw-alias-border-l2)',
					background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
					font: 'inherit', fontSize: 12, cursor: 'pointer',
				},
				addOff: { opacity: 0.5, cursor: 'default' },
				err: {
					flex: 'none', padding: '6px 10px', fontSize: 12,
					color: 'var(--dsw-alias-state-error-primary)',
					borderBottom: '1px solid var(--dsw-alias-border-l1)',
				},
				list: { flex: '1 1 auto', minHeight: 0, overflow: 'auto', padding: '4px 0' },
				empty: { padding: '16px 12px', fontSize: 12, opacity: 0.7 },
				row: {
					display: 'flex', alignItems: 'stretch', gap: 4, margin: '0 4px',
					padding: '0 4px 0 6px', borderRadius: 6,
				},
				rowHover: { background: 'var(--dsw-alias-bg-layer-1)' },
				rowMain: {
					flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column',
					alignItems: 'flex-start', gap: 1, padding: '6px 2px',
					border: 0, background: 'transparent', color: 'inherit',
					font: 'inherit', textAlign: 'left', cursor: 'pointer',
				},
				rowName: {
					maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
					whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-primary)',
				},
				rowUrl: {
					maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
					whiteSpace: 'nowrap', fontSize: 11, opacity: 0.62,
				},
				del: {
					flex: 'none', alignSelf: 'center', display: 'flex', alignItems: 'center',
					justifyContent: 'center', width: 26, height: 26, padding: 0,
					border: 0, borderRadius: 6, background: 'transparent',
					color: 'var(--dsw-alias-label-secondary)', opacity: 0.7, cursor: 'pointer',
				},
				foot: {
					flex: 'none', padding: '5px 10px', borderTop: '1px solid var(--dsw-alias-border-l1)',
					fontSize: 11, opacity: 0.55, whiteSpace: 'nowrap',
					overflow: 'hidden', textOverflow: 'ellipsis',
				},
				footWarn: { color: 'var(--dsw-alias-state-warn-primary)', opacity: 0.85 },
				launch: {
					display: 'flex', alignItems: 'center', justifyContent: 'center',
					width: 26, height: 26, padding: 0, border: 0, borderRadius: 6,
					background: 'transparent', color: 'inherit', opacity: 0.75, cursor: 'pointer',
				},
			}

			// ----------------------------------------------------------------- copy
			const zh = {
				'type.label': '书签',
				'guide.title': '书签',
				'guide.description': '打开常用网页',
				'url.placeholder': '粘贴网址，例如 example.com',
				'title.placeholder': '名称（可选，默认取域名）',
				add: '添加',
				remove: '删除',
				open: '在浏览器标签页里打开',
				empty: '还没有书签。把常用网址填在上面，按「添加」即可收藏。',
				busy: '读取中…',
				'count.unit': '个书签',
				'hint.with-browser': '点一行就在浏览器标签页里打开它。',
				'hint.no-browser': '右侧栏的「浏览器」标签页没有启用，暂时打不开地址。',
				'error.empty': '请先输入网址。',
				'error.invalid': '这个网址无法识别。',
				'error.protocol': '只支持 HTTP 和 HTTPS 网址。',
				'error.credentials': '网址里不能带用户名或密码。',
				'error.too-long': '这个网址太长了。',
				'error.duplicate': '这个网址已经在书签里了。',
				'error.full': '书签数量已达上限。',
				'error.app-origin': '不能把 DSH 应用自身加为书签。',
				'error.missing': '这条书签已经不存在了。',
				'error.browser-missing': '没有可用的浏览器标签页，无法打开这个地址。',
				'error.open-failed': '打开这个地址失败',
				'error.host': '书签服务没有响应',
				'error.invalid-body': '请求格式不对',
			}
			const en = {
				'type.label': 'Bookmarks',
				'guide.title': 'Bookmarks',
				'guide.description': 'Open saved pages',
				'url.placeholder': 'Paste an address, e.g. example.com',
				'title.placeholder': 'Name (optional; the host by default)',
				add: 'Add',
				remove: 'Remove',
				open: 'Open in a Browser tab',
				empty: 'No bookmarks yet. Paste a common address above and press Add.',
				busy: 'Loading…',
				'count.unit': 'bookmarks',
				'hint.with-browser': 'Click a row to open it in a Browser tab.',
				'hint.no-browser': 'The right Sidebar Browser tab is not enabled, so addresses cannot be opened.',
				'error.empty': 'Enter an address first.',
				'error.invalid': 'That address could not be read.',
				'error.protocol': 'Only HTTP and HTTPS addresses are supported.',
				'error.credentials': 'An address cannot carry a username or password.',
				'error.too-long': 'That address is too long.',
				'error.duplicate': 'That address is already saved.',
				'error.full': 'The bookmark list is full.',
				'error.app-origin': 'The DSH application itself cannot be bookmarked.',
				'error.missing': 'That bookmark no longer exists.',
				'error.browser-missing': 'No Browser tab is available to open that address.',
				'error.open-failed': 'Opening that address failed',
				'error.host': 'The bookmark service did not answer',
				'error.invalid-body': 'The request was malformed',
			}

			// The definition thunks are read on every use, so binding here is enough
			// for them; components take the slot-injected live `t` instead.
			let boundT = (key) => key

			// ---------------------------------------------------------------- store
			// Module scope, not component state: the tab system unmounts an inactive
			// body, and the list must survive that.
			const st = { items: [], loaded: false, busy: false, error: null }
			let listeners = []

			const notify = () => {
				for (const fn of listeners.slice()) fn()
			}
			const set = (patch) => {
				Object.assign(st, patch)
				notify()
			}
			const message = (error) => {
				if (error === null || error === undefined) return 'unknown error'
				if (typeof error === 'string') return error
				return error.message ? String(error.message) : String(error)
			}

			const post = async (route, body) => {
				const response = await fetch(BASE + route, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body === undefined ? {} : body),
				})
				const payload = await response.json().catch(() => null)
				if (payload === null || typeof payload !== 'object') throw new Error('HTTP ' + String(response.status))
				return payload
			}

			const refresh = async () => {
				if (!st.loaded) set({ busy: true })
				try {
					const payload = await post('/list', {})
					set({
						items: Array.isArray(payload.items) ? payload.items : [],
						loaded: true, busy: false, error: null,
					})
				} catch (error) {
					set({ loaded: true, busy: false, error: { text: message(error) } })
				}
			}

			/**
			 * Check an address in the browser, mirroring the host's policy so the
			 * obvious mistakes never leave the page. The host checks again.
			 * @param raw - the input field's text.
			 * @returns `{ url }` or `{ code }`.
			 */
			const precheck = (raw) => {
				const text = typeof raw === 'string' ? raw.trim() : ''
				if (text === '') return { code: 'empty' }
				if (text.length > MAX_URL) return { code: 'too-long' }
				let parsed
				try {
					parsed = new URL(HAS_SCHEME.test(text) ? text : 'https://' + text)
				} catch {
					return { code: 'invalid' }
				}
				if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { code: 'protocol' }
				if (parsed.username !== '' || parsed.password !== '') return { code: 'credentials' }
				if (parsed.hostname === '') return { code: 'invalid' }
				// The shipped Browser refuses its own application origin; match it here
				// so the failure arrives as a message instead of a dead tab.
				if (parsed.origin === window.location.origin) return { code: 'app-origin' }
				return { url: parsed.href }
			}

			const add = async (rawUrl, rawTitle) => {
				const checked = precheck(rawUrl)
				if (checked.code !== undefined) {
					set({ error: { code: checked.code } })
					return false
				}
				set({ busy: true, error: null })
				try {
					const payload = await post('/add', {
						url: checked.url,
						title: typeof rawTitle === 'string' ? rawTitle.trim() : '',
					})
					if (payload.error !== undefined) {
						set({ busy: false, error: { code: String(payload.error) } })
						return false
					}
					set({
						items: Array.isArray(payload.items) ? payload.items : [],
						loaded: true, busy: false, error: null,
					})
					return true
				} catch (error) {
					set({ busy: false, error: { text: message(error) } })
					return false
				}
			}

			const remove = async (id) => {
				set({ busy: true, error: null })
				try {
					const payload = await post('/remove', { id })
					if (payload.error !== undefined) {
						set({ busy: false, error: { code: String(payload.error) } })
						return
					}
					set({
						items: Array.isArray(payload.items) ? payload.items : [],
						loaded: true, busy: false, error: null,
					})
				} catch (error) {
					set({ busy: false, error: { text: message(error) } })
				}
			}

			// -------------------------------------------------------------- actions
			let ctxRef = null

			/** Whether the shipped Browser type is registered, i.e. whether openTab would accept the kind. */
			const browserRegistered = () => {
				try {
					const tabs = ctxRef === null ? undefined : ctxRef.get('sidebarRightTabs')
					return tabs !== undefined && typeof tabs.get === 'function' && tabs.get(BROWSER_KIND) !== undefined
				} catch {
					return false
				}
			}

			/** Open this bookmarks tab in the mounted Session's right Sidebar. */
			const openPanel = () => {
				const rightbar = ctxRef === null ? undefined : ctxRef.get('sidebarRight')
				if (rightbar === undefined) return
				try {
					rightbar.openTab(TAB_KIND, { revealIfOpened: true })
				} catch (error) {
					console.error('browser-bookmarks: could not open the tab: ' + message(error))
				}
			}

			// ---------------------------------------------------------------- glyphs
			const Glyph = (props) => {
				const size = props && typeof props.size === 'number' ? props.size : 16
				const opacity = props && props.active ? 1 : 0.82
				return React.createElement('svg', {
					width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
					'aria-hidden': 'true', style: { opacity, display: 'block' },
				},
					React.createElement('path', {
						d: 'M4.6 2.4h6.8a.9.9 0 0 1 .9.9v10.1L8 10.4l-4.3 3V3.3a.9.9 0 0 1 .9-.9z',
						stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round',
					}),
				)
			}

			const CrossGlyph = () => React.createElement('svg', {
				width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
				'aria-hidden': 'true', style: { display: 'block' },
			}, React.createElement('path', {
				d: 'M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6',
				stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
			}))

			/** Sidebar-foot-style launch button in the conversation header's utility row. */
			const Launch = (props) => {
				const t = typeof props.t === 'function' ? props.t : boundT
				const label = t('type.label')
				return React.createElement('button', {
					type: 'button', style: S.launch, title: label, 'aria-label': label,
					onClick: (event) => { event.preventDefault(); openPanel() },
				}, Glyph({ size: 15 }))
			}

			// ----------------------------------------------------------------- views
			const Row = (props) => {
				const item = props.item
				const t = props.t
				const hover = React.useState(false)
				const name = item.title !== '' ? item.title : item.url
				return React.createElement('div', {
					style: hover[0] ? Object.assign({}, S.row, S.rowHover) : S.row,
					onMouseEnter: () => hover[1](true),
					onMouseLeave: () => hover[1](false),
				},
					React.createElement('button', {
						type: 'button', style: S.rowMain,
						title: t('open') + ' — ' + item.url,
						onClick: () => props.onOpen(item.url),
					},
						React.createElement('span', { style: S.rowName }, name),
						React.createElement('span', { style: S.rowUrl }, item.url),
					),
					React.createElement('button', {
						type: 'button', style: S.del,
						title: t('remove'), 'aria-label': t('remove') + ': ' + name,
						onClick: () => props.onRemove(item.id),
					}, CrossGlyph()),
				)
			}

			const Body = (props) => {
				const t = typeof props.t === 'function' ? props.t : boundT
				const info = props.useTabInfo()
				const urlState = React.useState('')
				const nameState = React.useState('')
				const force = React.useState(0)[1]

				React.useEffect(() => {
					const fn = () => force((value) => value + 1)
					listeners.push(fn)
					return () => { listeners = listeners.filter((entry) => entry !== fn) }
				}, [])
				React.useEffect(() => { refresh() }, [])

				const submit = (event) => {
					event.preventDefault()
					add(urlState[0], nameState[0]).then((ok) => {
						if (!ok) return
						urlState[1]('')
						nameState[1]('')
					})
				}

				const open = (target) => {
					const actions = info !== null && info !== undefined && info.tab !== undefined
						? info.tab.actions
						: undefined
					if (actions === undefined || !browserRegistered()) {
						set({ error: { code: 'browser-missing' } })
						return
					}
					try {
						actions.openTab(BROWSER_KIND, { params: { url: target }, revealIfOpened: false })
						set({ error: null })
					} catch (error) {
						set({ error: { code: 'open-failed', detail: message(error) } })
					}
				}

				const error = st.error
				let errorText = ''
				if (error !== null) {
					const head = error.code !== undefined ? t('error.' + error.code) : String(error.text !== undefined ? error.text : '')
					errorText = error.detail !== undefined && error.detail !== '' ? head + ' — ' + error.detail : head
				}

				const hasBrowser = browserRegistered()
				const rows = st.items.map((item) => React.createElement(Row, {
					key: item.id, item, t, onOpen: open, onRemove: remove,
				}))

				let foot = hasBrowser ? t('hint.with-browser') : t('hint.no-browser')
				if (st.busy) foot = t('busy')
				else if (st.loaded && st.items.length > 0) foot = String(st.items.length) + ' ' + t('count.unit') + ' · ' + foot

				return React.createElement('div', { style: S.root },
					React.createElement('form', { style: S.head, onSubmit: submit },
						React.createElement('div', { style: S.headRow },
							React.createElement('input', {
								type: 'text', style: Object.assign({}, S.input, S.urlInput),
								value: urlState[0], placeholder: t('url.placeholder'),
								'aria-label': t('url.placeholder'), spellCheck: false,
								onChange: (event) => urlState[1](event.target.value),
							}),
							React.createElement('button', {
								type: 'submit',
								style: st.busy ? Object.assign({}, S.add, S.addOff) : S.add,
								disabled: st.busy === true,
							}, t('add')),
						),
						React.createElement('input', {
							type: 'text', style: Object.assign({}, S.input, S.nameInput),
							value: nameState[0], placeholder: t('title.placeholder'),
							'aria-label': t('title.placeholder'),
							onChange: (event) => nameState[1](event.target.value),
						}),
					),
					errorText === '' ? null : React.createElement('div', { style: S.err }, errorText),
					st.items.length === 0
						? React.createElement('div', { style: Object.assign({}, S.list, S.empty) },
							st.busy ? t('busy') : t('empty'))
						: React.createElement('div', { style: S.list }, rows),
					React.createElement('div', {
						style: hasBrowser ? S.foot : Object.assign({}, S.foot, S.footWarn),
					}, foot),
				)
			}

			const Title = (props) => {
				const t = typeof props.t === 'function' ? props.t : boundT
				return React.createElement('span', null, t('type.label'))
			}

			// ------------------------------------------------------------------ wire
			function apply(ctx) {
				ctxRef = ctx
				boundT = ctx.locale.bind(NS)

				ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'browser-bookmarks: copy')

				const slots = ctx.get('slots')
				if (slots === undefined) return

				// sidebarRightTabs mounts independently of this package, so the type
				// registration retries briefly instead of assuming it already exists.
				const registerType = () => {
					const tabs = ctx.get('sidebarRightTabs')
					if (tabs === undefined) return false
					try {
						const dispose = tabs.register({
							id: TAB_ID,
							kind: TAB_KIND,
							priority: 'extension',
							title: () => boundT('type.label'),
							guide: [{
								id: 'open',
								order: 45,
								title: () => boundT('guide.title'),
								description: () => boundT('guide.description'),
								icon: Glyph,
							}],
						})
						ctx.effect(() => dispose)
					} catch (error) {
						console.error('browser-bookmarks: could not register the tab type: ' + message(error))
					}
					return true
				}

				ctx.effect(() => {
					if (registerType()) return () => {}
					let attempts = 0
					const stop = ctx.interval(() => {
						attempts += 1
						if (registerType() || attempts >= 20) stop()
					}, 500)
					return stop
				})

				ctx.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register(
					{ name: 'sidebar.right.pane.tab', key: TAB_ID, locale: NS },
					Body,
				)))

				ctx.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register(
					{ name: 'sidebar.right.pane.tab.title', key: TAB_ID, locale: NS },
					Title,
				)))

				ctx.effect(() => slots.inject('conversation.session.header.utilities', () => slots.register(
					{
						name: 'conversation.session.header.utilities',
						id: TAB_ID,
						order: 45,
						label: () => boundT('type.label'),
						locale: NS,
					},
					Launch,
				)))
			}
			return apply
		})()

		/**
		 * Client half of the session-delete plugin.
		 *
		 * Adds a trash button to every conversation row in the left Workspace panel
		 * (archived conversations are ordinary rows there in current releases) and, on
		 * releases that still have the Settings -> Archived sessions list, to those
		 * rows too, then asks the Host half to delete the stored log.
		 *
		 * Both surfaces are package-internal components that publish no row-action
		 * slot, so the buttons are plain DOM nodes: the row element is located by its
		 * CSS-module suffix, its Session identity is read from the React fiber (the
		 * row's "node" prop, a sessionId prop, or the row's React key), and the button
		 * is inserted into the row's own hover-revealed actions container on the left
		 * panel or beside the row's Unarchive action in Settings, so it inherits the
		 * native layout and reveal behavior. Every injected node is removed again when
		 * the plugin unloads.
		 *
		 * Removing the log is not enough to make the row go away: the Host lists
		 * `attached ∪ persisted` Sessions, and an attached Session outlives its own log
		 * for the life of that Host process. A successful delete therefore also hides
		 * the row through a generated rule (see HIDDEN_KEY), which is the only surface
		 * a Client plugin can reach.
		 */

		/** Feature body, adopted verbatim from the standalone client bundle. */
		const installSessionDelete = (() => {
			var BASE = '/api/session-admin'
			var MARK = 'data-dsh-session-delete'
			var STYLE_ID = 'dsh-session-delete-css'
			var HIDDEN_MARK = 'data-dsh-session-delete-hidden'
			var HIDDEN_KEY = 'dsh-session-delete:hidden'
			var NS = 'dsh-session-delete'

			var zh = {
				button: '删除会话',
				confirmTitle: '删除会话',
				confirmText: '确定要删除会话“{title}”吗？聊天记录会从磁盘删除，且无法恢复。',
				cancel: '取消',
				confirm: '删除',
				deleting: '删除中…',
				failed: '删除失败：{message}',
				running: '该会话正在运行，请先停止后再删除。',
				notFound: '没有找到该会话的存储记录，可能已被删除。',
			}
			var en = {
				button: 'Delete conversation',
				confirmTitle: 'Delete conversation',
				confirmText: 'Delete conversation “{title}”? Its transcript is removed from disk and cannot be recovered.',
				cancel: 'Cancel',
				confirm: 'Delete',
				deleting: 'Deleting…',
				failed: 'Delete failed: {message}',
				running: 'This conversation is running. Stop it before deleting.',
				notFound: 'No stored log was found for this conversation; it may already be gone.',
			}
			/** Browser-derived fallback used until the app's own locale service answers. */
			var browserZh = String(document.documentElement.lang || navigator.language || '').toLowerCase().indexOf('zh') === 0
			/** The active UI language, preferring the composed locale service over the document. */
			function uiZh() {
				try {
					if (ctxRef !== null && typeof ctxRef.get === 'function') {
						var locale = ctxRef.get('locale')
						if (locale != null && typeof locale.getLocale === 'function') {
							var active = String(locale.getLocale().active || '').toLowerCase()
							if (active !== '') return active.indexOf('zh') === 0
						}
					}
				} catch (error) {
					/* fall through to the browser-derived guess */
				}
				return browserZh
			}
			var t = browserZh ? zh : en
			/** Re-resolve copy, so a late locale answer or a language switch is honored. */
			function refreshTexts() {
				t = uiZh() ? zh : en
			}

			var CSS = [
				'.dsh-sd-icon{width:16px;height:16px;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);border-radius:4px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex:none;font:inherit}',
				'.dsh-sd-icon:hover{color:var(--dsw-alias-state-error-primary)}',
				'.dsh-sd-archived{margin-right:8px}',
				'.dsh-sd-backdrop{position:fixed;inset:0;z-index:2147000000;display:flex;align-items:center;justify-content:center;background:rgba(15,17,20,.34);padding:24px}',
				'.dsh-sd-dialog{width:min(380px,100%);box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 12px 32px rgba(0,0,0,.18);padding:18px 20px 16px;font-size:13px;line-height:20px}',
				'.dsh-sd-dialog h2{margin:0 0 8px;font-size:15px;font-weight:600;line-height:22px}',
				'.dsh-sd-dialog p{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;word-break:break-word}',
				'.dsh-sd-error{display:none;margin-top:10px;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;word-break:break-word}',
				'.dsh-sd-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}',
				'.dsh-sd-btn{height:28px;padding:0 12px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}',
				'.dsh-sd-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
				'.dsh-sd-btn-danger{border-color:transparent;background:var(--dsw-alias-state-error-primary);color:#fff}',
				'.dsh-sd-btn[disabled]{opacity:.6;cursor:default}',
			].join('')

			var ctxRef = null
			var observer = null
			var timer = null
			var dialog = null

			function installStyle() {
				if (document.querySelector('style[' + MARK + ']') !== null) return
				var style = document.createElement('style')
				style.setAttribute(MARK, 'style')
				style.id = STYLE_ID
				style.textContent = CSS
				document.head.appendChild(style)
			}

			/**
			 * Sessions whose stored log this page already removed.
			 *
			 * The Host now lists `attached ∪ persisted` Sessions: a Session this host
			 * process has attached stays in that list for the life of the process, so
			 * deleting the durable log no longer drops its row — not even after a page
			 * reload, since the reload re-lists the same attached Session. Nothing on
			 * the Client can detach it, so the deleted ids are hidden by a generated
			 * rule keyed on the row's `data-row-key`, which survives re-renders and
			 * reloads (localStorage) and disappears with the plugin.
			 */
			var hiddenIds = null

			/** Load the hidden-id set once per page; an unavailable localStorage degrades to this page only. */
			function hiddenSet() {
				if (hiddenIds !== null) return hiddenIds
				var set = {}
				try {
					var raw = window.localStorage.getItem(HIDDEN_KEY)
					var parsed = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : null
					if (parsed !== null && typeof parsed.length === 'number') {
						for (var index = 0; index < parsed.length; index++) {
							if (typeof parsed[index] === 'string') set[parsed[index]] = true
						}
					}
				} catch (error) {
					/* no storage (private mode, disabled): the set lives in memory */
				}
				hiddenIds = set
				return hiddenIds
			}

			/** Persist the hidden-id set; a failure only costs the blocklist across reloads. */
			function saveHidden() {
				try {
					window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(Object.keys(hiddenSet())))
				} catch (error) {
					/* the in-memory set still hides the row until reload */
				}
			}

			/** Session ids are `[A-Za-z0-9._-]`; anything else never reaches the selector. */
			function selectorSafe(id) {
				return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
			}

			/** Replace the generated rule with one for every currently hidden Session. */
			function installHiddenStyle() {
				var ids = Object.keys(hiddenSet())
				var rules = []
				for (var index = 0; index < ids.length; index++) {
					if (!selectorSafe(ids[index])) continue
					rules.push('[data-row-key="session:' + ids[index] + '"]{display:none!important}')
				}
				if (rules.length === 0) return
				var style = document.querySelector('style[' + HIDDEN_MARK + ']')
				if (style === null) {
					style = document.createElement('style')
					style.setAttribute(HIDDEN_MARK, 'hidden')
					document.head.appendChild(style)
				}
				style.textContent = rules.join('')
			}

			/** Hide one deleted Session's row now, in later renders, and after a reload. */
			function hideSession(id) {
				var set = hiddenSet()
				if (set[id] === true) return
				set[id] = true
				saveHidden()
				installHiddenStyle()
			}

			function reactKey(el) {
				var keys = Object.keys(el)
				for (var i = 0; i < keys.length; i++) {
					if (keys[i].indexOf('__reactFiber$') === 0 || keys[i].indexOf('__reactInternalInstance$') === 0) return keys[i]
				}
				return null
			}

			/** The Session identity carried by an element's React fiber ancestry. */
			function sessionOf(el) {
				var key = reactKey(el)
				if (key === null) return null
				var fiber = el[key]
				var depth = 0
				while (fiber != null && depth < 80) {
					var props = fiber.memoizedProps
					if (props != null && typeof props === 'object') {
						var node = props.node
						if (node != null && typeof node.id === 'string' && node.id.indexOf('session-') === 0) {
							return { id: node.id, title: typeof node.title === 'string' ? node.title : '' }
						}
						if (typeof props.sessionId === 'string' && props.sessionId.indexOf('session-') === 0) {
							return { id: props.sessionId, title: '' }
						}
					}
					if (typeof fiber.key === 'string' && fiber.key.indexOf('session-') === 0) {
						return { id: fiber.key, title: '' }
					}
					fiber = fiber.return
					depth += 1
				}
				return null
			}

			function titleOf(row) {
				var title = row.querySelector('[class*="_title"]')
				if (title !== null) return (title.textContent || '').trim()
				return (row.textContent || '').trim().slice(0, 80)
			}

			function icon() {
				return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
					'<path d="M2.75 4.25h10.5M6.4 4.25v-.9c0-.5.3-.85.8-.85h1.6c.5 0 .8.35.8.85v.9M4.3 4.25l.55 8.6c.03.48.43.85.91.85h4.48c.48 0 .88-.37.91-.85l.55-8.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>' +
					'<path d="M6.6 6.9v4M9.4 6.9v4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>' +
					'</svg>'
			}

			function buttonLabel(info) {
				return t.button + '“' + (info.title === '' ? info.id : info.title) + '”'
			}

			function bindDelete(button, info) {
				button.addEventListener('click', function (event) {
					event.preventDefault()
					event.stopPropagation()
					confirmDelete(info)
				})
			}

			function makeIconButton(info) {
				var button = document.createElement('button')
				button.type = 'button'
				button.setAttribute(MARK, info.id)
				button.className = 'dsh-sd-icon'
				button.setAttribute('aria-label', buttonLabel(info))
				button.setAttribute('title', buttonLabel(info))
				button.innerHTML = icon()
				bindDelete(button, info)
				return button
			}

			function makeArchivedButton(info) {
				var button = document.createElement('button')
				button.type = 'button'
				button.setAttribute(MARK, info.id)
				button.className = 'dsh-sd-btn dsh-sd-archived'
				button.setAttribute('aria-label', buttonLabel(info))
				button.setAttribute('title', buttonLabel(info))
				button.textContent = t.confirm
				bindDelete(button, info)
				return button
			}

			/** One conversation row in the left Workspace panel. */
			function sweepSidebar() {
				var rows = document.querySelectorAll('[class*="_sessionRow"]')
				for (var i = 0; i < rows.length; i++) {
					var row = rows[i]
					var actions = row.querySelector('[class*="_rowActions"]')
					if (actions === null) continue
					if (actions.querySelector('[' + MARK + ']') !== null) continue
					var info = sessionOf(row)
					if (info === null) continue
					if (info.title === '') info.title = titleOf(row)
					actions.insertBefore(makeIconButton(info), actions.firstChild)
				}
			}

			/** The Session id a list row is itself keyed by, independent of its copy. */
			function rowSessionId(row) {
				var key = reactKey(row)
				if (key === null) return null
				var fiber = row[key]
				if (fiber != null && typeof fiber.key === 'string' && fiber.key.indexOf('session-') === 0) return fiber.key
				return null
			}

			/**
			 * One archived-conversation row in Settings: an <li> whose own React key is
			 * a Session id and which carries exactly one row action (Unarchive). Kept
			 * structural rather than label-matched so it survives any UI language.
			 */
			function sweepArchived() {
				var rows = document.querySelectorAll('li')
				for (var i = 0; i < rows.length; i++) {
					var row = rows[i]
					if (row.querySelector('[' + MARK + ']') !== null) continue
					var sessionId = rowSessionId(row)
					if (sessionId === null) continue
					var action = null
					for (var j = 0; j < row.children.length; j++) {
						var child = row.children[j]
						if (child.tagName === 'BUTTON' && !child.hasAttribute(MARK)) {
							action = child
							break
						}
					}
					if (action === null) continue
					var info = { id: sessionId, title: titleOf(row) }
					row.insertBefore(makeArchivedButton(info), action)
				}
			}

			function refreshSessions() {
				try {
					if (ctxRef === null || typeof ctxRef.get !== 'function') return
					var sessions = ctxRef.get('sessions')
					if (sessions != null && typeof sessions.refresh === 'function') sessions.refresh().catch(function () {})
				} catch (error) {
					console.warn('session-delete: session list refresh failed', error)
				}
			}

			function messageFor(body, fallback) {
				if (body != null && body.error === 'session-running') return t.running
				if (body != null && body.error === 'not-found') return t.notFound
				if (body != null && typeof body.message === 'string' && body.message !== '') return body.message
				return fallback
			}

			function closeDialog() {
				if (dialog === null) return
				var current = dialog
				dialog = null
				current.remove()
			}

			function onKeyDown(event) {
				if (dialog !== null && event.key === 'Escape') {
					event.preventDefault()
					closeDialog()
				}
			}

			function confirmDelete(info) {
				closeDialog()
				var title = info.title === '' ? info.id : info.title
				var backdrop = document.createElement('div')
				backdrop.className = 'dsh-sd-backdrop'
				var panel = document.createElement('div')
				panel.className = 'dsh-sd-dialog'
				panel.setAttribute('role', 'dialog')
				panel.setAttribute('aria-modal', 'true')
				var heading = document.createElement('h2')
				heading.textContent = t.confirmTitle
				var body = document.createElement('p')
				body.textContent = t.confirmText.split('{title}').join(title)
				var error = document.createElement('div')
				error.className = 'dsh-sd-error'
				var actions = document.createElement('div')
				actions.className = 'dsh-sd-actions'
				var cancel = document.createElement('button')
				cancel.type = 'button'
				cancel.className = 'dsh-sd-btn'
				cancel.textContent = t.cancel
				cancel.addEventListener('click', closeDialog)
				var confirm = document.createElement('button')
				confirm.type = 'button'
				confirm.className = 'dsh-sd-btn dsh-sd-btn-danger'
				confirm.textContent = t.confirm
				confirm.addEventListener('click', function () {
					confirm.disabled = true
					cancel.disabled = true
					confirm.textContent = t.deleting
					fetch(BASE + '/delete', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ sessionId: info.id }),
					}).then(function (response) {
						return response.json().catch(function () { return {} }).then(function (payload) {
							return { ok: response.ok, payload: payload }
						})
					}).then(function (result) {
						// A log that is already gone is the same user intent: hide the leftover
						// row (the Host keeps it listed while its attachment lives) instead of
						// failing on a Session the operator cannot retry any other way.
						if (!result.ok && !(result.payload !== null && result.payload !== undefined && result.payload.error === 'not-found')) {
							throw new Error(messageFor(result.payload, 'HTTP ' + String(result.payload && result.payload.error)))
						}
						hideSession(info.id)
						closeDialog()
						refreshSessions()
						sweep()
					}).catch(function (failure) {
						error.textContent = t.failed.split('{message}').join(failure && failure.message ? failure.message : String(failure))
						error.style.display = 'block'
						confirm.disabled = false
						cancel.disabled = false
						confirm.textContent = t.confirm
					})
				})
				actions.appendChild(cancel)
				actions.appendChild(confirm)
				panel.appendChild(heading)
				panel.appendChild(body)
				panel.appendChild(error)
				panel.appendChild(actions)
				backdrop.appendChild(panel)
				backdrop.addEventListener('mousedown', function (event) {
					if (event.target === backdrop) closeDialog()
				})
				document.body.appendChild(backdrop)
				dialog = backdrop
				confirm.focus()
			}

			function sweep() {
				try {
					refreshTexts()
					sweepSidebar()
					sweepArchived()
				} catch (error) {
					console.warn('session-delete: sweep failed', error)
				}
			}

			function schedule() {
				if (timer !== null) return
				timer = setTimeout(function () {
					timer = null
					sweep()
				}, 250)
			}

			function apply(ctx) {
				ctxRef = ctx
				installStyle()
				installHiddenStyle()
				sweep()
				observer = new MutationObserver(schedule)
				observer.observe(document.body, { childList: true, subtree: true })
				document.addEventListener('keydown', onKeyDown, true)
				ctx.effect(function () {
					return function () {
						if (observer !== null) {
							observer.disconnect()
							observer = null
						}
						document.removeEventListener('keydown', onKeyDown, true)
						if (timer !== null) {
							clearTimeout(timer)
							timer = null
						}
						closeDialog()
						var injected = document.querySelectorAll('button[' + MARK + ']')
						for (var index = 0; index < injected.length; index++) injected[index].remove()
						var style = document.querySelector('style[' + MARK + ']')
						if (style !== null) style.remove()
						var hiddenStyle = document.querySelector('style[' + HIDDEN_MARK + ']')
						if (hiddenStyle !== null) hiddenStyle.remove()
						hiddenIds = null
					}
				}, NS + ': teardown')
			}
			return apply
		})()

		/**
		 * Client half of the sidebar-swap bundle.
		 *
		 * Adds one switch to Settings -> General that swaps the shell's two side
		 * columns: the Workspace/Session list moves to the frame's trailing track and
		 * the right panel (files, terminal, documents) moves to its leading track,
		 * while the Conversation keeps the center. Everything happens on top of the
		 * shipped AppFrame: the plugin marks the frame's three in-flow columns, reverses
		 * the grid's inline axis so each column keeps its own track while that track
		 * lands on the other side of the frame, mirrors the dividers, the right panel's
		 * anchored edge and its slide-out direction, and keeps the frame's own drag
		 * handles on the boundary they resize - mirroring the pointer delta, so a drag
		 * still grows the column the cursor moves toward.
		 *
		 * The preference lives in this browser's localStorage. Every mark, style tag,
		 * observer and listener is removed again when the plugin unloads.
		 */

		/** Feature body, adopted verbatim from the standalone client bundle. */
		const installSidebarSwap = (() => {
			var h = React.createElement

			/** Locale namespace, the browser preference key, and the marks this plugin owns. */
			var NS = 'dsh-sidebar-swap'
			var STORAGE_KEY = 'dsh.sidebar-swap.enabled'
			var ROOT_ATTR = 'data-dsh-sidebar-swap'
			var GEOMETRY_ATTR = 'data-dsh-swap-geometry'
			var FRAME_ATTR = 'data-dsh-swap-frame'
			var COLUMN_ATTR = 'data-dsh-swap-col'
			var STYLE_ATTR = 'data-dsh-sidebar-swap-css'
			var SIDEBAR_LEFT_VAR = '--dsh-swap-handle-sidebar'
			var RIGHTBAR_LEFT_VAR = '--dsh-swap-handle-rightbar'
			/** The shell nodes whose (re)mounting needs another sync pass. */
			var WATCH_SELECTOR = '[' + COLUMN_ATTR + '],[data-rightbar-col],[data-side],[data-sidebar-right-session]'

			var zh = {
				title: '左右侧栏互换',
				description: '会话列表移到右边，文件 / 终端 / 文档面板移到左边；分隔条仍可拖动调宽。开关记在本机浏览器里。',
				switchLabel: '互换左右侧栏',
				on: '已互换',
				off: '默认',
			}
			var en = {
				title: 'Swap side columns',
				description: 'Moves the conversation list to the right and the files, terminal and document panel to the left; the dividers still resize both. Kept in this browser.',
				switchLabel: 'Swap the left and right side columns',
				on: 'Swapped',
				off: 'Default',
			}

			/** Bound namespace lookup, replaced by the composed locale service in apply(). */
			var boundT = null
			/** Browser-derived fallback used until the app's own locale service answers. */
			var browserZh = String((typeof navigator !== 'undefined' && (navigator.language || navigator.userLanguage)) || 'en').toLowerCase().indexOf('zh') === 0

			/** Localized text from the bundled dictionary when no service is bound. */
			function fallbackT(key) {
				var dict = browserZh ? zh : en
				return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key
			}

			/** Localized text for one key of this plugin's namespace. */
			function t(key) {
				return boundT === null ? fallbackT(key) : boundT(key)
			}

			var CSS = `
	/* ---- the preference row: host row pattern, title/description beside the control ---- */
	.dshss_row{border-bottom:.5px solid var(--dsw-alias-border-l2);align-items:center;gap:8px;padding:16px 0;display:flex}
	.dshss_rowText{flex-direction:column;flex:1;gap:4px;min-width:0;padding-right:48px;display:flex}
	.dshss_title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:400;line-height:22px}
	.dshss_desc{color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:400;line-height:18px}
	.dshss_control{align-items:center;gap:8px;display:inline-flex}
	.dshss_switch{border-radius:var(--dsw-radius-md);box-sizing:border-box;height:36px;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:13px;line-height:18px;background:0 0;border:0;align-items:center;gap:8px;padding:0 8px;display:inline-flex}
	.dshss_switch:hover{color:var(--dsw-alias-label-primary)}
	.dshss_switch:focus-visible{outline:1px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
	.dshss_track{background:var(--dsw-alias-border-l2);border-radius:9px;width:30px;height:18px;transition:background-color .12s var(--ds-ease-in-out);flex:none;display:inline-block;position:relative}
	.dshss_track[data-on=true]{background:var(--dsw-alias-state-business-primary)}
	.dshss_thumb{corner-shape:round;background:var(--dsw-alias-bg-layer-1);border-radius:50%;width:12px;height:12px;transition:transform .12s var(--ds-ease-in-out);position:absolute;top:3px;left:3px}
	.dshss_track[data-on=true] .dshss_thumb{transform:translate(12px)}
	.dshss_state{white-space:nowrap}

	/* ---- trade sides: reverse the grid's inline axis ----
	   Each column keeps the track that already carries its own width: the sidebar's
	   exact fixed-width track moves to the frame's trailing edge and the right panel's
	   max-capped track (zero while hidden) moves to its leading edge. Placing the
	   columns into each other's tracks instead would hand the sidebar the panel's
	   width, so the axis, not the items, is what flips. The columns stay LTR, so
	   nothing inside them mirrors. ---- */
	html[data-dsh-sidebar-swap] [data-dsh-swap-frame]{direction:rtl}
	html[data-dsh-sidebar-swap] [data-dsh-swap-frame] > *{direction:ltr}
	/* The same flip straight off the shipped marker, so the very first paint of the
	   frame is already swapped and does not have to wait for this module's marks. */
	html[data-dsh-sidebar-swap] div:has(> [data-rightbar-col]){direction:rtl}
	html[data-dsh-sidebar-swap] div:has(> [data-rightbar-col]) > *{direction:ltr}

	/* ---- dividers follow the columns they separate ---- */
	html[data-dsh-sidebar-swap] [data-dsh-swap-col=sidebar]{border-right:none;border-left:.5px solid var(--dsw-alias-border-l3)}
	html[data-dsh-sidebar-swap][data-platform=darwin] [data-dsh-swap-col=center]{border-left:none;border-right:.5px solid var(--dsw-alias-border-l3)}
	html[data-dsh-sidebar-swap][data-platform=darwin] [data-dsh-swap-frame][data-sidebar-collapsed] [data-dsh-swap-col=center]{border-right:none}
	html[data-dsh-sidebar-swap][data-windows-titlebar] [data-dsh-swap-col=sidebar]{border-left:none}
	html[data-dsh-sidebar-swap][data-windows-titlebar] [data-dsh-swap-col=rightbar]{background:var(--dsw-alias-bg-base);border-radius:var(--dsh-windows-content-radius) 0 0 0;corner-shape:round}
	html[data-dsh-sidebar-swap][data-windows-titlebar] [data-dsh-swap-frame]:not([data-rightbar-collapsed]) [data-dsh-swap-col=center]{border-radius:0}

	/* ---- the right panel anchors to the frame's leading edge and slides out toward it ----
	   Keyed on [data-sidebar-right-panel], which only the panel itself carries: the
	   per-Session wrapper carries data-sidebar-right-session too and is never "open". ---- */
	html[data-dsh-sidebar-swap] [data-sidebar-right-panel]{right:auto;left:0}
	html[data-dsh-sidebar-swap] [data-sidebar-right-panel]:not([data-sidebar-right-open]) [data-dockkit-host=dock],
	html[data-dsh-sidebar-swap] [data-sidebar-right-panel]:not([data-sidebar-right-open]) [data-dockkit-empty],
	html[data-dsh-sidebar-swap] [data-sidebar-right-panel]:not([data-sidebar-right-open]) [data-dockkit-divider]{transform:translateX(calc(-1 * var(--dsh-sidebar-width)))}
	html[data-dsh-sidebar-swap] [data-sidebar-right-toggle] svg{transform:none}

	/* ---- drag handles sit on the boundary they resize, measured after every layout change ---- */
	html[data-dsh-sidebar-swap][data-dsh-swap-geometry] [data-dsh-swap-frame] > [data-side=sidebar]{left:var(--dsh-swap-handle-sidebar,0px) !important}
	html[data-dsh-sidebar-swap][data-dsh-swap-geometry] [data-dsh-swap-frame] > [data-side=rightbar]{left:var(--dsh-swap-handle-rightbar,0px) !important}
	`

			/* ------------------------------------------------------------------ *
			 * Preference: one boolean, persisted in this browser.
			 * ------------------------------------------------------------------ */
			var enabled = false
			var listeners = []

			/** The stored preference; a browser that refuses storage reports the default. */
			function readStored() {
				try {
					return window.localStorage.getItem(STORAGE_KEY) === '1'
				} catch (error) {
					return false
				}
			}

			/** Persist the preference; a browser that refuses storage still gets the toggle for this page. */
			function writeStored(value) {
				try {
					window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
				} catch (error) {
					/* nothing to do: the switch just does not survive a reload here */
				}
			}

			/** @returns an unsubscriber for one row listener. */
			function subscribe(listener) {
				listeners.push(listener)
				return function () {
					var at = listeners.indexOf(listener)
					if (at >= 0) listeners.splice(at, 1)
				}
			}

			/** Notify every mounted row. */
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
			 * Shell controller: marks, geometry and drag mirroring.
			 * ------------------------------------------------------------------ */
			var refs = { frame: null, sidebar: null, center: null, rightbar: null }
			var tagged = []
			var styleTag = null
			var documentObserver = null
			var resizeObserver = null
			var observed = []
			var drag = null
			var probeTimer = null
			var rafId = null
			var timers = []
			var discoveryWarned = false

			/** Insert this plugin's stylesheet once. */
			function installStyles() {
				if (styleTag !== null && styleTag.isConnected === true) return
				styleTag = document.createElement('style')
				styleTag.setAttribute(STYLE_ATTR, '')
				styleTag.textContent = CSS
				document.head.appendChild(styleTag)
			}

			/** Remove this plugin's stylesheet. */
			function removeStyles() {
				if (styleTag !== null) {
					styleTag.remove()
					styleTag = null
				}
			}

			/** Drop every mark this plugin put on the shell, leaving the shipped layout intact. */
			function clearTags() {
				for (var index = 0; index < tagged.length; index += 1) {
					tagged[index].removeAttribute(FRAME_ATTR)
					tagged[index].removeAttribute(COLUMN_ATTR)
				}
				tagged = []
			}

			/**
			 * Find the frame and mark its three in-flow columns. The frame renders the
			 * sidebar column, the center column and the rightbar column in that order;
			 * its overlays, handles and window-chrome seat are absolutely positioned and
			 * therefore never part of the grid flow.
			 * @returns whether the shell was found and marked.
			 */
			function discover() {
				var rightbar = document.querySelector('[data-rightbar-col]')
				if (rightbar === null) {
					refs.frame = null
					clearTags()
					return false
				}
				var frame = rightbar.parentElement
				if (frame === null) {
					refs.frame = null
					clearTags()
					return false
				}
				var flow = []
				for (var index = 0; index < frame.children.length; index += 1) {
					var child = frame.children[index]
					if (window.getComputedStyle(child).position === 'absolute') continue
					flow.push(child)
				}
				if (flow.length !== 3 || flow[2] !== rightbar) {
					if (!discoveryWarned) {
						discoveryWarned = true
						console.error(NS + ': the shell frame no longer has three in-flow columns; leaving the layout alone')
					}
					refs.frame = null
					clearTags()
					return false
				}
				discoveryWarned = false
				refs.frame = frame
				refs.sidebar = flow[0]
				refs.center = flow[1]
				refs.rightbar = flow[2]
				frame.setAttribute(FRAME_ATTR, '')
				flow[0].setAttribute(COLUMN_ATTR, 'sidebar')
				flow[1].setAttribute(COLUMN_ATTR, 'center')
				flow[2].setAttribute(COLUMN_ATTR, 'rightbar')
				tagged = [frame, flow[0], flow[1], flow[2]]
				return true
			}

			/** Whether one mutation record's node is (or contains) something this plugin measures. */
			function isWatched(node) {
				if (node.nodeType !== 1) return false
				if (typeof node.matches === 'function' && node.matches(WATCH_SELECTOR) === true) return true
				return typeof node.querySelector === 'function' && node.querySelector(WATCH_SELECTOR) !== null
			}

			/** Re-sync only when a watched node mounted or unmounted; chat streaming stays free. */
			function onDocumentMutations(records) {
				for (var index = 0; index < records.length; index += 1) {
					var record = records[index]
					if (record.type !== 'childList') continue
					var added = record.addedNodes
					var removed = record.removedNodes
					for (var at = 0; at < added.length; at += 1) {
						if (isWatched(added[at])) {
							schedule()
							return
						}
					}
					for (var out = 0; out < removed.length; out += 1) {
						if (isWatched(removed[out])) {
							schedule()
							return
						}
					}
				}
			}

			/** Observe the nodes whose size changes move a boundary. */
			function observeNodes() {
				var wanted = [refs.frame, refs.sidebar, refs.center, refs.rightbar]
				var panels = refs.rightbar.querySelectorAll('[data-sidebar-right-panel]')
				for (var index = 0; index < panels.length; index += 1) wanted.push(panels[index])
				if (wanted.length === observed.length) {
					var same = true
					for (var at = 0; at < wanted.length; at += 1) {
						if (wanted[at] !== observed[at]) {
							same = false
							break
						}
					}
					if (same) return
				}
				if (resizeObserver !== null) resizeObserver.disconnect()
				resizeObserver = new ResizeObserver(schedule)
				observed = wanted
				for (var each = 0; each < wanted.length; each += 1) resizeObserver.observe(wanted[each])
			}

			/* ------------------------------------------------------------------ *
			 * Drag mirroring.
			 *
			 * The shipped handle computes its width change from
			 * `clientX - pointerdownX`, which grows its column toward the frame's
			 * trailing edge. Once the columns have traded sides the same handle must
			 * grow toward the opposite edge, so the gesture is replayed with the
			 * pointer's X reflected around the position where the drag began.
			 *
			 * The real move and up are swallowed in the WINDOW's capture phase: that
			 * runs before every other listener on the page - including the shell's own
			 * handlers, wherever they are attached and in either phase - so the shell
			 * can never also process the unmirrored event and win the last write. The
			 * real pointerdown is left untouched, so the shell still arms its drag,
			 * takes its pointer capture and fixes its origin exactly as it would
			 * without this plugin.
			 * ------------------------------------------------------------------ */

			/** One replayed pointer event carrying a reflected clientX. */
			function mirroredEvent(type, event, clientX) {
				var clone = new window.PointerEvent(type, {
					bubbles: true,
					cancelable: true,
					composed: true,
					pointerId: event.pointerId,
					pointerType: event.pointerType,
					isPrimary: event.isPrimary,
					clientX: clientX,
					clientY: event.clientY,
					button: event.button,
					buttons: event.buttons,
					ctrlKey: event.ctrlKey,
					shiftKey: event.shiftKey,
					altKey: event.altKey,
					metaKey: event.metaKey,
				})
				clone.__dshSidebarSwapSynthetic = true
				return clone
			}

			/**
			 * The frame's own drag handle under one event's target, when that is what
			 * was grabbed. The frame is resolved from the handle itself - a div whose
			 * direct children include the shipped rightbar column - so a stale cached
			 * frame never disables the mirroring.
			 * @returns the handle element, or null.
			 */
			function grabbedHandle(event) {
				var node = event.target
				if (node === null || typeof node.closest !== 'function') return null
				node = node.closest('[data-side]')
				if (node === null) return null
				var frame = node.parentElement
				if (frame === null || frame.querySelector(':scope > [data-rightbar-col]') === null) return null
				return node
			}

			/** Replay one swallowed event on the handle, with the pointer reflected around the drag's origin. */
			function replayDrag(event, type) {
				var active = drag
				if (active === null) return
				var target = active.element
				if (target.isConnected !== true) {
					target = refs.frame === null || active.side === null
						? null
						: refs.frame.querySelector(':scope > [data-side=' + JSON.stringify(active.side) + ']')
				}
				if (target === null) return
				target.dispatchEvent(mirroredEvent(type, event, 2 * active.origin - event.clientX))
			}

			function onWindowPointerDown(event) {
				if (!enabled || event.__dshSidebarSwapSynthetic === true || event.button !== 0) return
				if (typeof event.pointerId !== 'number') return
				var handle = grabbedHandle(event)
				if (handle === null) return
				if (probeTimer !== null) {
					window.clearTimeout(probeTimer)
					probeTimer = null
				}
				var frame = handle.parentElement
				drag = {
					id: event.pointerId,
					origin: event.clientX,
					side: handle.getAttribute('data-side'),
					element: handle,
					frame: frame,
					template: frame.style.gridTemplateColumns,
					boundary: document.documentElement.style.getPropertyValue(SIDEBAR_LEFT_VAR),
					deaf: false,
					probing: false,
				}
			}

			/**
			 * One-shot safety net: if the shell ignores the replayed events (no column
			 * geometry moved after a deliberate drag), stop swallowing the real ones so
			 * the divider still drags - with the shell's own direction - instead of
			 * freezing, and say so once in the console.
			 */
			function proveShellReacts(active) {
				probeTimer = window.setTimeout(function () {
					probeTimer = null
					if (drag !== active || active.deaf === true) return
					var template = active.frame.isConnected === true ? active.frame.style.gridTemplateColumns : null
					var boundary = document.documentElement.style.getPropertyValue(SIDEBAR_LEFT_VAR)
					if (template !== active.template || boundary !== active.boundary) return
					active.deaf = true
					console.warn(NS + ': the shell ignored the mirrored drag events; using its own drag direction for this gesture')
				}, 160)
			}

			function onWindowPointerMove(event) {
				if (drag === null || event.__dshSidebarSwapSynthetic === true) return
				if (event.pointerId !== drag.id) return
				if (drag.deaf === true) return
				event.stopPropagation()
				event.stopImmediatePropagation()
				var active = drag
				replayDrag(event, 'pointermove')
				if (active.probing === false && Math.abs(event.clientX - active.origin) >= 8) {
					active.probing = true
					proveShellReacts(active)
				}
			}

			function onWindowPointerUp(event) {
				if (drag === null || event.__dshSidebarSwapSynthetic === true) return
				if (event.pointerId !== drag.id) return
				if (drag.deaf === true) {
					drag = null
					return
				}
				event.stopPropagation()
				event.stopImmediatePropagation()
				replayDrag(event, 'pointerup')
				drag = null
			}

			/** A cancelled pointer ends the gesture without a width write. */
			function onWindowPointerCancel(event) {
				if (drag === null || event.pointerId !== drag.id) return
				drag = null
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

			/** Drop the measured handle geometry, returning the handles to the shell's own positions. */
			function clearGeometry() {
				var root = document.documentElement
				root.removeAttribute(GEOMETRY_ATTR)
				root.style.removeProperty(SIDEBAR_LEFT_VAR)
				root.style.removeProperty(RIGHTBAR_LEFT_VAR)
			}

			/**
			 * Measure where each swapped boundary is and publish it for the handle rules.
			 * The sidebar handle belongs on the sidebar column's leading edge and the right
			 * handle on the panel's trailing edge - the boundary the cursor is meant to
			 * follow once the columns have traded sides.
			 */
			function syncGeometry() {
				var frame = refs.frame
				if (frame === null || frame.isConnected !== true) {
					clearGeometry()
					return
				}
				var frameRect = frame.getBoundingClientRect()
				if (frameRect.width <= 0) {
					clearGeometry()
					return
				}
				var panel = refs.rightbar.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]')
				if (panel === null || panel.offsetParent === null) {
					var panels = refs.rightbar.querySelectorAll('[data-sidebar-right-panel]')
					panel = null
					for (var index = 0; index < panels.length; index += 1) {
						if (panels[index].offsetParent !== null) {
							panel = panels[index]
							break
						}
					}
				}
				var leadingEdge = refs.sidebar.getBoundingClientRect().left
				var trailingEdge = panel === null ? refs.rightbar.getBoundingClientRect().right : panel.getBoundingClientRect().right
				var root = document.documentElement
				root.style.setProperty(SIDEBAR_LEFT_VAR, Math.round(leadingEdge - frameRect.left) + 'px')
				root.style.setProperty(RIGHTBAR_LEFT_VAR, Math.round(trailingEdge - frameRect.left) + 'px')
				root.setAttribute(GEOMETRY_ATTR, '')
			}

			/** One throttled pass: mark the columns, observe them, measure the boundaries. */
			function sync() {
				if (!enabled) return
				if (!discover()) {
					clearGeometry()
					return
				}
				observeNodes()
				syncGeometry()
			}

			/** Coalesce every trigger into one pass per frame. */
			function schedule() {
				if (rafId !== null) return
				rafId = window.requestAnimationFrame(function () {
					rafId = null
					sync()
				})
			}

			/** Re-sync now and again while the shell's column transition settles. */
			function scheduleSettled() {
				schedule()
				timers.push(window.setTimeout(schedule, 60))
				timers.push(window.setTimeout(schedule, 320))
				timers.push(window.setTimeout(schedule, 700))
			}

			/** Turn the shell override on or off for this page. */
			function applyPreference() {
				if (enabled) {
					document.documentElement.setAttribute(ROOT_ATTR, '')
					scheduleSettled()
					return
				}
				document.documentElement.removeAttribute(ROOT_ATTR)
				clearGeometry()
				drag = null
			}

			/** Store the user's choice and apply it to the live shell. */
			function setSwapEnabled(value) {
				var next = value === true
				writeStored(next)
				if (next === enabled) {
					publish()
					return
				}
				enabled = next
				applyPreference()
				publish()
			}

			/** Install the stylesheet, read the stored preference and start watching the shell. */
			function startShell() {
				installStyles()
				enabled = readStored()
				applyPreference()
				documentObserver = new MutationObserver(onDocumentMutations)
				documentObserver.observe(document.documentElement, { childList: true, subtree: true })
				window.addEventListener('resize', schedule)
				addDragListeners()
			}

			/** Remove every mark, style, observer and listener this plugin installed. */
			function teardownShell() {
				for (var index = 0; index < timers.length; index += 1) window.clearTimeout(timers[index])
				timers = []
				if (rafId !== null) {
					window.cancelAnimationFrame(rafId)
					rafId = null
				}
				if (documentObserver !== null) {
					documentObserver.disconnect()
					documentObserver = null
				}
				if (resizeObserver !== null) {
					resizeObserver.disconnect()
					resizeObserver = null
				}
				observed = []
				window.removeEventListener('resize', schedule)
				removeDragListeners()
				drag = null
				if (probeTimer !== null) {
					window.clearTimeout(probeTimer)
					probeTimer = null
				}
				clearGeometry()
				clearTags()
				document.documentElement.removeAttribute(ROOT_ATTR)
				removeStyles()
				refs = { frame: null, sidebar: null, center: null, rightbar: null }
			}

			/* ------------------------------------------------------------------ *
			 * The General settings row.
			 * ------------------------------------------------------------------ */
			/**
			 * The preference row: title, description and one switch.
			 * @param props - composed slot props; the framework's `t` when the locale seat is injected.
			 * @returns the row element tree.
			 */
			function SidebarSwapRow(props) {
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
				return h('div', { className: 'dshss_row' },
					h('div', { className: 'dshss_rowText' },
						h('div', { className: 'dshss_title' }, translate('title')),
						h('div', { className: 'dshss_desc' }, translate('description'))),
					h('div', { className: 'dshss_control' },
						h('button', {
							type: 'button',
							role: 'switch',
							'aria-checked': value ? 'true' : 'false',
							'aria-label': translate('switchLabel'),
							className: 'dshss_switch',
							onClick: function () {
								setSwapEnabled(!value)
							},
						},
							h('span', {
								className: 'dshss_track',
								'data-on': value ? 'true' : 'false',
								'aria-hidden': 'true',
							}, h('span', { className: 'dshss_thumb' })),
							h('span', { className: 'dshss_state' }, value ? translate('on') : translate('off')))))
			}

			/**
			 * Client plugin body: own the shell override and contribute the Settings row
			 * that writes it.
			 * @param ctx - client cordis context.
			 */
			function apply(ctx) {
				var slots = ctx.slots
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
					return slots.inject('settings.general.item', function () {
						return slots.register({
							name: 'settings.general.item',
							id: 'sidebar-swap',
							order: 13,
							label: function () {
								return t('title')
							},
							locale: NS,
						}, SidebarSwapRow)
					})
				}, NS + ': settings row')
			}
			return apply
		})()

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

		/**
		 * 工作区行「...」菜单里的「在资源管理器中打开」。
		 *
		 * 那个菜单是 ui-workspace 里硬编码的两项（重命名 / 删除工作区），没有可注册的
		 * slot，所以这一行只能补到菜单 DOM 上：克隆同一菜单里的一个菜单项（连主题类名
		 * 与悬停样式一起拿到），换掉文案与图标，插在带 danger 类的那一项（删除工作区）
		 * 之前。
		 *
		 * 工作区目录从 React fiber 上读：菜单项的 fiber 往上，最近的 ProjectRowItem 的
		 * `group` 上带着 `cwd`（绝对路径）。如果最近的是会话行（`node.id`），说明这是
		 * 会话菜单，直接跳过 —— 这一项只出现在工作区菜单里。
		 *
		 * 打开动作不经过本插件的宿主半边：官方 Session Remote 的
		 * `openWorkspacePath({ path, action: 'reveal' })` 会先校验路径，再在桌面的文件
		 * 管理器里定位它（Windows 资源管理器 / macOS 访达 / Linux 的 xdg-open）。
		 */
		const installWorkspaceReveal = (() => {
			/** 本特性插入的每一处 DOM 都挂这个标记，卸载时按它清理。 */
			var MARK = 'data-dsh-gui-tweaks-reveal'
			/** 菜单项的形状（ui-primitives 的 Menu 渲染出的行）。 */
			var MENU_ITEM = 'button[role="menuitem"]'
			/** 兜底文案的命名空间，也是 locale 注册用的 key。 */
			var NS = 'dsh-gui-tweaks/reveal'
			var SVG_NS = 'http://www.w3.org/2000/svg'

			var zh = {
				menu: '在资源管理器中打开',
				failed: '打不开这个目录：宿主上没有可用的桌面，或这个路径已经不可用了。',
			}
			var en = {
				menu: 'Open in file manager',
				failed: 'Could not open this directory: no desktop on the host, or the path is unavailable.',
			}

			/** 还没消失的提示条，卸载时一并清掉。 */
			var toasts = []

			/**
			 * 外链箭头图标：尺寸与颜色都跟着菜单项的图标槽走（currentColor）。
			 * @returns svg 元素。
			 */
			function createIcon() {
				var svg = document.createElementNS(SVG_NS, 'svg')
				svg.setAttribute('viewBox', '0 0 16 16')
				svg.setAttribute('width', '14')
				svg.setAttribute('height', '14')
				svg.setAttribute('fill', 'none')
				svg.setAttribute('stroke', 'currentColor')
				svg.setAttribute('stroke-width', '1.2')
				svg.setAttribute('stroke-linecap', 'round')
				svg.setAttribute('stroke-linejoin', 'round')
				svg.setAttribute('aria-hidden', 'true')
				var box = document.createElementNS(SVG_NS, 'path')
				box.setAttribute('d', 'M6.4 3.4H3.6v9h9V9.6')
				var arrow = document.createElementNS(SVG_NS, 'path')
				arrow.setAttribute('d', 'M9.6 3.4h3v3M12.6 3.4 7.8 8.2')
				svg.appendChild(box)
				svg.appendChild(arrow)
				return svg
			}

			/**
			 * DOM 节点上的 React fiber 键（React 17/18 是 __reactFiber$，更早的是
			 * __reactInternalInstance$）。
			 * @param element - 任意元素。
			 * @returns 键名，或 null。
			 */
			function fiberKeyOf(element) {
				var keys = Object.keys(element)
				for (var index = 0; index < keys.length; index++) {
					var key = keys[index]
					if (key.indexOf('__reactFiber$') === 0 || key.indexOf('__reactInternalInstance$') === 0) return key
				}
				return null
			}

			/**
			 * 沿着 fiber 往上找最近的行 props：工作区行给绝对路径，会话行给 undefined。
			 *
			 * 只认最近的第一个：ProjectRowItem 的 `group.cwd` 是工作区目录，而
			 * SessionNodeItem 的 `node.id` 说明这是会话菜单 —— 会话行在工作区分组之下，
			 * 继续往上走也会撞见工作区的 `group`，所以不能无脑找 cwd。
			 * @param button - 菜单项按钮。
			 * @returns 工作区目录的绝对路径，或 undefined（不是工作区菜单）。
			 */
			function workspacePathOf(button) {
				var key = fiberKeyOf(button)
				if (key === null) return undefined
				var fiber = button[key]
				var depth = 0
				while (fiber !== null && fiber !== undefined && depth < 80) {
					var props = fiber.memoizedProps
					if (props !== null && typeof props === 'object') {
						var group = props.group
						if (group !== null && typeof group === 'object'
							&& typeof group.cwd === 'string' && group.cwd !== '') return group.cwd
						var node = props.node
						if (node !== null && typeof node === 'object' && typeof node.id === 'string') return undefined
					}
					fiber = fiber.return
					depth += 1
				}
				return undefined
			}

			/** 关掉当前菜单：Menu 的 Escape 处理器挂在 document 的捕获阶段。 */
			function closeMenu() {
				try {
					var target = document.activeElement instanceof Element ? document.activeElement : document.body
					target.dispatchEvent(new KeyboardEvent('keydown', {
						key: 'Escape',
						bubbles: true,
						cancelable: true,
					}))
				} catch (error) {
					/* 关不掉也不要紧：菜单的 closeOnPointerLeave 会在指针离开时关它 */
				}
			}

			/**
			 * 弹一条一次性提示（几秒后自己消失）。
			 * @param message - 提示文案。
			 */
			function notify(message) {
				var host = document.createElement('div')
				host.setAttribute(MARK, 'toast')
				host.style.cssText = 'position:fixed;z-index:2000;left:50%;bottom:32px;'
					+ 'transform:translateX(-50%);max-width:360px;padding:8px 12px;border-radius:8px;'
					+ 'font:inherit;font-size:12px;line-height:18px;background:var(--dsw-alias-bg-layer-1);'
					+ 'color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);'
					+ 'box-shadow:var(--dsw-elevation-prominent);'
				host.textContent = message
				document.body.appendChild(host)
				toasts.push(host)
				setTimeout(function () {
					var at = toasts.indexOf(host)
					if (at !== -1) toasts.splice(at, 1)
					host.remove()
				}, 4000)
			}

			/**
			 * 让宿主在桌面文件管理器里定位这个目录。
			 * @param ctx - 条目上下文（读 Session Remote）。
			 * @param path - 工作区目录的绝对路径。
			 * @param t - 文案。
			 */
			function reveal(ctx, path, t) {
				var session = ctx.remote === undefined || ctx.remote === null ? undefined : ctx.remote.session
				if (session === undefined || typeof session.openWorkspacePath !== 'function') {
					notify(t('failed'))
					return
				}
				Promise.resolve(session.openWorkspacePath({ path: path, action: 'reveal' }))
					.then(function (result) {
						if (result !== null && typeof result === 'object' && result.ok === false) notify(t('failed'))
					})
					.catch(function (error) {
						console.warn(NS + ': could not reveal ' + path, error)
						notify(t('failed'))
					})
			}

			/**
			 * 给一个菜单项所在的菜单补上我们那一行；已经补过、或不是工作区菜单就不动。
			 * @param button - 菜单里任意一个菜单项按钮。
			 * @param ctx - 条目上下文。
			 * @param t - 文案。
			 */
			function decorateMenu(button, ctx, t) {
				var wrap = button.parentElement
				var container = wrap === null ? null : wrap.parentElement
				if (container === null) return
				if (container.querySelector('[' + MARK + ']') !== null) return
				var path = workspacePathOf(button)
				if (path === undefined) return

				var clone = wrap.cloneNode(true)
				var separator = clone.querySelector('[role="separator"]')
				if (separator !== null) separator.remove()
				var item = clone.querySelector(MENU_ITEM)
				if (item === null) return

				var icon = item.querySelector('[class*="_itemIcon"]')
				if (icon !== null) {
					while (icon.firstChild !== null) icon.removeChild(icon.firstChild)
					icon.appendChild(createIcon())
				}
				var label = item.querySelector('[class*="_itemLabel"]')
				if (label !== null) label.textContent = t('menu')
				item.removeAttribute('aria-keyshortcuts')
				item.setAttribute(MARK, '')
				// 捕获阶段拦下这一击：React 的委托监听挂在 portal 容器上（document.body），
				// 冒泡阶段才轮到它，所以这里先停住，菜单项自己的 onSelect 不会收到。
				item.addEventListener('click', function (event) {
					event.preventDefault()
					event.stopPropagation()
					closeMenu()
					reveal(ctx, path, t)
				}, true)

				// 插在危险项（删除工作区，带 *_danger 类）之前：破坏性操作留在最后。
				var anchor = null
				for (var index = 0; index < container.children.length; index++) {
					var child = container.children[index]
					var childItem = typeof child.querySelector === 'function' ? child.querySelector(MENU_ITEM) : null
					if (childItem !== null && String(childItem.className).indexOf('_danger') !== -1) {
						anchor = child
						break
					}
				}
				container.insertBefore(clone, anchor)
			}

			/**
			 * 装上：观察新出现的菜单，给工作区菜单补一行。
			 * @param ctx - 条目上下文。
			 */
			function apply(ctx) {
				var bound = null
				try {
					bound = ctx.locale.bind(NS)
				} catch (error) {
					bound = null
				}
				var t = bound === null ? function (key) { return key } : function (key) { return bound(key) }
				ctx.effect(() => ctx.locale.register(NS, { zh, en }), NS + ': copy')

				var scheduled = false
				/** 扫一遍文档里现存的菜单项（只有打开的菜单还在 DOM 里）。 */
				var scan = function () {
					scheduled = false
					var buttons = document.querySelectorAll(MENU_ITEM)
					for (var index = 0; index < buttons.length; index++) decorateMenu(buttons[index], ctx, t)
				}
				var schedule = function () {
					if (scheduled) return
					scheduled = true
					Promise.resolve().then(scan)
				}

				// 只在新增节点里出现菜单项时才扫：侧栏与消息流会持续产生 DOM 变动，
				// 每次变动都全文档查一遍太贵。
				var observer = new MutationObserver(function (records) {
					for (var index = 0; index < records.length; index++) {
						var added = records[index].addedNodes
						for (var nodeIndex = 0; nodeIndex < added.length; nodeIndex++) {
							var node = added[nodeIndex]
							if (node.nodeType !== 1) continue
							if (node.matches(MENU_ITEM) || node.querySelector(MENU_ITEM) !== null) {
								schedule()
								return
							}
						}
					}
				})

				ctx.effect(function () {
					observer.observe(document.body, { childList: true, subtree: true })
					schedule()
					return function () {
						observer.disconnect()
						var injected = document.querySelectorAll('[' + MARK + ']')
						for (var index = 0; index < injected.length; index++) injected[index].remove()
						toasts.length = 0
					}
				}, NS + ': teardown')
			}

			// 测试钩子：tools/smoke.mjs 用假 fiber 链验证「由最近的行 props 决定」这条规则
			// （工作区菜单给路径、会话菜单给 undefined）—— 这是本特性唯一靠推理得来的判断。
			apply.__test = { workspacePathOf: workspacePathOf }
			return apply
		})()

		/**
		 * 包页面上的配置表单（plugins.bundle.config，key = 包名）—— 由 build-client 拼进
		 * 客户端条目，和合并前 file-filter 的配置区是同一个座位。
		 *
		 * 四个开关 + 一张排除表。开关点一下就写（一条 op），排除表按「保存」写（也是一条
		 * op，与合并前的表单一致）。写入都走设置服务的配置表单：
		 *
		 *   { op: 'set', path: ['bookmarks'], value }      单个功能开关
		 *   { op: 'set', path: ['exclude'], value: [...] } 排除表
		 *
		 * 宿主侧三个布尔字段没有标 volatile，所以写下去会让 Loader 重挂这一行；客户端这边
		 * 由 client.shell.js 的 watchConfig 订阅同一条 store，立刻挂/卸对应功能，不用刷新。
		 */

		/**
		 * 设置命名空间候选：settings 命名空间就是本行的 Loader 条目 id，而「顶层 patch
		 * 行」与「组合包行」在文档里措辞不同，所以按顺序探测，取第一个 Host 正在服务的。
		 */
		const NAMESPACE_CANDIDATES = [ROW_ID, PACKAGE, `include:${ROW_ID}`]

		/** schema 默认值，与宿主侧 Config 保持一致，用于表单占位。 */
		const DEFAULT_EXCLUDE = ['*.meta']

		/** 表单文案（自用件，直接写中文）。 */
		const TEXT = {
			togglesLabel: '功能开关',
			togglesHint: '拨动立即生效：宿主的每个入口按当前值判断（不重挂这一行），浏览器侧就地挂载 / 卸载；关掉的功能不会留下任何界面。',
			fieldLabel: '要隐藏的文件 / 目录（gitignore 风格）',
			fieldHint: '相对会话工作区根。无斜杠 = 任意层级（.meta、*.tmp、Library/）；有斜杠 = 从根锚定（/Assets/Temp/）；以 / 结尾只匹配目录；! 开头是例外。留空 = 不隐藏任何东西。',
			placeholder: '.meta\n/Assets/Temp/\n**/obj/',
			save: '保存',
			saving: '保存中…',
			saved: '已保存',
			failed: '保存失败',
			loading: '正在读取当前配置…',
			unavailable: '当前部署不提供该配置的读写。',
			readOnly: '当前文档只读，无法保存。',
			empty: '当前：不隐藏任何东西',
			rules: (positive, negated) => (negated === 0
				? `当前：${positive} 条规则`
				: `当前：${positive} 条规则 + ${negated} 条例外`),
		}

		const S = {
			root: {
				display: 'flex', flexDirection: 'column', gap: 12,
				maxWidth: 560, fontFamily: 'inherit', fontSize: 13, lineHeight: 1.5,
				color: 'var(--dsw-alias-label-primary)',
			},
			groupLabel: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
			toggles: { display: 'flex', flexDirection: 'column', gap: 8 },
			toggle: { display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' },
			checkbox: { flex: 'none', marginTop: 2, width: 14, height: 14 },
			toggleText: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
			toggleLabel: { fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
			toggleHint: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
			label: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
			input: {
				width: '100%', boxSizing: 'border-box', minHeight: 32, padding: '6px 8px',
				borderRadius: 6, border: '1px solid var(--dsw-alias-border-l1)',
				background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
				font: 'inherit', fontSize: 12, resize: 'vertical',
			},
			/** 保存按钮与规则统计各占一行：再长的文本也挤不掉按钮。 */
			actions: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
			note: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', flex: '1 1 auto' },
			button: {
				flex: 'none', height: 28, padding: '0 12px', borderRadius: 6,
				border: '1px solid var(--dsw-alias-border-l2)',
				background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
				font: 'inherit', fontSize: 12, cursor: 'pointer',
			},
			buttonOff: { opacity: 0.5, cursor: 'default' },
			ok: { fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' },
			bad: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' },
		}

		/** 一个开关的当前值：读不到按「开」，与宿主侧 featureOn 同一套语义。 */
		function switchOn(value) {
			return typeof value === 'boolean' ? value : true
		}

		/** 取一行配置里的排除表（缺省时用 schema 的默认值）。 */
		function rulesOf(value) {
			const listing = value !== null && typeof value === 'object' && Array.isArray(value.exclude)
				? value.exclude
				: DEFAULT_EXCLUDE
			return listing.filter((item) => typeof item === 'string')
		}

		/** 逐行归一化：去空白、丢掉空行与 `#` 注释（gitignore 的写法）。 */
		function normalizeLines(text) {
			return String(text)
				.split(/\r?\n/u)
				.map((line) => line.trim())
				.filter((line) => line !== '' && !line.startsWith('#'))
		}

		/** 排除表读成表格里的文本（一行一条）。 */
		function formatRules(list) {
			return list.join('\n')
		}

		/** 两个排除表是否表示同一份配置（逐项比较，忽略空行与注释）。 */
		function sameRules(list, text) {
			const parsed = normalizeLines(text)
			return parsed.length === list.length && parsed.every((item, index) => item === list[index])
		}

		/** 预览用：正例条数与例外（`!`）条数。 */
		function countRules(text) {
			const lines = normalizeLines(text)
			const negated = lines.filter((line) => line.startsWith('!')).length
			return { positive: lines.length - negated, negated }
		}

		/** 一个空的外部 store：没有任何可用表单时的兜底，快照恒为 undefined。 */
		const NO_STORE = { subscribe: () => () => {}, getSnapshot: () => undefined }

		/**
		 * 用设置镜像探测本行的命名空间（镜像没到位时返回 undefined，下一次再试）。
		 * @param configForms - 设置服务（页面注入的 ctx.configForms）。
		 * @returns 命名空间，或 undefined。
		 */
		function resolveNamespace(configForms) {
			let namespaces
			try {
				namespaces = configForms?.describe?.().getSnapshot?.().view?.namespaces
			} catch {
				/* 镜像读不到就当作还没到位 */
			}
			if (!Array.isArray(namespaces)) return undefined
			const names = namespaces.map((entry) => entry?.ns).filter((ns) => typeof ns === 'string')
			for (const candidate of NAMESPACE_CANDIDATES) {
				if (names.includes(candidate)) return candidate
			}
			return names.find((ns) => ns.includes(ROW_ID))
		}

		/**
		 * 取本行的配置表单 store。
		 * @param ctx - 条目上下文。
		 * @returns store（subscribe / getSnapshot / mutate），或 undefined。
		 */
		function resolveConfigForm(ctx) {
			const namespace = resolveNamespace(ctx.configForms)
			if (namespace === undefined) return undefined
			const form = ctx.configForms?.get?.(namespace)
			return form === undefined || form === null ? undefined : form
		}

		/**
		 * 配置表单：四个开关 + 一张排除表 + 一行结果提示。
		 *
		 * 开关点一下写一条 op；排除表按「保存」才写。表单不可用时只显示一句说明。
		 */
		function GuiTweaksForm(props) {
			const form = props?.form
			// 外层 store 每次渲染都跟着当前的 form，换命名空间后订阅也跟着换。
			const store = React.useMemo(() => (typeof form?.subscribe === 'function' && typeof form?.getSnapshot === 'function'
				? { subscribe: form.subscribe.bind(form), getSnapshot: () => form.getSnapshot() }
				: NO_STORE), [form])
			const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

			const current = state?.value
			const currentText = formatRules(rulesOf(current))
			const [draft, setDraft] = React.useState(currentText)
			const [outcome, setOutcome] = React.useState(null)
			const [busy, setBusy] = React.useState(null)
			// Host 值变化（首次载入、保存被接受、别处改动）后，把草稿重新对到 Host 值上。
			React.useEffect(() => { setDraft(currentText) }, [currentText])

			const ready = state?.status === 'ready'
			const writable = state?.writable === true
			const dirty = !sameRules(rulesOf(current), draft)
			const canSave = ready && writable && dirty && busy === null

			/** 写一条配置 op：开关与排除表共用。 */
			const write = (ops, key) => {
				if (!ready || !writable || busy !== null || typeof form?.mutate !== 'function') return
				setBusy(key)
				setOutcome(null)
				Promise.resolve(form.mutate(ops, state?.revision))
					.then((accepted) => { setOutcome(accepted === false ? 'failed' : 'saved') })
					.catch(() => { setOutcome('failed') })
					.finally(() => { setBusy(null) })
			}

			if (state === undefined || state?.status === 'loading') {
				return React.createElement('p', { style: S.note }, TEXT.loading)
			}
			if (state?.status === 'unavailable') {
				return React.createElement('p', { style: S.note }, TEXT.unavailable)
			}

			const counted = countRules(draft)
			return React.createElement('div', { style: S.root, 'data-dsh-gui-tweaks-form': true },
				React.createElement('p', { style: S.groupLabel }, TEXT.togglesLabel),
				React.createElement('div', { style: S.toggles },
					FEATURES.map((feature) => React.createElement('label', {
						key: feature.key,
						style: { ...S.toggle, cursor: writable ? 'pointer' : 'default' },
					},
					React.createElement('input', {
						type: 'checkbox',
						style: S.checkbox,
						checked: switchOn(current?.[feature.key]),
						disabled: !writable || busy !== null,
						onChange: (event) => write(
							[{ op: 'set', path: [feature.key], value: event.target.checked }],
							feature.key,
						),
					}),
					React.createElement('span', { style: S.toggleText },
						React.createElement('span', { style: S.toggleLabel }, feature.label),
						React.createElement('span', { style: S.toggleHint }, feature.hint),
					),
					)),
				),
				React.createElement('p', { style: S.note }, TEXT.togglesHint),
				React.createElement('label', { style: S.label, htmlFor: 'dsh-gui-tweaks-exclude' }, TEXT.fieldLabel),
				React.createElement('textarea', {
					id: 'dsh-gui-tweaks-exclude',
					style: S.input,
					rows: 5,
					spellCheck: false,
					value: draft,
					placeholder: TEXT.placeholder,
					disabled: busy === 'exclude',
					onChange: (event) => { setOutcome(null); setDraft(event.target.value) },
					onKeyDown: (event) => {
						if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
							event.preventDefault()
							if (canSave) write([{ op: 'set', path: ['exclude'], value: normalizeLines(draft) }], 'exclude')
						}
					},
				}),
				React.createElement('p', { style: S.note }, TEXT.fieldHint),
				// 保存按钮单独一行：预览文本再长也不会把它挤出可视区。
				React.createElement('div', { style: S.actions },
					React.createElement('button', {
						type: 'button',
						style: canSave ? S.button : { ...S.button, ...S.buttonOff },
						disabled: !canSave,
						onClick: () => write([{ op: 'set', path: ['exclude'], value: normalizeLines(draft) }], 'exclude'),
					}, busy === 'exclude' ? TEXT.saving : TEXT.save),
					React.createElement('span', { style: S.note }, counted.positive === 0 && counted.negated === 0
						? TEXT.empty
						: TEXT.rules(counted.positive, counted.negated)),
				),
				writable ? null : React.createElement('p', { style: S.note }, TEXT.readOnly),
				outcome === 'saved' ? React.createElement('p', { style: S.ok }, TEXT.saved) : null,
				outcome === 'failed' ? React.createElement('p', { style: S.bad }, TEXT.failed) : null,
			)
		}

		/** 在包页面上注册配置区：渲染在描述与「包含的组件」列表之间。 */
		function installConfigForm(ctx) {
			const render = () => React.createElement(GuiTweaksForm, { form: resolveConfigForm(ctx) })
			ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
				name: 'plugins.bundle.config',
				key: PACKAGE,
			}, render))
		}

		/**
		 * 客户端功能表：key 与宿主 Config 的字段同名，配置表单和挂载器共用这一张表。
		 * apply 为 null 的是纯宿主功能（fileFilter 的界面就是配置表单本身）。
		 */
		const FEATURES = [
			{
				key: 'fileFilter',
				label: '文件过滤',
				hint: '@ 补全与右侧栏「文件」树按上面的排除表过滤；界面就是这张表单，没有独立的浏览器半边。',
				inject: null,
				apply: null,
			},
			{
				key: 'bookmarks',
				label: '书签页',
				hint: '右侧栏新增「书签」标签页，列表存在 DSH 主目录的 browser-bookmarks.json。',
				inject: ['slots', 'timer', 'locale'],
				apply: installBookmarks,
			},
			{
				key: 'sessionDelete',
				label: '会话删除按钮',
				hint: '会话行与「设置 → 已归档会话」行上各加一个删除按钮。',
				inject: ['sessions'],
				apply: installSessionDelete,
			},
			{
				key: 'sidebarSwap',
				label: '左右栏互换',
				hint: '在「设置 → 通用」加一行开关，把左右两栏整体对调；开关状态记在本机浏览器里。',
				inject: ['slots', 'locale'],
				apply: installSidebarSwap,
			},
			{
				key: 'workspaceReveal',
				label: '在文件管理器里打开工作区',
				hint: '工作区行的「...」菜单里加一项，让宿主在系统文件管理器里定位该工作区目录。',
				inject: ['locale', 'remote', 'remote.session'],
				apply: installWorkspaceReveal,
			},
		]

		/** 已挂载的浏览器功能：key -> 子 fiber。 */
		const mounted = new Map()

		/** 开关取值：缺省或不是布尔（配置未解析）时按「开」。 */
		function featureOn(value) {
			return typeof value === 'boolean' ? value : true
		}

		/**
		 * 装载一个浏览器功能。挂成子 fiber，才能在不重载页面的情况下单独卸掉它。
		 * @param ctx - 条目上下文。
		 * @param feature - FEATURES 里的一项。
		 */
		function mountFeature(ctx, feature) {
			mounted.set(feature.key, ctx.plugin({
				name: PACKAGE + '/' + feature.key,
				inject: feature.inject,
				apply: feature.apply,
			}))
		}

		/**
		 * 卸掉一个浏览器功能：fiber.dispose() 回收它注册的一切。
		 * @param key - 功能 key。
		 */
		function unmountFeature(key) {
			const fiber = mounted.get(key)
			if (fiber === undefined) return
			mounted.delete(key)
			try {
				fiber.dispose()
			} catch (error) {
				console.error(PACKAGE + ': could not unmount ' + key, error)
			}
		}

		/**
		 * 让已挂载的功能与配置对齐。
		 * @param ctx - 条目上下文。
		 * @param value - 本行配置快照；undefined = 镜像不可用，全部放行。
		 */
		function syncFeatures(ctx, value) {
			for (const feature of FEATURES) {
				if (feature.apply === null) continue
				const want = value === undefined ? true : featureOn(value[feature.key])
				const has = mounted.has(feature.key)
				if (want && !has) mountFeature(ctx, feature)
				else if (!want && has) unmountFeature(feature.key)
			}
		}

		/** 等设置镜像到位的节奏（最多 10 秒，之后按默认全部装载）。 */
		const CONFIG_POLL_MS = 250
		const CONFIG_POLL_TRIES = 40

		/**
		 * 订阅本行配置：镜像一到就对齐功能，之后每次改动（包括在包页面上拨开关）再对齐。
		 * @param ctx - 条目上下文。
		 */
		function watchConfig(ctx) {
			let tries = 0
			const attempt = () => {
				let form
				try {
					form = resolveConfigForm(ctx)
				} catch {
					form = undefined
				}
				const snapshot = form?.getSnapshot?.()
				if (snapshot?.status === 'ready') {
					syncFeatures(ctx, snapshot.value)
					ctx.effect(() => form.subscribe(() => {
						const next = form.getSnapshot?.()
						if (next?.status === 'ready') syncFeatures(ctx, next.value)
					}), PACKAGE + ': config watch')
					return
				}
				if (tries++ < CONFIG_POLL_TRIES) {
					setTimeout(attempt, CONFIG_POLL_MS)
					return
				}
				// 部署不提供配置表单（或它一直没就绪）：按默认全部装载，和合并前一样。
				syncFeatures(ctx, undefined)
			}
			attempt()
		}

		/** 条目入口：配置表单与上下分栏常驻，三个浏览器功能按开关挂载。 */
		function apply(ctx) {
			installConfigForm(ctx)
			watchConfig(ctx)
			// 上下分栏不进 FEATURES：那张表的 key 就是宿主 Config 的字段名，而这一项是纯浏览器
			// 功能，开关放在「设置 → 通用」里（记在本机浏览器，改完不用重挂 Loader 行）。
			ctx.plugin({
				name: PACKAGE + '/stackSplit',
				inject: ['slots', 'locale'],
				apply: installStackSplit,
			})
		}

		exports.apply = apply
		// slots / configForms 是座位与配置表单；其余是四个浏览器功能各自声明的依赖。
		exports.inject = ['slots', 'configForms', 'timer', 'locale', 'sessions', 'remote', 'remote.session']
		return module.exports
	},
})

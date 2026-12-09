/**
 * Smoke test for the merged bundle. Plain node, no harness and no browser:
 *
 *   host half   import lib/index.js, call apply() against a stub context and check
 *               that each feature switch adds/removes exactly its own routes,
 *               service wrappers and filtering.
 *   client half execute lib/client.js with a stub window.__ModuleLoader__, call the
 *               captured factory with a stub React, then apply() and check that the
 *               bundle page form is always registered and that the three browser
 *               features mount, unmount and follow the config store.
 *
 * Feature bodies are unchanged from the standalone bundles, so this test targets the
 * merge itself: the switches, the mounting, and the wiring between the halves.
 *
 * Usage: node tools/smoke.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0

/**
 * Run one named check.
 * @param label - what is being asserted.
 * @param body - the assertions.
 */
async function check(label, body) {
	try {
		await body()
		console.log(`  ok   ${label}`)
	} catch (error) {
		failures += 1
		console.log(`  FAIL ${label}\n       ${error.message}`)
	}
}

// ------------------------------------------------------------------ host half
/** Build a stub host context and run the merged host half against it. */
async function runHost(config, overrides = {}) {
	const routes = []
	const effects = []
	const disposers = []
	const agents = new Map()
	const server = {
		register(route) {
			routes.push(route)
			return () => {}
		},
	}
	const originalRegister = server.register
	const services = {
		fileReferences: { list: async () => [{ path: 'Assets/a.meta' }, { path: 'Assets/a.cs' }] },
		workspaceFiles: { list: async () => ({ entries: [{ name: 'a.meta' }, { name: 'Assets' }] }) },
		// The shared Session query provider the list and the content search both use.
		sessionQuery: {
			listSessions: async () => [
				{ header: { id: 'session-keep' } },
				{ header: { id: 'session-busy' } },
				{ header: { id: 'session-gone' } },
			],
			searchSessions: async () => ({
				items: [
					{ header: { id: 'session-keep' } },
					{ header: { id: 'session-busy' } },
					{ header: { id: 'session-gone' } },
				],
				hasMore: false,
			}),
		},
		...overrides,
	}
	const ctx = {
		webServer: server,
		on: () => () => {},
		effect(callback, label) {
			effects.push(label)
			return callback() ?? (() => {})
		},
		inject: (names, callback) => {
			const dispose = callback({ get: (name) => services[name] })
			if (typeof dispose === 'function') disposers.push(dispose)
			return dispose
		},
		get: (name) => (name === 'agents' ? { get: (id) => agents.get(id) } : undefined),
	}
	const { apply } = await import(pathToFileURL(join(ROOT, 'lib', 'index.js')).href)
	apply(ctx, config)
	return { routes, server, originalRegister, services, effects, disposers, agents }
}

/**
 * POST one body through a captured route.
 * @param routes - routes the host half registered.
 * @param path - exact route path.
 * @param body - JSON body to send.
 * @returns the response status and decoded body.
 */
async function callRoute(routes, path, body = {}) {
	const route = routes.find((item) => item.path === path)
	assert.ok(route, `the route ${path} must be registered`)
	const req = (async function* () {
		yield Buffer.from(JSON.stringify(body))
	})()
	const res = {
		statusCode: 0,
		setHeader() {},
		end(payload) {
			this.body = payload
		},
	}
	await route.handler(req, res)
	return { status: res.statusCode, body: res.body === undefined ? undefined : JSON.parse(res.body) }
}

/**
 * POST one delete through the captured route.
 * @param routes - routes the host half registered.
 * @param sessionId - id to delete (nothing on disk in a test run).
 * @returns the response status and decoded body.
 */
async function callDelete(routes, sessionId) {
	return callRoute(routes, '/api/session-admin/delete', { sessionId })
}

console.log('host half (lib/index.js)')

const hostDefault = await runHost(undefined)
await check('默认配置装载三个宿主功能：四条路由', () => {
	assert.deepEqual(
		hostDefault.routes.map((route) => route.path).sort(),
		[
			'/api/browser-bookmarks/add',
			'/api/browser-bookmarks/list',
			'/api/browser-bookmarks/remove',
			'/api/session-admin/delete',
		],
	)
})
await check('默认配置装上 file-filter 的 webServer.register 包装', () => {
	assert.notEqual(hostDefault.server.register, hostDefault.originalRegister)
	assert.ok(hostDefault.effects.some((label) => String(label).includes('dsh-file-filter')))
})
await check('默认配置过滤 @ 补全候选里的 .meta', async () => {
	assert.deepEqual(
		(await hostDefault.services.fileReferences.list()).map((item) => item.path),
		['Assets/a.cs'],
	)
})
await check('默认配置过滤右侧栏文件树里的 .meta', async () => {
	assert.deepEqual(
		(await hostDefault.services.workspaceFiles.list()).entries.map((entry) => entry.name),
		['Assets'],
	)
})

// Switches are volatile: the row is never remounted, so every host surface stays
// installed and re-reads its switch at call time.
const hostNoFileFilter = await runHost({ fileFilter: false })
await check('fileFilter=false 时包装仍在、但不再过滤', async () => {
	assert.equal(hostNoFileFilter.routes.length, 4)
	assert.equal((await hostNoFileFilter.services.fileReferences.list()).length, 2)
	assert.equal((await hostNoFileFilter.services.workspaceFiles.list()).entries.length, 2)
})

const hostBookmarksOff = await runHost({ bookmarks: false })
await check('bookmarks=false 时书签路由全部拒绝', async () => {
	const listed = await callRoute(hostBookmarksOff.routes, '/api/browser-bookmarks/list')
	assert.equal(listed.status, 404)
	assert.equal(listed.body.error, 'disabled')
	const added = await callRoute(hostBookmarksOff.routes, '/api/browser-bookmarks/add', { url: 'example.com' })
	assert.equal(added.status, 404)
	const removed = await callRoute(hostBookmarksOff.routes, '/api/browser-bookmarks/remove', { id: 'x' })
	assert.equal(removed.status, 404)
})

const hostDeleteOff = await runHost({ sessionDelete: false })
await check('sessionDelete=false 时删除路由拒绝', async () => {
	const refused = await callDelete(hostDeleteOff.routes, 'session-any')
	assert.equal(refused.status, 404)
	assert.equal(refused.body.error, 'disabled')
})

await check('volatile 开关按当前值生效，不需要重挂这一行', async () => {
	// A live reference stands in for the Loader's volatile field: flipping it must
	// change behavior in place, which is the whole point of the volatile switch.
	let filterOn = false
	let bookmarksOn = false
	const hostLive = await runHost({
		fileFilter: { get: () => filterOn },
		bookmarks: { get: () => bookmarksOn },
		sessionDelete: { get: () => false },
	})
	const entries = async () => (await hostLive.services.fileReferences.list()).map((item) => item.path)
	assert.deepEqual(await entries(), ['Assets/a.meta', 'Assets/a.cs'], 'off: nothing is filtered')
	assert.equal((await callRoute(hostLive.routes, '/api/browser-bookmarks/list')).status, 404)
	filterOn = true
	bookmarksOn = true
	assert.deepEqual(await entries(), ['Assets/a.cs'], 'on: filtering applies without a remount')
	assert.equal((await callRoute(hostLive.routes, '/api/browser-bookmarks/list')).status, 200)
	assert.equal((await callDelete(hostLive.routes, 'session-any')).body.error, 'disabled')
})

// ------------------------------------------------- deleted sessions leave the query
const hostQuery = await runHost(undefined)
await check('删掉的会话从 session.list 与内容搜索里一起消失', async () => {
	const before = await hostQuery.services.sessionQuery.listSessions()
	const beforeSearch = await hostQuery.services.sessionQuery.searchSessions({ query: 'x' })
	assert.ok(before.some((record) => record.header.id === 'session-gone'), 'fixture must start with the session listed')
	assert.ok(beforeSearch.items.some((hit) => hit.header.id === 'session-gone'), 'fixture must start with it searchable')

	// A fabricated id: nothing on disk, so the route answers not-found — and that
	// is exactly the "log is already gone but the Session stays attached" case.
	const removed = await callDelete(hostQuery.routes, 'session-gone')
	assert.equal(removed.status, 404)
	assert.equal(removed.body.error, 'not-found')

	const after = await hostQuery.services.sessionQuery.listSessions()
	const afterSearch = await hostQuery.services.sessionQuery.searchSessions({ query: 'x' })
	assert.deepEqual(after.map((record) => record.header.id), ['session-keep', 'session-busy'])
	assert.deepEqual(afterSearch.items.map((hit) => hit.header.id), ['session-keep', 'session-busy'])
})

await check('正在运行的会话被拒，且不会进入过滤表', async () => {
	const hostBusy = await runHost(undefined)
	hostBusy.agents.set('session-busy', { status: 'running' })
	const refused = await callDelete(hostBusy.routes, 'session-busy')
	assert.equal(refused.status, 409)
	assert.equal(refused.body.error, 'session-running')
	const listed = await hostBusy.services.sessionQuery.listSessions()
	assert.ok(listed.some((record) => record.header.id === 'session-busy'), 'a refused delete filters nothing')
})

await check('卸载后恢复被包装的 sessionQuery 方法', async () => {
	// A plain-object provider (own methods) and a class instance (prototype methods)
	// take different restore paths; the real service is the latter.
	class ProtoQuery {
		async listSessions() {
			return [{ header: { id: 'session-keep' } }, { header: { id: 'session-gone' } }]
		}

		async searchSessions() {
			return { items: [], hasMore: false }
		}
	}
	const proto = new ProtoQuery()
	const hostProto = await runHost(undefined, { sessionQuery: proto })
	assert.equal(Object.hasOwn(proto, 'listSessions'), true, 'the wrapper shadows the prototype method')
	for (const dispose of hostProto.disposers.reverse()) dispose()
	assert.equal(Object.hasOwn(proto, 'listSessions'), false, 'the shadow must be dropped')
	assert.deepEqual(
		(await proto.listSessions()).map((record) => record.header.id),
		['session-keep', 'session-gone'],
	)

	const hostOwn = await runHost(undefined)
	const query = hostOwn.services.sessionQuery
	const wrapped = query.listSessions
	for (const dispose of hostOwn.disposers.reverse()) dispose()
	assert.notEqual(query.listSessions, wrapped, 'the wrapper must be removed')
	assert.deepEqual(
		(await query.listSessions()).map((record) => record.header.id),
		['session-keep', 'session-busy', 'session-gone'],
	)
})

// ---------------------------------------------------------------- client half
/** React stand-in: features only touch these at factory time and never render here. */
const ReactStub = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	memo: (component) => component,
	forwardRef: (component) => component,
	createContext: (value) => ({ Provider: 'Provider', Consumer: 'Consumer', value }),
	useState: () => [undefined, () => {}],
	useEffect: () => {},
	useMemo: (factory) => factory(),
	useRef: () => ({ current: null }),
	useCallback: (callback) => callback,
	useSyncExternalStore: () => undefined,
	Fragment: 'Fragment',
}

/** Minimal DOM stand-ins: no feature renders here, but factory- and mount-time code touches these. */
function makeStyle() {
	const values = new Map()
	return {
		setProperty: (name, value) => values.set(name, value),
		removeProperty: (name) => values.delete(name),
		getPropertyValue: (name) => values.get(name) ?? '',
	}
}

function makeElement(tag) {
	return {
		tagName: String(tag ?? 'div').toUpperCase(),
		style: makeStyle(),
		dataset: {},
		attributes: {},
		children: [],
		parentElement: null,
		classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
		setAttribute(name, value) { this.attributes[name] = String(value) },
		getAttribute(name) { return name in this.attributes ? this.attributes[name] : null },
		removeAttribute(name) { delete this.attributes[name] },
		hasAttribute(name) { return name in this.attributes },
		appendChild(child) { this.children.push(child); child.parentElement = this; return child },
		insertBefore(child) { this.children.unshift(child); child.parentElement = this; return child },
		removeChild(child) { this.children = this.children.filter((item) => item !== child); return child },
		remove: () => {},
		contains: () => false,
		matches: () => false,
		closest: () => null,
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => true,
		querySelector: () => null,
		querySelectorAll: () => [],
		getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 400, height: 600, x: 0, y: 0 }),
	}
}

globalThis.document = {
	head: makeElement('head'),
	body: makeElement('body'),
	documentElement: makeElement('html'),
	createElement: (tag) => makeElement(tag),
	createTextNode: (text) => ({ textContent: text }),
	querySelector: () => null,
	querySelectorAll: () => [],
	getElementById: () => null,
	addEventListener: () => {},
	removeEventListener: () => {},
	dispatchEvent: () => true,
}
globalThis.MutationObserver = class {
	observe() {}
	disconnect() {}
}
globalThis.ResizeObserver = class {
	observe() {}
	unobserve() {}
	disconnect() {}
}
globalThis.getComputedStyle = () => makeStyle()
globalThis.requestAnimationFrame = () => 0

const registrations = []
globalThis.window = {
	__ModuleLoader__: { load: (registration) => registrations.push(registration) },
	localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
	addEventListener: () => {},
	removeEventListener: () => {},
	matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
	getComputedStyle: () => makeStyle(),
	requestAnimationFrame: () => 0,
	cancelAnimationFrame: () => {},
	innerWidth: 1440,
	innerHeight: 900,
}

// eslint-disable-next-line no-new-func -- the bundle is a classic script
new Function(readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8'))()
assert.equal(registrations.length, 1, 'client.js must register exactly one module factory')

const client = registrations[0].factory((specifier) => {
	if (specifier === 'react') return ReactStub
	throw new Error(`unexpected require("${specifier}")`)
})

console.log('client half (lib/client.js)')

await check('客户端条目导出 apply 与合并后的 inject 并集', () => {
	assert.equal(registrations[0].id, 'dsh-gui-tweaks')
	assert.equal(typeof client.apply, 'function')
	assert.deepEqual(client.inject, ['slots', 'configForms', 'timer', 'locale', 'sessions', 'remote', 'remote.session'])
})

/** Build a stub client context bound to one live config store. */
function makeClientHarness(initialValue) {
	const value = { ...initialValue }
	const listeners = new Set()
	const mounts = []
	const plugins = []
	const disposes = []
	const slots = []
	const labels = []
	const form = {
		subscribe(callback) {
			listeners.add(callback)
			return () => listeners.delete(callback)
		},
		getSnapshot: () => ({ status: 'ready', writable: true, revision: 1, value }),
		mutate(ops) {
			for (const op of ops) if (op.op === 'set') value[op.path[0]] = op.value
			for (const callback of [...listeners]) callback()
			return true
		},
	}
	const configForms = {
		describe: () => ({ getSnapshot: () => ({ view: { namespaces: [{ ns: 'gui-tweaks' }] } }) }),
		get: (ns) => (ns === 'gui-tweaks' ? form : undefined),
	}
	const makeCtx = () => ({
		configForms,
		effect: (callback, label) => {
			labels.push(label)
			return callback() ?? (() => {})
		},
		slots: {
			inject: (name, callback) => {
				callback()
				return () => {}
			},
			register: (descriptor) => {
				slots.push(descriptor)
				return () => {}
			},
		},
		locale: { register: () => () => {}, bind: () => (key) => key },
		get: () => undefined,
		on: () => () => {},
		plugin: (plugin) => {
			mounts.push(plugin.name)
			plugins.push(plugin)
			const child = makeCtx()
			plugin.apply(child)
			return { dispose: () => disposes.push(plugin.name) }
		},
	})
	const ctx = makeCtx()
	client.apply(ctx)
	return { value, form, mounts, plugins, disposes, slots, labels }
}

const allOn = makeClientHarness({ fileFilter: true, bookmarks: true, sessionDelete: true, sidebarSwap: true, workspaceReveal: true })
await check('五个开关都开：包页面配置表单注册在组合包名下', () => {
	assert.ok(allOn.slots.some((slot) => slot.name === 'plugins.bundle.config' && slot.key === 'dsh-gui-tweaks'))
})
await check('五个开关都开：sidebar-swap 挂上了「设置 → 通用」那一行', () => {
	assert.ok(allOn.slots.some((slot) => slot.name === 'settings.general.item' && slot.id === 'sidebar-swap'))
})
await check('上下分栏常驻：自己的「设置 → 通用」行 + 一个子 fiber', () => {
	assert.ok(allOn.slots.some((slot) => slot.name === 'settings.general.item' && slot.id === 'stack-split'))
	const feature = allOn.plugins.find((plugin) => plugin.name === 'dsh-gui-tweaks/stackSplit')
	assert.ok(feature, '上下分栏必须常驻，不受宿主开关影响')
	assert.deepEqual(feature.inject, ['slots', 'locale'])
	assert.equal(typeof feature.apply.__test.rowsOf, 'function')
})
await check('上下分栏的纯计算：列比例 → 行比例，纵向位移 → clientX', () => {
	const feature = allOn.plugins.find((plugin) => plugin.name === 'dsh-gui-tweaks/stackSplit')
	const { fractionsOf, rowsOf, remappedX } = feature.apply.__test
	assert.deepEqual(fractionsOf('minmax(0, 0.5fr) 0px minmax(0, 0.5fr)'), [0.5, 0.5])
	// 浏览器读回来的是规范化形状：minmax(0px, …)。认不出它，整个功能就静默失效。
	assert.deepEqual(fractionsOf('minmax(0px, 0.5fr) 0px minmax(0px, 0.5fr)'), [0.5, 0.5])
	assert.deepEqual(fractionsOf('minmax(0, 0.2fr) 0px minmax(0, 0.8fr)'), [0.2, 0.8])
	// 引擎改了形状（多一格、单格、或写了别的单位）：一个都不动。
	assert.equal(fractionsOf('minmax(0, 1fr)'), null)
	assert.equal(fractionsOf('minmax(0, 0.5fr) 0px minmax(0, 0.3fr) 0px minmax(0, 0.2fr)'), null)
	assert.equal(fractionsOf(''), null)
	assert.equal(rowsOf([0.35, 0.65]), '0.35fr 0px 0.65fr')
	// 宽 800、高 400：纵向拖 400，等于横向拖 800 —— 也就是把两格各占一半的比例推到底。
	assert.equal(remappedX(100, 200, 600, 2), 900)
	assert.equal(remappedX(100, 200, 200, 2), 100)
})
await check('五个开关都开：四个浏览器功能各挂一个子 fiber', () => {
	assert.deepEqual(allOn.mounts.sort(), [
		'dsh-gui-tweaks/bookmarks',
		'dsh-gui-tweaks/sessionDelete',
		'dsh-gui-tweaks/sidebarSwap',
		'dsh-gui-tweaks/stackSplit',
		'dsh-gui-tweaks/workspaceReveal',
	])
	assert.ok(allOn.labels.some((label) => String(label).includes('config watch')))
})

await check('工作区菜单项：从 fiber 读出工作区目录，且不会认错会话菜单', () => {
	const feature = allOn.plugins.find((plugin) => plugin.name === 'dsh-gui-tweaks/workspaceReveal')
	const pathOf = feature.apply.__test.workspacePathOf
	// 工作区行菜单：最近的行 props 是 ProjectRowItem 的 group。
	assert.equal(pathOf({ __reactFiber$test: { memoizedProps: { group: { cwd: 'C:\\ws' } }, return: null } }), 'C:\\ws')
	// 会话行菜单：最近的是 SessionNodeItem 的 node；再往上的工作区 group 不能认。
	const workspace = { memoizedProps: { group: { cwd: 'C:\\ws' } }, return: null }
	assert.equal(pathOf({ __reactFiber$test: { memoizedProps: { node: { id: 'session-1' } }, return: workspace } }), undefined)
	// 没有 fiber（不是 React 渲染出来的节点）时什么都不做。
	assert.equal(pathOf({}), undefined)
})

await check('拨掉书签：只卸书签，不动其他三个', () => {
	allOn.form.mutate([{ op: 'set', path: ['bookmarks'], value: false }])
	assert.deepEqual(allOn.disposes, ['dsh-gui-tweaks/bookmarks'])
	// 常驻的上下分栏 + 剩下三个功能。
	assert.equal(allOn.mounts.length, 5)
})

await check('把剩下的也关掉：全部卸掉且不重复挂载', () => {
	allOn.form.mutate([{ op: 'set', path: ['sessionDelete'], value: false }])
	allOn.form.mutate([{ op: 'set', path: ['sidebarSwap'], value: false }])
	allOn.form.mutate([{ op: 'set', path: ['workspaceReveal'], value: false }])
	assert.deepEqual(allOn.disposes.sort(), [
		'dsh-gui-tweaks/bookmarks',
		'dsh-gui-tweaks/sessionDelete',
		'dsh-gui-tweaks/sidebarSwap',
		'dsh-gui-tweaks/workspaceReveal',
	])
	assert.equal(allOn.mounts.length, 5)
})

await check('再打开一个：只补挂它自己', () => {
	allOn.form.mutate([{ op: 'set', path: ['bookmarks'], value: true }])
	assert.equal(allOn.mounts.length, 6)
	assert.equal(allOn.mounts[5], 'dsh-gui-tweaks/bookmarks')
})

const allOff = makeClientHarness({ fileFilter: false, bookmarks: false, sessionDelete: false, sidebarSwap: false, workspaceReveal: false })
await check('五个开关都关：表单与上下分栏仍在，一个浏览器功能都不挂', () => {
	assert.deepEqual(allOff.mounts, ['dsh-gui-tweaks/stackSplit'])
	assert.deepEqual(allOff.slots.map((slot) => [slot.name, slot.key ?? slot.id, slot.order]), [
		['plugins.bundle.config', 'dsh-gui-tweaks', undefined],
		['settings.general.item', 'stack-split', 14],
	])
})

// ---------------------------------------------------------------------- report
if (failures > 0) {
	console.error(`\nsmoke: ${failures} check(s) failed`)
	process.exit(1)
}
console.log('\nsmoke: all checks passed')

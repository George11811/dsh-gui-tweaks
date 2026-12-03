/**
 * Behavioural check for the session-delete client half: a minimal DOM that supports
 * exactly the selector forms the feature writes, a fake fetch, and a fake localStorage.
 * The merge smoke test only proves the feature mounts; this drives the real flow.
 *
 *   node tools/verify-session-delete.mjs [path/to/lib/client.js]
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// ---------------------------------------------------------------- tiny DOM
class El {
	constructor(tag) {
		this.tagName = String(tag).toUpperCase()
		this.attributes = new Map()
		this.children = []
		this.parent = null
		this.listeners = new Map()
		const values = new Map()
		this.style = {
			setProperty: (name, value) => values.set(name, String(value)),
			getPropertyValue: (name) => values.get(name) ?? '',
			removeProperty: (name) => values.delete(name),
		}
		this.className = ''
		this.id = ''
		this._text = ''
		this.disabled = false
	}
	get textContent() {
		if (this.children.length === 0) return this._text
		return this.children.map((child) => child.textContent).join('')
	}
	set textContent(value) {
		this._text = String(value)
		this.children = []
	}
	setAttribute(name, value) {
		this.attributes.set(name, String(value))
	}
	getAttribute(name) {
		return this.attributes.has(name) ? this.attributes.get(name) : null
	}
	hasAttribute(name) {
		return this.attributes.has(name)
	}
	removeAttribute(name) {
		this.attributes.delete(name)
	}
	appendChild(child) {
		child.parent = this
		this.children.push(child)
		return child
	}
	insertBefore(child, reference) {
		const index = this.children.indexOf(reference)
		child.parent = this
		if (index < 0) this.children.unshift(child)
		else this.children.splice(index, 0, child)
		return child
	}
	removeChild(child) {
		this.children = this.children.filter((item) => item !== child)
		if (child.parent === this) child.parent = null
		return child
	}
	remove() {
		if (this.parent !== null) this.parent.removeChild(this)
	}
	addEventListener(type, handler) {
		const list = this.listeners.get(type) ?? []
		list.push(handler)
		this.listeners.set(type, list)
	}
	removeEventListener(type, handler) {
		this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== handler))
	}
	async fire(type, event = {}) {
		for (const handler of [...(this.listeners.get(type) ?? [])]) await handler({ preventDefault() {}, stopPropagation() {}, ...event })
	}
	focus() {}
	matches(selector) {
		return matchesSelector(this, selector)
	}
	querySelector(selector) {
		return descend(this, selector)[0] ?? null
	}
	querySelectorAll(selector) {
		return descend(this, selector)
	}
}

/** Support exactly the selector forms the feature writes. */
function matchesSelector(el, selector) {
	const parsed = /^([a-zA-Z]*)((?:\[[^\]]*\])*)$/.exec(selector)
	if (parsed === null) throw new Error(`unsupported selector: ${selector}`)
	const [, tag, attrPart] = parsed
	if (tag !== '' && el.tagName !== tag.toUpperCase()) return false
	const attrRe = /\[([A-Za-z0-9_-]+)(?:([*^$]?=)"([^"]*)")?\]/g
	let match
	while ((match = attrRe.exec(attrPart)) !== null) {
		const [, name, operator, value] = match
		if (name === 'class') {
			if (operator === undefined) continue
			if (operator === '=' && el.className !== value) return false
			if (operator === '*=' && !el.className.includes(value)) return false
			continue
		}
		if (!el.attributes.has(name)) return false
		const actual = el.attributes.get(name)
		if (operator === undefined) continue
		if (operator === '=' && actual !== value) return false
		if (operator === '*=' && !actual.includes(value)) return false
	}
	return true
}

function descend(root, selector) {
	const found = []
	const walk = (el) => {
		for (const child of el.children) {
			if (matchesSelector(child, selector)) found.push(child)
			walk(child)
		}
	}
	walk(root)
	return found
}

const html = new El('html')
const head = new El('head')
const body = new El('body')
const document = {
	documentElement: html,
	head,
	body,
	createElement: (tag) => new El(tag),
	querySelector: (selector) => descend(head, selector)[0] ?? descend(body, selector)[0] ?? null,
	querySelectorAll: (selector) => [...descend(head, selector), ...descend(body, selector)],
	getElementById: () => null,
	addEventListener() {},
	removeEventListener() {},
}

// ------------------------------------------------------------- stub globals
const storage = new Map()
const requests = []
let nextResponse = { ok: true, body: { ok: true, removed: [] } }
const registrations = []

globalThis.document = document
const observers = []
globalThis.MutationObserver = class {
	constructor(callback) {
		this.callback = callback
		observers.push(this)
	}
	observe() {}
	disconnect() {
		const index = observers.indexOf(this)
		if (index >= 0) observers.splice(index, 1)
	}
}
globalThis.setTimeout = setTimeout
globalThis.clearTimeout = clearTimeout
globalThis.window = {
	__ModuleLoader__: { load: (registration) => registrations.push(registration) },
	localStorage: {
		getItem: (key) => (storage.has(key) ? storage.get(key) : null),
		setItem: (key, value) => storage.set(key, String(value)),
		removeItem: (key) => storage.delete(key),
	},
	addEventListener() {},
	removeEventListener() {},
}
globalThis.getComputedStyle = () => new El('div').style
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
globalThis.fetch = async (url, init) => {
	requests.push({ url, body: JSON.parse(init.body) })
	return { ok: nextResponse.ok, json: async () => nextResponse.body }
}

const ReactStub = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	useState: () => [undefined, () => {}],
	useEffect: () => {},
	useMemo: (factory) => factory(),
	useRef: () => ({ current: null }),
	useCallback: (callback) => callback,
	useSyncExternalStore: () => undefined,
	Fragment: 'Fragment',
}

// --------------------------------------------------------------- load bundle
const bundlePath = process.argv[2] ?? join(ROOT, 'lib', 'client.js')
new Function(readFileSync(bundlePath, 'utf8'))()
assert.equal(registrations.length, 1, 'expected exactly one client registration')

const configValue = {
	fileFilter: true,
	bookmarks: true,
	sessionDelete: true,
	sidebarSwap: true,
	workspaceReveal: true,
}
const form = {
	subscribe: () => () => {},
	getSnapshot: () => ({ status: 'ready', writable: true, revision: 1, value: configValue }),
	mutate: () => true,
}
const featureMounts = []

function makeCtx() {
	return {
		configForms: {
			describe: () => ({ getSnapshot: () => ({ view: { namespaces: [{ ns: 'gui-tweaks' }] } }) }),
			get: (ns) => (ns === 'gui-tweaks' ? form : undefined),
		},
		effect: (callback) => callback() ?? (() => {}),
		slots: { inject: (name, callback) => void callback(), register: () => () => {} },
		locale: { register: () => () => {}, bind: () => (key) => key, getLocale: () => ({ active: 'zh' }) },
		get: (name) => (name === 'sessions' ? { refresh: async () => {} } : undefined),
		on: () => () => {},
		plugin: (plugin) => {
			featureMounts.push(plugin.name)
			const child = makeCtx()
			plugin.apply(child)
			return { dispose: () => {} }
		},
	}
}

const client = registrations[0].factory((specifier) => {
	if (specifier === 'react') return ReactStub
	throw new Error(`unexpected require("${specifier}")`)
})
client.apply(makeCtx())

assert.ok(featureMounts.includes('dsh-gui-tweaks/sessionDelete'), 'sessionDelete feature must mount')

// ------------------------------------------------------------ build one row
const SESSION_ID = 'session-9f1c0a2e-1111-4222-8333-444455556666'

function makeRow(id, title) {
	const row = new El('div')
	row.className = 'YDXeBa_sessionRow YDXeBa_selected'
	row.setAttribute('data-row-key', `session:${id}`)
	const titleEl = new El('span')
	titleEl.className = 'YDXeBa_title'
	titleEl.textContent = title
	const actions = new El('span')
	actions.className = 'YDXeBa_rowActions'
	actions.onClick = () => {}
	const quick = new El('span')
	quick.className = 'YDXeBa_rowQuickActions'
	actions.appendChild(quick)
	row.appendChild(titleEl)
	row.appendChild(actions)
	// The React fiber the feature walks: SessionNodeItem's props carry `node`.
	row.__reactFiber$test = { memoizedProps: { node: { id, title } }, key: null, return: null }
	body.appendChild(row)
	return { row, actions, quick }
}

const { row, actions } = makeRow(SESSION_ID, '一条要删掉的会话')

/** The workspace sweep runs on a 250ms debounce behind a MutationObserver; wait for it. */
const settle = async () => {
	for (const observer of observers) observer.callback([])
	await new Promise((resolve) => setTimeout(resolve, 320))
}

await settle()

// ------------------------------------------------------- 1. button injection
const injected = actions.querySelectorAll('button[data-dsh-session-delete]')
assert.equal(injected.length, 1, 'one delete button must be injected into the row actions')
assert.equal(injected[0].getAttribute('data-dsh-session-delete'), SESSION_ID)
assert.ok(String(injected[0].innerHTML).includes('<svg'), 'the button renders the trash icon')
console.log('  ok   delete button injected into the session row')

// --------------------------------------------------- 2. delete hides the row
/** Open one row's confirmation dialog and return its parts (the backdrop is what closes). */
async function openDialog(button) {
	await button.fire('click')
	const backdrop = body.querySelectorAll('div').find((el) => el.className === 'dsh-sd-backdrop')
	assert.ok(backdrop, 'confirmation dialog must open')
	const panel = backdrop.children[0]
	const confirm = panel.querySelectorAll('button').find((el) => el.className.includes('dsh-sd-btn-danger'))
	const error = panel.querySelectorAll('div').find((el) => el.className === 'dsh-sd-error')
	return { backdrop, panel, confirm, error }
}

const first = await openDialog(injected[0])
nextResponse = { ok: true, body: { ok: true, removed: ['C:\\sessions\\p\\' + SESSION_ID] } }
await first.confirm.fire('click')
await settle()

assert.deepEqual(requests.at(-1).body, { sessionId: SESSION_ID }, 'the route must receive the row session id')
assert.equal(first.backdrop.parent, null, 'the dialog closes on success')
const hidden = storage.get('dsh-session-delete:hidden')
assert.ok(hidden !== undefined, 'the deleted id must persist in localStorage')
assert.deepEqual(JSON.parse(hidden), [SESSION_ID])
const hiddenStyle = document.head.querySelectorAll('style[data-dsh-session-delete-hidden]')[0]
assert.ok(hiddenStyle !== undefined, 'a hiding rule must be installed')
assert.equal(hiddenStyle.textContent, `[data-row-key="session:${SESSION_ID}"]{display:none!important}`)
console.log('  ok   successful delete hides the row and persists the id')

// ------------------------------- 3. an already-gone log still hides the row
const second = makeRow('session-aaaa1111-2222-4333-8444-555566667777', '日志早就没了')
await settle()
const secondButton = second.actions.querySelectorAll('button[data-dsh-session-delete]')[0]
assert.ok(secondButton, 'the second row gets its own button')
const gone = await openDialog(secondButton)
nextResponse = { ok: false, body: { error: 'not-found', message: 'no stored log for this session' } }
await gone.confirm.fire('click')
await settle()
assert.deepEqual(JSON.parse(storage.get('dsh-session-delete:hidden')), [
	SESSION_ID,
	'session-aaaa1111-2222-4333-8444-555566667777',
])
assert.equal(gone.backdrop.parent, null, 'not-found is treated as done, not as an error')
assert.notEqual(gone.error.style.display, 'block', 'no error text is left behind')
console.log('  ok   an already-missing log still hides the leftover row')

// --------------------------------- 4. a real failure keeps the row and reports
const third = makeRow('session-bbbb1111-2222-4333-8444-555566667777', '正在运行的会话')
await settle()
const refused = await openDialog(third.actions.querySelectorAll('button[data-dsh-session-delete]')[0])
nextResponse = { ok: false, body: { error: 'session-running', message: 'the session is running' } }
await refused.confirm.fire('click')
await settle()
assert.equal(JSON.parse(storage.get('dsh-session-delete:hidden')).length, 2, 'a refused delete hides nothing')
assert.equal(refused.error.style.display, 'block', 'the dialog shows the failure')
assert.equal(refused.error.textContent, '删除失败：该会话正在运行，请先停止后再删除。')
assert.notEqual(refused.backdrop.parent, null, 'the dialog stays open for a retry')
console.log('  ok   a refused delete reports and leaves the row visible')

console.log('\nverify-session-delete: all checks passed')

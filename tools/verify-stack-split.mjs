/**
 * Behavioural check for the stack-split client feature: a tiny DOM that supports the
 * selectors the feature writes, capture/bubble dispatch, attribute and childList
 * mutation records, and a rAF queue. The merge smoke test only proves the feature
 * mounts; this drives the real flows:
 *
 *   分栏根出现 → 标记 + 行比例；布局改比例 → 行比例跟着改；取消分栏 → 标记撤掉；
 *   拖分隔条 → 真事件被吞、合成事件重放出去，且落回引擎自己的比例；引擎不理 → 只提示一次；
 *   只有一格时打开开关 → 替用户按一次产品的「分栏」；拖标签 → 按纵向落位重放、提示改成上/下；
 *   卸载 → 标记、监听器全收回。
 *
 * 分栏根的 inline 值一律写成浏览器**规范化之后**的形状（`minmax(0px, 0.5fr)`），因为
 * 读出来的是规范化结果，不是 React 写进去的原文 —— 这一条曾经让整个功能静默失效。
 *
 * Usage: node tools/verify-stack-split.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(ROOT, 'lib', 'features', 'stack-split.client.js')
const BUNDLE = join(ROOT, 'lib', 'client.js')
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

// ------------------------------------------------------------------ mutation records
/** Observers the test DOM notifies; the feature's own observers live here too. */
const observers = []

class MutationObserver {
	constructor(callback) {
		this.callback = callback
		this.targets = []
		observers.push(this)
	}

	observe(target, options = {}) {
		this.targets.push({ target, options })
	}

	disconnect() {
		this.targets = []
		const at = observers.indexOf(this)
		if (at >= 0) observers.splice(at, 1)
	}
}

/** Whether `ancestor` contains `node` (inclusive). */
function contains(ancestor, node) {
	let walk = node
	while (walk !== null) {
		if (walk === ancestor) return true
		walk = walk.parentElement
	}
	return false
}

function notifyChildList(target, added, removed) {
	for (const observer of [...observers]) {
		for (const entry of observer.targets) {
			if (entry.options.childList !== true) continue
			if (entry.target !== target && !(entry.options.subtree === true && contains(entry.target, target))) continue
			observer.callback([{ type: 'childList', target, addedNodes: added, removedNodes: removed }], observer)
		}
	}
}

function notifyAttribute(target, name) {
	for (const observer of [...observers]) {
		for (const entry of observer.targets) {
			if (entry.options.attributes !== true) continue
			if (entry.target !== target) continue
			const filter = entry.options.attributeFilter
			if (Array.isArray(filter) && !filter.includes(name)) continue
			observer.callback([{ type: 'attributes', target, attributeName: name }], observer)
		}
	}
}

// ------------------------------------------------------------------ tiny DOM
class El {
	constructor(tag) {
		this.tagName = String(tag).toUpperCase()
		this.nodeType = 1
		this.attributes = new Map()
		this.childNodes = []
		this.parentElement = null
		this.listeners = new Map()
		this.rect = { x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 }
		this._columns = ''
		this._rows = ''
		const self = this
		this.style = {
			get gridTemplateColumns() {
				return self._columns
			},
			set gridTemplateColumns(value) {
				self._columns = String(value)
				notifyAttribute(self, 'style')
			},
			setProperty(name, value) {
				if (name === '--dsh-stack-split-rows') self._rows = String(value)
				notifyAttribute(self, 'style')
			},
			getPropertyValue(name) {
				return name === '--dsh-stack-split-rows' ? self._rows : ''
			},
			removeProperty(name) {
				if (name === '--dsh-stack-split-rows') self._rows = ''
				notifyAttribute(self, 'style')
			},
		}
	}

	get isConnected() {
		return contains(document.documentElement, this)
	}

	get firstElementChild() {
		return this.childNodes[0] ?? null
	}

	setAttribute(name, value) {
		this.attributes.set(name, String(value))
		notifyAttribute(this, name)
	}

	getAttribute(name) {
		return this.attributes.has(name) ? this.attributes.get(name) : null
	}

	hasAttribute(name) {
		return this.attributes.has(name)
	}

	removeAttribute(name) {
		if (!this.attributes.has(name)) return
		this.attributes.delete(name)
		notifyAttribute(this, name)
	}

	appendChild(child) {
		child.parentElement = this
		this.childNodes.push(child)
		notifyChildList(this, [child], [])
		return child
	}

	remove() {
		const parent = this.parentElement
		if (parent === null) return
		parent.childNodes = parent.childNodes.filter((node) => node !== this)
		this.parentElement = null
		notifyChildList(parent, [], [this])
	}

	getBoundingClientRect() {
		return this.rect
	}

	/** Attribute-presence matching only: every selector the feature writes is `[attr]`. */
	matches(selector) {
		return selector.split(',').some((part) => matchesSelector(this, part.trim()))
	}

	closest(selector) {
		let node = this
		while (node !== null) {
			if (node.matches(selector)) return node
			node = node.parentElement
		}
		return null
	}

	querySelector(selector) {
		return this.querySelectorAll(selector)[0] ?? null
	}

	querySelectorAll(selector) {
		const found = []
		const visit = (node) => {
			for (const child of node.childNodes) {
				if (matchesSelector(child, selector)) found.push(child)
				visit(child)
			}
		}
		visit(this)
		return found
	}

	addEventListener(type, listener, capture = false) {
		const list = this.listeners.get(type) ?? []
		list.push({ listener, capture: capture === true })
		this.listeners.set(type, list)
	}

	removeEventListener(type, listener, capture = false) {
		const list = this.listeners.get(type)
		if (list === undefined) return
		this.listeners.set(type, list.filter((entry) => entry.listener !== listener || entry.capture !== (capture === true)))
	}

	dispatchEvent(event) {
		dispatch(this, event)
		return true
	}

	/** Buttons: the feature presses the product's own split control. */
	click() {
		this.dispatchEvent(new FakeEvent('click'))
	}
}

/** One listener pass; `stopImmediatePropagation` ends the pass and the dispatch. */
function invoke(node, event, capture) {
	const list = node.listeners?.get(event.type)
	if (list === undefined) return
	for (const entry of [...list]) {
		if (entry.capture !== capture) continue
		entry.listener.call(node, event)
		if (event.stoppedImmediate === true) return
	}
}

/** One compound selector: `[attr]` presence, or `[attr=value]` / `[attr="value"]`. */
function compoundMatches(node, compound) {
	const match = /^\[([a-z-]+)(?:=(?:"([^"]*)"|([^"\]]*)))?\]$/u.exec(compound)
	if (match === null) throw new Error(`fake DOM: unsupported selector ${compound}`)
	const value = node.getAttribute(match[1])
	if (value === null) return false
	const wanted = match[2] ?? match[3]
	return wanted === undefined || value === wanted
}

/** Compound selectors with descendant combinators, right to left. */
function matchesSelector(node, selector) {
	const compounds = selector.split(/\s+/u).filter((part) => part !== '')
	if (compounds.length === 0) return false
	if (!compoundMatches(node, compounds[compounds.length - 1])) return false
	let rest = compounds.slice(0, -1)
	let walk = node.parentElement
	while (rest.length > 0 && walk !== null) {
		if (compoundMatches(walk, rest[rest.length - 1])) rest = rest.slice(0, -1)
		walk = walk.parentElement
	}
	return rest.length === 0
}

/** Capture from the window down, then bubble back up, honouring both stop flavours. */
function dispatch(target, event) {
	event.target = target
	const ancestors = []
	let node = target.parentElement
	while (node !== null) {
		ancestors.push(node)
		node = node.parentElement
	}
	const captureChain = [globalThis.window, ...ancestors.reverse()]
	for (const step of captureChain) {
		invoke(step, event, true)
		if (event.stopped === true) return
	}
	invoke(target, event, false)
	if (event.stopped === true) return
	for (const step of [...captureChain].reverse()) {
		invoke(step, event, false)
		if (event.stopped === true) return
	}
}

class FakeEvent {
	constructor(type, init = {}) {
		Object.assign(this, init)
		this.type = type
		this.stopped = false
		this.stoppedImmediate = false
	}

	stopPropagation() {
		this.stopped = true
	}

	stopImmediatePropagation() {
		this.stopped = true
		this.stoppedImmediate = true
	}
}

class FakePointerEvent extends FakeEvent {
	constructor(type, init = {}) {
		super(type, init)
		this.pointerId = init.pointerId ?? 1
		this.pointerType = init.pointerType ?? 'mouse'
		this.isPrimary = init.isPrimary ?? true
		this.button = init.button ?? 0
		this.buttons = init.buttons ?? 0
	}
}

// ------------------------------------------------------------------ the page
const html = new El('html')
const head = new El('head')
const body = new El('body')
html.appendChild(head)
html.appendChild(body)

/** The right panel: one docked surface holding a split root of two panes. */
const panel = new El('div')
panel.setAttribute('data-sidebar-right-panel', '')
body.appendChild(panel)

const surface = new El('div')
surface.setAttribute('data-dockkit-surface', '')
panel.appendChild(surface)

const layout = new El('div')
layout.setAttribute('data-dockkit-split', 'split1')
layout.rect = { x: 0, y: 0, width: 800, height: 400, left: 0, top: 0, right: 800, bottom: 400 }
layout.style.gridTemplateColumns = 'minmax(0px, 0.5fr) 0px minmax(0px, 0.5fr)'
surface.appendChild(layout)

const topCell = new El('div')
topCell.setAttribute('data-dockkit-host', 'dock')
topCell.setAttribute('data-dockkit-column', '0')
topCell.rect = { x: 0, y: 0, width: 400, height: 300, left: 0, top: 0, right: 400, bottom: 300 }
layout.appendChild(topCell)

const bottomCell = new El('div')
bottomCell.setAttribute('data-dockkit-host', 'dock')
bottomCell.setAttribute('data-dockkit-column', '1')
bottomCell.rect = { x: 0, y: 300, width: 400, height: 300, left: 0, top: 300, right: 400, bottom: 600 }
layout.appendChild(bottomCell)

const divider = new El('div')
divider.setAttribute('data-dockkit-divider', 'split1:0')
layout.appendChild(divider)

// One pane's strip with a chip, and the product's two drop hints (left/right only).
const strip = new El('div')
strip.setAttribute('data-dockkit-strip', 'pane1')
strip.rect = { x: 0, y: 0, width: 400, height: 28, left: 0, top: 0, right: 400, bottom: 28 }
topCell.appendChild(strip)
const chip = new El('div')
chip.setAttribute('data-dockkit-tab', 'tab1')
strip.appendChild(chip)
// The invisible spacer in the strip: stack mode inflates its measured width and
// nudges one re-measure, which is how a narrow pane stops being "too narrow".
const stripFill = new El('div')
stripFill.setAttribute('data-dockkit-strip-fill', '')
strip.appendChild(stripFill)

const paneBody = new El('div')
paneBody.setAttribute('data-dockkit-pane-body', '')
topCell.appendChild(paneBody)
const hintTop = new El('div')
hintTop.setAttribute('data-dockkit-dock-zone', 'left')
const hintBottom = new El('div')
hintBottom.setAttribute('data-dockkit-dock-zone', 'right')
for (const hint of [hintTop, hintBottom]) {
	const card = new El('div')
	card.appendChild(new El('svg'))
	card.appendChild(new El('span'))
	hint.appendChild(card)
	paneBody.appendChild(hint)
}

// ------------------------------------------------------------------ globals
globalThis.document = {
	head,
	body,
	documentElement: html,
	createElement: (tag) => new El(tag),
	querySelector: (selector) => html.querySelector(selector),
	querySelectorAll: (selector) => html.querySelectorAll(selector),
	addEventListener() {},
	removeEventListener() {},
}

const frames = []
let frameId = 0
globalThis.window = {
	localStorage: {
		store: new Map(),
		getItem(key) {
			return this.store.has(key) ? this.store.get(key) : null
		},
		setItem(key, value) {
			this.store.set(key, String(value))
		},
	},
	PointerEvent: FakePointerEvent,
	listeners: new Map(),
	addEventListener(type, listener, capture) {
		this.listeners.set(type, [...this.listeners.get(type) ?? [], { listener, capture: capture === true }])
	},
	removeEventListener(type, listener, capture) {
		const list = this.listeners.get(type) ?? []
		this.listeners.set(type, list.filter((entry) => entry.listener !== listener || entry.capture !== (capture === true)))
	},
	requestAnimationFrame(callback) {
		frameId += 1
		frames.push({ id: frameId, callback })
		return frameId
	},
	cancelAnimationFrame(id) {
		const at = frames.findIndex((entry) => entry.id === id)
		if (at >= 0) frames.splice(at, 1)
	},
	innerWidth: 1440,
	innerHeight: 900,
}
globalThis.MutationObserver = MutationObserver

/** Run queued frames until none are left, then let the feature's timers settle. */
async function flush() {
	for (let pass = 0; pass < 8 && frames.length > 0; pass += 1) {
		const queued = frames.splice(0)
		for (const entry of queued) entry.callback(0)
	}
	await new Promise((resolve) => setTimeout(resolve, 5))
}

// ------------------------------------------------------------------ harness
const ReactStub = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	useState: (initial) => [initial, () => {}],
	useEffect: () => {},
	useMemo: (factory) => factory(),
	useRef: (value) => ({ current: value }),
	useCallback: (callback) => callback,
	memo: (component) => component,
	forwardRef: (component) => component,
	createContext: (value) => ({ Provider: 'Provider', Consumer: 'Consumer', value }),
	useSyncExternalStore: () => undefined,
	Fragment: 'Fragment',
}

/** Load the feature the same way the bundle does: one IIFE, `React` in scope. */
function loadFeature() {
	const source = readFileSync(SOURCE, 'utf8')
	// eslint-disable-next-line no-new-func -- the source is a bare IIFE expression
	return new Function('React', `${source}\nreturn installStackSplit`)(ReactStub)
}

/** Install one instance and return its lifecycle handles. */
function install() {
	const feature = loadFeature()
	const effects = []
	const slots = []
	const ctx = {
		effect(callback) {
			const dispose = callback()
			effects.push(dispose)
			return dispose
		},
		slots: {
			inject(name, callback) {
				callback()
				return () => {}
			},
			register(descriptor) {
				slots.push(descriptor)
				return () => {}
			},
		},
		locale: {
			bind: () => (key) => key,
			register: () => () => {},
		},
	}
	feature(ctx)
	return { feature, effects, slots }
}

/** The rows the feature wrote on the layout root, or null. */
function rowsOfLayout() {
	return layout.style.getPropertyValue('--dsh-stack-split-rows') || null
}

// ------------------------------------------------------------------ the flow
console.log('stack split (lib/features/stack-split.client.js)')

/** A stand-in for the docking engine: bubble-phase pointer listeners on the window. */
const engine = { events: [], react: true }
window.addEventListener('pointermove', (event) => {
	engine.events.push(event)
})
window.addEventListener('pointerup', (event) => {
	engine.events.push(event)
	if (engine.react) layout.style.gridTemplateColumns = 'minmax(0px, 0.6fr) 0px minmax(0px, 0.4fr)'
})

const installed = install()
await flush()

await check('装上就认领分栏根：打标记 + 照抄布局的两格比例', () => {
	assert.equal(layout.getAttribute('data-dsh-stack-split'), '')
	assert.equal(rowsOfLayout(), '0.5fr 0px 0.5fr')
	assert.ok(document.head.querySelector('[data-dsh-stack-split-css]'), '样式表要装一次')
	assert.deepEqual(installed.slots.map((slot) => slot.id), ['stack-split'])
})

await check('布局改了比例（原生拖动）→ 行比例跟着改', async () => {
	// 规范化形状（Chromium 读回来的样子）：`minmax(0px, …)`，不是写进去的 `minmax(0, …)`。
	layout.style.gridTemplateColumns = 'minmax(0px, 0.35fr) 0px minmax(0px, 0.65fr)'
	await flush()
	assert.equal(rowsOfLayout(), '0.35fr 0px 0.65fr')
})

await check('两种序列化都认：写进去的 minmax(0, …) 与读出来的 minmax(0px, …)', () => {
	const { fractionsOf } = installed.feature.__test
	assert.deepEqual(fractionsOf('minmax(0, 0.5fr) 0px minmax(0, 0.5fr)'), [0.5, 0.5])
	assert.deepEqual(fractionsOf('minmax(0px, 0.5fr) 0px minmax(0px, 0.5fr)'), [0.5, 0.5])
	assert.deepEqual(fractionsOf('minmax(0px, .35fr) 0px minmax(0%, 0.65fr)'), [0.35, 0.65])
	assert.equal(fractionsOf('minmax(0px, 1fr)'), null)
})

await check('取消分栏 → 标记与行比例都撤掉', async () => {
	layout.removeAttribute('data-dockkit-split')
	divider.remove()
	await flush()
	assert.equal(layout.getAttribute('data-dsh-stack-split'), null)
	assert.equal(rowsOfLayout(), null)
})

await check('再分栏 → 重新认领', async () => {
	layout.setAttribute('data-dockkit-split', 'split2')
	layout.appendChild(divider)
	await flush()
	assert.equal(layout.getAttribute('data-dsh-stack-split'), '')
	assert.equal(rowsOfLayout(), '0.35fr 0px 0.65fr')
})

await check('拖分隔条：真事件被吞，重放的 clientX 由纵向位移换算', async () => {
	engine.events.length = 0
	engine.react = false
	// 宽 800 / 高 400：纵向 40px 等于横向 80px。
	divider.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 100, clientY: 200, pointerId: 7 }))
	divider.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 640, clientY: 240, pointerId: 7, buttons: 1 }))
	assert.equal(engine.events.length, 1, '引擎只应看到那一份重放事件')
	const replayed = engine.events[0]
	assert.equal(replayed.clientX, 100 + (240 - 200) * (800 / 400))
	assert.equal(replayed.clientY, 240, '纵坐标原样带过去')
	assert.equal(replayed.pointerId, 7)
	assert.equal(replayed.__dshStackSplitSynthetic, true)
})

await check('抬起：引擎照常收到重放事件；它改比例，行比例随后跟上', async () => {
	engine.events.length = 0
	engine.react = true
	divider.dispatchEvent(new FakePointerEvent('pointerup', { clientX: 640, clientY: 240, pointerId: 7 }))
	assert.equal(engine.events.length, 1)
	assert.equal(engine.events[0].clientX, 100 + (240 - 200) * (800 / 400))
	await flush()
	assert.equal(rowsOfLayout(), '0.6fr 0px 0.4fr')
})

await check('引擎不理重放事件时：不硬写行比例，只在控制台提示一次', async () => {
	engine.react = false
	const warnings = []
	const original = console.warn
	console.warn = (...args) => warnings.push(args.join(' '))
	try {
		divider.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 100, clientY: 200, pointerId: 8 }))
		divider.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 100, clientY: 260, pointerId: 8, buttons: 1 }))
		divider.dispatchEvent(new FakePointerEvent('pointerup', { clientX: 100, clientY: 260, pointerId: 8 }))
		await flush()
		assert.equal(rowsOfLayout(), '0.6fr 0px 0.4fr', '行比例只跟着布局走')
		assert.equal(warnings.length, 1, '提示且只提示一次')
		assert.match(warnings[0], /ignored the replayed drag/u)
		// 再来一次仍然不重复提示。
		divider.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 100, clientY: 200, pointerId: 9 }))
		divider.dispatchEvent(new FakePointerEvent('pointerup', { clientX: 100, clientY: 300, pointerId: 9 }))
		await flush()
		assert.equal(warnings.length, 1)
	} finally {
		console.warn = original
	}
})

await check('卸载：标记、样式、监听器全收回，真事件不再被吞', async () => {
	for (const dispose of installed.effects.reverse()) if (typeof dispose === 'function') dispose()
	assert.equal(layout.getAttribute('data-dsh-stack-split'), null)
	assert.equal(rowsOfLayout(), null)
	assert.equal(document.head.querySelector('[data-dsh-stack-split-css]'), null)
	engine.events.length = 0
	divider.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 640, clientY: 240, pointerId: 11 }))
	assert.equal(engine.events.length, 1)
	assert.equal(engine.events[0].clientX, 640, '真的事件必须原样到达')
})

await check('开关关掉（localStorage = 0）：一个根都不标记', async () => {
	window.localStorage.setItem('dsh.stack-split.enabled', '0')
	const off = install()
	await flush()
	assert.equal(layout.getAttribute('data-dsh-stack-split'), null)
	assert.ok(document.head.querySelector('[data-dsh-stack-split-css]'), '样式表仍然要装（设置行也要用它）')
	for (const dispose of off.effects.reverse()) if (typeof dispose === 'function') dispose()
	window.localStorage.setItem('dsh.stack-split.enabled', '1')
})

await check('重新打开：立刻认领已经存在的分栏', async () => {
	const on = install()
	await flush()
	assert.equal(layout.getAttribute('data-dsh-stack-split'), '')
	assert.equal(rowsOfLayout(), '0.6fr 0px 0.4fr')
	for (const dispose of on.effects.reverse()) if (typeof dispose === 'function') dispose()
})

await check('产物里确实拼进了这份源码', () => {
	const bundle = readFileSync(BUNDLE, 'utf8')
	assert.ok(bundle.includes('const installStackSplit = (() => {'), 'lib/client.js 过期了，跑 node tools/build-client.mjs')
	assert.ok(bundle.includes('dsh.stack-split.enabled'))
})

await check('只有一格时：打开开关会替用户按一次「分栏」，随后就是上下两格', async () => {
	// 回到「一格」：撤掉分栏属性、分隔条与第二格，放一个产品自己的分栏按钮。
	layout.removeAttribute('data-dockkit-split')
	divider.remove()
	bottomCell.remove()
	layout.style.gridTemplateColumns = 'minmax(0px, 1fr)'
	window.localStorage.setItem('dsh.stack-split.enabled', '1')
	window.localStorage.store.delete('dsh.stack-split.autosplit')
	let clicks = 0
	const splitButton = new El('button')
	splitButton.setAttribute('data-dockkit-split-button', 'pane1')
	splitButton.addEventListener('click', () => {
		clicks += 1
		// 引擎自己的分栏：第二格 + 分隔条，比例回到 50/50。
		layout.setAttribute('data-dockkit-split', 'split3')
		layout.style.gridTemplateColumns = 'minmax(0px, 0.5fr) 0px minmax(0px, 0.5fr)'
		layout.appendChild(bottomCell)
		layout.appendChild(divider)
	})
	panel.appendChild(splitButton)

	const auto = install()
	await flush()
	assert.equal(clicks, 1, '打开后应该替用户点一次「分栏」')
	assert.equal(layout.getAttribute('data-dsh-stack-split'), '')
	assert.equal(rowsOfLayout(), '0.5fr 0px 0.5fr')

	// 用户把两格合回一格：不再自动拆开。
	layout.removeAttribute('data-dockkit-split')
	divider.remove()
	bottomCell.remove()
	await flush()
	assert.equal(clicks, 1, '自己合回一格之后不该再插手')

	// 再关一次再打开：这是明确的要求，要再分一次。
	auto.feature.__test.setEnabled(false)
	auto.feature.__test.setEnabled(true)
	await flush()
	assert.equal(clicks, 2, '重新打开开关应该再分一次')
	for (const dispose of auto.effects.reverse()) if (typeof dispose === 'function') dispose()
})

await check('拖标签：按纵向落位重放，提示换成上/下两片', async () => {
	const dragging = install()
	await flush()
	engine.react = false
	assert.equal(surface.getAttribute('data-dsh-stack-mode'), '', '停靠面要打上上下模式标记')
	// 余量判定是量出来的：transform 放大不会触发尺寸变化，所以要催一次重新测量。
	assert.equal(stripFill.getAttribute('data-dsh-stack-measured'), '', '弹簧上要有一次性记号')
	assert.notEqual(stripFill.style.height, '1px', '催完要把临时高度还回去')

	// 下半片（y=200，在标签条之外）→ 引擎看到的是「右」，视觉上是下半格。
	engine.events.length = 0
	chip.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 50, clientY: 40, pointerId: 21 }))
	chip.dispatchEvent(new FakePointerEvent('pointermove', { clientX: 50, clientY: 200, pointerId: 21, buttons: 1 }))
	assert.equal(engine.events.length, 1, '真事件要被吞掉，只留重放的那一份')
	const moved = engine.events[0]
	assert.equal(moved.clientY, 200)
	assert.ok(Math.abs(moved.clientX - (200 / 300) * 400) < 0.001, `横坐标按纵向比例换算，实际 ${moved.clientX}`)
	assert.ok(moved.clientX > 200, '下半片必须落进「右」＝下半格')
	// 两片提示的文案：上片是「上分栏」，下片是「下分栏」（行走的是本机语言服务）。
	assert.equal(hintTop.firstElementChild.getAttribute('data-dsh-drop-label'), 'drop.top')
	assert.equal(hintBottom.firstElementChild.getAttribute('data-dsh-drop-label'), 'drop.bottom')

	// 上半片 → 「左」＝上半格。
	engine.events.length = 0
	chip.dispatchEvent(new FakePointerEvent('pointerup', { clientX: 50, clientY: 100, pointerId: 21 }))
	assert.equal(engine.events.length, 1)
	assert.ok(engine.events[0].clientX < 200, '上半片必须落进「左」＝上半格')

	// 标签条上的落位保持原样：不动坐标，插入位置才是对的。
	engine.events.length = 0
	chip.dispatchEvent(new FakePointerEvent('pointerdown', { clientX: 50, clientY: 10, pointerId: 22 }))
	chip.dispatchEvent(new FakePointerEvent('pointerup', { clientX: 50, clientY: 10, pointerId: 22 }))
	assert.equal(engine.events.length, 1)
	assert.equal(engine.events[0].clientX, 50, '标签条上的落位不能被换算')
	for (const dispose of dragging.effects.reverse()) if (typeof dispose === 'function') dispose()
})

// ---------------------------------------------------------------------- report
if (failures > 0) {
	console.error(`\nverify-stack-split: ${failures} check(s) failed`)
	process.exit(1)
}
console.log('\nverify-stack-split: all checks passed')

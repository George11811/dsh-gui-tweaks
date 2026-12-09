/**
 * Host half of the session-delete plugin: one route that deletes a stored
 * conversation, plus a filter that keeps the removed Session out of every
 * Session query.
 *
 *   POST /api/session-admin/delete { sessionId } -> { ok, removed: string[] }
 *
 * Deleting a Session removes its durable log directory under
 * <DSH_HOME>/sessions/<project>/<sessionId>, drops its projection-cache row,
 * and removes it from the registry-global archive set.
 *
 * Removing the log is not enough on its own. `session.list` answers with
 * `attached ∪ persisted`: a Session this host process has attached stays in the
 * list, and stays indexed for content search, for the life of the process. So
 * the removed id is also remembered here and filtered out of
 * `ctx.sessionQuery.listSessions` / `searchSessions` — the single provider both
 * the list and the search go through (`dsh-api-session-controller`'s list.ts
 * asks it for the visible ids first, then drops every hit it did not see there).
 * The filter lives only as long as this host process, which matches the
 * attachment it stands in for.
 *
 * Guards: a Session whose Agent is currently running is refused, so the route
 * can never pull the log out from under an in-flight turn.
 */
import { existsSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { homedir } from 'node:os'
import { flagOf } from '../config-flag.js'

const BASE = '/api/session-admin'
const HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const SESSION_ID = /^session-[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

/**
 * Sessions whose stored log this process removed.
 *
 * Module-scoped so a plugin row reload (a config toggle) keeps hiding them;
 * a fresh host process starts empty, and by then neither the log nor the
 * attachment exists, so nothing needs hiding.
 */
const deleted = new Set()

/** Marks a wrapped method, so two installs never stack wrappers. */
const MARKED = Symbol('dsh-gui-tweaks.session-delete.wrapped')

/**
 * Wrap one method on a service instance.
 * @param target - service instance carrying the method.
 * @param key - method name.
 * @param make - builds the replacement from the original.
 * @returns a disposer restoring the original, or undefined when there is nothing to wrap.
 */
const wrapMethod = (target, key, make) => {
	const original = target[key]
	if (typeof original !== 'function' || original[MARKED] === true) return undefined
	const owned = Object.hasOwn(target, key)
	const wrapped = make(original)
	wrapped[MARKED] = true
	target[key] = wrapped
	return () => {
		if (target[key] !== wrapped) return
		// SessionQuery methods live on the prototype: drop the shadow rather than
		// leave an own property behind.
		if (owned) target[key] = original
		else delete target[key]
	}
}

/** Drop this process's deleted Sessions from a Session list. */
const withoutDeletedRecords = (records) => (Array.isArray(records)
	? records.filter((record) => !deleted.has(record?.header?.id))
	: records)

/** Drop this process's deleted Sessions from one search page, keeping its envelope. */
const withoutDeletedHits = (page) => {
	if (page === null || typeof page !== 'object' || !Array.isArray(page.items)) return page
	const items = page.items.filter((hit) => !deleted.has(hit?.header?.id))
	return items.length === page.items.length ? page : { ...page, items }
}

/**
 * Keep deleted Sessions out of the shared Session query provider.
 *
 * `sessionQuery` is optional here (the file-filter feature uses the same
 * pattern): while it is absent the route still works, only the filtering is
 * missing.
 * @param ctx - plugin context.
 */
const ignoreDeletedInQueries = (ctx) => {
	ctx.inject(['sessionQuery'], (serviceCtx) => {
		const query = serviceCtx.get('sessionQuery')
		const restores = []
		const restoreList = query === undefined ? undefined : wrapMethod(query, 'listSessions', (original) =>
			async function listSessions(signal) {
				return withoutDeletedRecords(await original.call(this, signal))
			})
		if (restoreList !== undefined) restores.push(restoreList)
		const restoreSearch = query === undefined ? undefined : wrapMethod(query, 'searchSessions', (original) =>
			async function searchSessions(request, exec) {
				return withoutDeletedHits(await original.call(this, request, exec))
			})
		if (restoreSearch !== undefined) restores.push(restoreSearch)
		return () => {
			for (const undo of restores.reverse()) undo()
		}
	})
}

const readJson = async (req) => {
	const chunks = []
	for await (const chunk of req) chunks.push(chunk)
	const raw = Buffer.concat(chunks).toString('utf8')
	if (raw.trim() === '') return {}
	try {
		return JSON.parse(raw)
	} catch {
		return null
	}
}

const sendJson = (res, status, payload) => {
	res.statusCode = status
	res.setHeader('content-type', 'application/json; charset=utf-8')
	res.setHeader('cache-control', 'no-store')
	res.end(JSON.stringify(payload))
}

/** Every project directory under the Session storage root, when it exists. */
const projectDirs = (root) => {
	try {
		return readdirSync(root, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => join(root, entry.name))
	} catch {
		return []
	}
}

/** Remove one Session's durable artifacts. Returns the paths that were removed. */
const removeSessionStorage = (sessionId) => {
	const removed = []
	for (const project of projectDirs(join(HOME, 'sessions'))) {
		const dir = join(project, sessionId)
		if (!existsSync(dir)) continue
		rmSync(dir, { recursive: true, force: true })
		removed.push(dir)
	}
	const cachePath = join(HOME, 'storages', 'session_projcache', 'sessions', sessionId + '.json')
	if (existsSync(cachePath)) {
		unlinkSync(cachePath)
		removed.push(cachePath)
	}
	return removed
}

/** Whether a live Agent is running for this Session. */
const isRunning = (ctx, sessionId) => {
	const agents = ctx.get('agents')
	if (agents === undefined || typeof agents.get !== 'function') return false
	const agent = agents.get(sessionId)
	return agent !== undefined && agent !== null && agent.status === 'running'
}

/** Drop the Session from the durable archive set; no-op when it is not archived. */
const forgetArchive = async (ctx, sessionId) => {
	const controller = ctx.get('workspaceController')
	if (controller !== undefined && typeof controller.unarchiveSession === 'function') {
		await controller.unarchiveSession({ sessionId })
		return
	}
	const registry = ctx.get('workspaceRegistry')
	if (registry !== undefined && typeof registry.unarchiveSession === 'function') {
		await registry.unarchiveSession(sessionId)
	}
}

export function installSessionDelete(ctx, config) {
	// The switch is volatile, so this row is not remounted when it changes; the route
	// re-reads it and answers 404 while the feature is off.
	const enabled = flagOf(config, 'sessionDelete')
	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: BASE + '/delete',
		handler: async (req, res) => {
			try {
				if (!enabled()) {
					return sendJson(res, 404, { error: 'disabled', message: 'the delete feature is switched off' })
				}
				const args = await readJson(req)
				if (args === null) return sendJson(res, 400, { error: 'bad-request', message: 'invalid JSON body' })
				const sessionId = String(args.sessionId || '')
				if (!SESSION_ID.test(sessionId)) {
					return sendJson(res, 400, { error: 'bad-request', message: 'invalid session id' })
				}
				if (isRunning(ctx, sessionId)) {
					return sendJson(res, 409, { error: 'session-running', message: 'the session is running' })
				}
				const removed = removeSessionStorage(sessionId)
				if (removed.length === 0) {
					// No log left to remove. A Session this process still holds attached
					// would otherwise stay listed and searchable forever, so remember it
					// too: retrying a half-finished delete is how a stuck row goes away.
					deleted.add(sessionId)
					return sendJson(res, 404, { error: 'not-found', message: 'no stored log for this session' })
				}
				deleted.add(sessionId)
				try {
					await forgetArchive(ctx, sessionId)
				} catch {
					/* the archive set is a projection; a failure here must not undo the delete */
				}
				sendJson(res, 200, { ok: true, removed: removed.map((path) => normalize(path)) })
			} catch (error) {
				sendJson(res, 500, { error: 'internal', message: error && error.message ? String(error.message) : String(error) })
			}
		},
	}))

	ignoreDeletedInQueries(ctx)
}

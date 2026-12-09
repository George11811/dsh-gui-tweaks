/**
 * 合并包的宿主半边：一个组合包装这些 GUI 增强功能。
 *
 *   fileFilter    按 gitignore 规则过滤 @ 补全与右侧栏「文件」树（默认 *.meta）
 *   bookmarks     右侧栏「书签」标签页（列表落盘 DSH 主目录的 browser-bookmarks.json）
 *   sessionDelete 会话行（含已归档会话）的删除按钮
 *   sidebarSwap   左右两栏整体对调（没有宿主半边，字段只为了让客户端读到开关）
 *   workspaceReveal 工作区行「在文件管理器中打开」（同样只有浏览器半边）
 *
 * 五个开关**全部标 volatile**。DSH 0.2.3 起，设置写入口（`dsh-settings` 的
 * `SettingsForms.write`）只接受 volatile 路径：非 volatile 字段直接以
 * `Config field "x" is not volatile` 拒绝，且下发的表单 schema 只保留 volatile 字段
 * （`volatileForm`）。所以「插件页拨开关」这条路上，非 volatile 的开关既写不进去、
 * 也读不到值（客户端一直显示「开」）。改成 volatile 后：开关值随配置下发、写一次就生效、
 * 这一行不重挂，三个宿主功能改在**每次调用时**读开关（见 config-flag.js），客户端
 * 半边（src/client.shell.js → lib/client.js）订阅同一条 store 就地挂 / 卸。
 */
import z from '@deepseek-ai/schemastery'
import { DEFAULT_EXCLUDE, installFileFilter } from './features/file-filter.js'
import { installBookmarks } from './features/bookmarks.js'
import { installSessionDelete } from './features/session-delete.js'

/** 三个宿主功能都要 HTTP 载体：前两个挂路由，file-filter 还要拦一条路由。 */
export const inject = ['webServer']

export const Config = z.object({
	exclude: z
		.array(z.string())
		.default(DEFAULT_EXCLUDE)
		.description('要隐藏的文件/目录（gitignore 风格，相对会话工作区根）；空表 = 不过滤。')
		.volatile(),
	fileFilter: z
		.boolean()
		.default(true)
		.description('按上面的排除表过滤 @ 补全与右侧栏「文件」树。')
		.volatile(),
	bookmarks: z
		.boolean()
		.default(true)
		.description('右侧栏「书签」标签页（列表存在 DSH 主目录的 browser-bookmarks.json）。')
		.volatile(),
	sessionDelete: z
		.boolean()
		.default(true)
		.description('会话行（含已归档会话）的删除按钮。')
		.volatile(),
	sidebarSwap: z
		.boolean()
		.default(true)
		.description('左右两栏对调（界面在「设置 → 通用」里，开关状态记在本机浏览器）。')
		.volatile(),
	workspaceReveal: z
		.boolean()
		.default(true)
		.description('工作区行「...」菜单里的「在文件管理器中打开」：宿主在桌面文件管理器里定位该目录。')
		.volatile(),
})

/**
 * 插件入口：三个宿主功能都装上，开关在每次调用时读（见 config-flag.js）。
 *
 * 不再按开关决定「装不装」：volatile 字段的写入不会重挂这一行，所以 apply 只跑一次；
 * 装上的路由与包装器自己判断当前开关，关掉即等于不生效。
 * @param ctx - 插件上下文，已注入 webServer。
 * @param config - Loader 校验后的行配置。
 */
export function apply(ctx, config) {
	installFileFilter(ctx, config)
	installBookmarks(ctx, config)
	installSessionDelete(ctx, config)
}

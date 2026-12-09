/**
 * Reading one Config field, live.
 *
 * Every switch in this bundle is declared `.volatile()`: DSH 0.2.3's settings
 * write path (`dsh-settings` `SettingsForms.write`) only accepts volatile paths
 * — a non-volatile field is refused with `Config field "x" is not volatile`, and
 * the served form schema carries volatile fields alone. A volatile field arrives
 * at `apply` as a live reference (`config.x.get()`), so a switch that is read at
 * call time follows the plugin page without remounting the row.
 */

/**
 * Resolve one field value: a volatile reference answers `get()`, a plain value passes through.
 * @param value - the Config field as delivered to `apply`.
 * @returns the current plain value.
 */
export const readValue = (value) => (value !== null && typeof value === 'object' && typeof value.get === 'function'
	? value.get()
	: value)

/**
 * Whether a boolean switch is on. A missing or unresolved value reads as on, matching
 * every default in this bundle and the behavior before the switches were volatile.
 * @param value - the switch field.
 * @returns true when the feature should act.
 */
export const featureOn = (value) => {
	const read = readValue(value)
	return typeof read === 'boolean' ? read : true
}

/**
 * Bind one live switch: the returned function re-reads the field on every call, so a
 * toggle on the plugin page takes effect immediately.
 * @param config - the row Config delivered to `apply`.
 * @param key - field name.
 * @returns a predicate for the current value.
 */
export const flagOf = (config, key) => () => featureOn(config?.[key])

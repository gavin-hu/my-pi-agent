/**
 * Process-wide named state that survives the isolated module caches Pi loads each
 * extension into.
 *
 * A module-level variable is one copy per cache, so two entries reading a shared
 * fact would disagree. A keyed slot on `globalThis` is the one place every copy
 * can meet, and this helper keeps that lookup typed and in one place rather than
 * repeating the cast wherever a surface or record module needs a shared value.
 *
 * `key` is a global symbol key, so two callers asking for the same name reach the
 * same value. The factory runs once per process, on the first ask.
 */

/** Return the process-wide value filed under `key`, creating it once. */
export function processSlot<T>(key: string, create: () => T): T {
	const symbol = Symbol.for(key);
	const host = globalThis as unknown as Record<symbol, T | undefined>;
	const existing = host[symbol];
	if (existing !== undefined) return existing;
	const created = create();
	host[symbol] = created;
	return created;
}

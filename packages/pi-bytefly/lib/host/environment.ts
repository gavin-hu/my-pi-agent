/**
 * The process environment as a session reads it: the enablement switch, the offline flag, and the
 * scoped env overlay a child start uses.
 *
 * Pi loads each extension with an isolated module cache, so these are the variable names and the
 * one rule for reading each. Worktree bindings and effective cwd live in `worktree.ts`; the session
 * identity the worktree reads key by lives in `session-context.ts`.
 */

/**
 * Overlay environment variables for one synchronous call and restore them before returning.
 *
 * Host exec seams without an env option use this around the call that starts the child: the child
 * copies the environment at spawn, so the overlay must not span an await. A callback that awaits
 * would leave the overlay visible to sibling work; keep the wrapper around the synchronous start.
 */
export function withProcessEnv<T>(overlay: Readonly<Record<string, string>>, run: () => T): T {
	const saved: Array<[string, string | undefined]> = [];
	try {
		for (const [key, value] of Object.entries(overlay)) {
			saved.push([key, process.env[key]]);
			process.env[key] = value;
		}
		return run();
	} finally {
		for (const [key, value] of saved) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

/**
 * Env var listing extension names to skip. Entries are separated by commas
 * and/or whitespace. Unset or empty means every extension loads.
 */
export const ENV_DISABLED_EXTENSIONS = "PI_DISABLED_EXTENSIONS";

/** Env var that turns off Pi's automatic network activity, including our own. */
const ENV_OFFLINE = "PI_OFFLINE";

/** Env var a child session inherits the parent's capability profile through. */
export const ENV_CAPABILITY_PROFILE = "PI_CAPABILITY_PROFILE";

/** What the environment says about one extension this session. */
type ExtensionEnablement = "on" | "disabled";

/** The names in an extension-list variable, lowercased; empty when it is unset. */
function listedExtensions(variable: string): Set<string> {
	const raw = process.env[variable];
	if (!raw) return new Set();
	return new Set(
		raw
			.split(/[\s,]+/)
			.map((entry) => entry.trim().toLowerCase())
			.filter(Boolean),
	);
}

/**
 * How this session treats `name`: `disabled` when `PI_DISABLED_EXTENSIONS`
 * names it, and `on` otherwise.
 */
function extensionEnablement(name: string): ExtensionEnablement {
	return listedExtensions(ENV_DISABLED_EXTENSIONS).has(name.toLowerCase()) ? "disabled" : "on";
}

/** Whether `name` loads this session, i.e. {@link extensionEnablement} says `on`. */
export function isExtensionEnabled(name: string): boolean {
	return extensionEnablement(name) === "on";
}

/**
 * Whether one area of a merged entry may run.
 *
 * `git` holds three surfaces a person used to switch separately — the tool, the checkout and the undo —
 * so the switch keeps meaning what it meant: naming `worktree` in `PI_DISABLED_EXTENSIONS` removes the
 * checkout and leaves the tool. An area runs only when its entry is enabled and the name it answered
 * to before the merge is not disabled.
 */
export function isExtensionAreaEnabled(area: string, entry: string): boolean {
	return isExtensionEnabled(entry) && isExtensionEnabled(area);
}

/**
 * Whether `PI_OFFLINE` is on, read the way Pi reads it: `1`, `true`, or `yes`
 * (case-insensitive). Any other value, including empty, is off.
 */
export function isOffline(): boolean {
	const raw = process.env[ENV_OFFLINE]?.trim().toLowerCase();
	return raw === "1" || raw === "true" || raw === "yes";
}

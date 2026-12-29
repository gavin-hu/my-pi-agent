/**
 * Package-default appearance: a session with no explicit theme in Pi's settings gets bytefly's
 * default palette without writing the setting. An explicit theme in either settings file wins.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { applyHostTheme } from "@gavin-hu/pi-bytefly/lib/host/capabilities.ts";
import { explicitPiSettings } from "./settings/pi-settings.ts";

/** The shipped palette used when the reader has stated no theme. */
export const DEFAULT_BYTEFLY_THEME = "bytefly-warm";

/** Host seams for appearance tests: the agent directory explicit settings are read from. */
export interface AppearanceDeps {
	readonly agentDir?: string;
	/** Test seam: the default theme name. */
	readonly defaultTheme?: string;
}

/** Register the default theme application. It writes no settings file and runs only in the TUI. */
export function registerAppearance(pi: ExtensionAPI, deps: AppearanceDeps = {}): void {
	const apply = (ctx: ExtensionContext): void => {
		if (ctx.mode !== "tui") return;
		const explicit = explicitPiSettings(ctx.cwd, deps.agentDir === undefined ? {} : { agentDir: deps.agentDir });
		if (explicit.theme) return;
		const result = applyHostTheme(ctx.ui, deps.defaultTheme ?? DEFAULT_BYTEFLY_THEME);
		if (result !== undefined && result.success === false) {
			// A host that does not know the palette keeps its current theme rather than failing the session.
		}
	};
	pi.on("session_start", (_event, ctx) => apply(ctx));
	pi.on("session_tree", (_event, ctx) => apply(ctx));
}

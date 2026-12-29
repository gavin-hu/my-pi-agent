/**
 * The header surface: installs bytefly's custom header on interactive sessions by default and
 * restores Pi's built-in header on shutdown. An explicit `quietStartup` in either Pi settings
 * file wins: only `true` installs the bytefly header, while `false` and `"header"` leave Pi's own
 * header in charge. `pi config` remains the way to turn all of bytefly's chrome off. The header is
 * installed only in interactive (`tui`) sessions; every other mode leaves Pi's built-in header in
 * place, which does not exist there.
 *
 * The update check resolves after this install, so the header reads the newest
 * known version through `UpdateSource` and `refresh()` re-applies the last
 * context's header once one arrives. That is the only reason the header is ever
 * installed twice.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isAppleTerminalSession } from "@earendil-works/pi-tui";
import { hostSettings } from "@gavin-hu/pi-bytefly/lib/host/capabilities.ts";
import { explicitPiSettings } from "../settings/pi-settings.ts";
import { DEFAULT_HOST_PAD } from "../pad.ts";
import { createUpdateState, type UpdateSource } from "../update/state.ts";
import { createHeader, type HeaderView } from "./component.ts";
import { HEADER_CONFIG } from "./config.ts";

/** Host seams for tests: the agent directory explicit settings are read from. */
export interface HeaderDeps {
	readonly agentDir?: string;
}

/** The installed header, and the way to re-install it after a change. */
export interface HeaderHandle {
	/** Re-apply the last session's header, picking up the current update marker. */
	refresh(): void;
}

/**
 * Register the install/restore lifecycle for the custom header.
 *
 * `updates` is the store the package-update check writes and `piUpdates` the one
 * Pi's own release notice writes, so either marker appears when a newer version
 * is known. A test that does not exercise a marker may omit its store.
 */
export function registerHeader(
	pi: ExtensionAPI,
	updates: UpdateSource = createUpdateState(),
	piUpdates?: UpdateSource,
	deps: HeaderDeps = {},
): HeaderHandle {
	// Half blocks misalign in Apple Terminal, so the mark falls back to a wordmark
	// there, mirroring Pi's own built-in header.
	const halfBlocks = !isAppleTerminalSession();
	let last: ExtensionContext | undefined;

	const apply = (ctx: ExtensionContext): void => {
		last = ctx;
		if (ctx.mode !== "tui") return;
		// The bytefly header is the package default when neither settings file names
		// `quietStartup`. An explicit value wins: only `true` (bytefly's startup screen)
		// installs it; `false` or `"header"` leaves Pi's own header in charge.
		const explicit = explicitPiSettings(ctx.cwd, deps.agentDir === undefined ? {} : { agentDir: deps.agentDir });
		const settings = hostSettings(pi);
		const quiet = settings.quietStartup;
		const wanted = explicit.quietStartup ? quiet === true : true;
		if (!wanted) {
			ctx.ui.setHeader(undefined);
			return;
		}
		// The nameplate sits on the transcript margin, which is Pi's output pad — the
		// value the tool frame and the notice inset by. An older host without
		// `getSettings` keeps the default margin.
		const pad = settings.outputPad ?? DEFAULT_HOST_PAD;
		const view = (rows: number | undefined): HeaderView => ({
			showVersion: HEADER_CONFIG.showVersion,
			halfBlocks,
			pad,
			latest: updates.latest(),
			piLatest: piUpdates?.latest(),
			rows,
		});
		ctx.ui.setHeader(createHeader(() => ctx.ui.theme, view));
	};

	pi.on("session_start", (_event, ctx) => apply(ctx));
	pi.on("session_tree", (_event, ctx) => apply(ctx));
	pi.on("session_shutdown", (_event, ctx) => {
		last = undefined;
		if (ctx.mode !== "tui") return;
		ctx.ui.setHeader(undefined);
	});

	return {
		refresh() {
			if (last) apply(last);
		},
	};
}

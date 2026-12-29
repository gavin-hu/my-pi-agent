/**
 * bytefly — the package's terminal chrome, organized by screen zone and
 * capability. Zones: `header/` (the themed startup mark and version), `footer/`
 * (the two-line, width-adaptive status bar with its price calculation), `project/`
 * (the derived project readiness notice, hidden context and activation tool),
 * `transcript/` (`message/` the user-message nameplate, `notice/` the shared
 * transcript notice renderer, `block/` the unified tool-block frame, `separator/`
 * the transcript turn rule), `composer/` (`working/` the live run line on the
 * composer's top border, `mode/` the editor's Shift+Tab plan-mode toggle and its
 * border), and `panel/` (the `/bytefly` settings center). Capabilities: `settings/`
 * (the preference catalogue, rules, runtime, store, pending list, scope record,
 * and shipped-theme names), `notify/` (OS notifications for unattended runs), and
 * `update/` (Pi's package list, the host suppression, and the header marker).
 *
 * The header, footer, turn rule, and working line are installed
 * only in interactive (`tui`) sessions, and are always on; the user-message
 * marker, notice, and tool blocks register at load and take effect wherever a
 * transcript renders. `pi config` turns bytefly's chrome off. The panel works
 * in every mode, and notify works wherever the environment can deliver it. The
 * footer is priced in USD from Pi's recorded cost by default and from
 * `bytefly.json` otherwise (CNY opts into the published yuan rates), the same
 * file whose `notify` section configures notifications.
 *
 * Load with:  pi --extension ./extensions/bytefly
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { hostTornDown } from "@gavin-hu/pi-bytefly/lib/host/capabilities.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { type Defer, defaultDefer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { registerToolBlocks } from "./transcript/block/register.ts";
import { registerChrome } from "./chrome.ts";
import { registerFooter } from "./footer/register.ts";
import { registerHeader } from "./header/register.ts";
import { registerUserMessage } from "./transcript/message/register.ts";
import { registerNotice } from "./transcript/notice/register.ts";
import { type NotifyDeps, registerNotify } from "./notify/register.ts";
import { createPadStore } from "./pad.ts";
import { registerPanel } from "./panel/commands.ts";
import { registerTurnSeparator } from "./transcript/separator/register.ts";
import { registerPiRelease, type ReleaseDeps } from "./update/release.ts";
import { registerUpdate, type UpdateDeps } from "./update/register.ts";
import { createUpdateState } from "./update/state.ts";
import { registerWorkingTimer } from "./composer/working/register.ts";
import { registerAppearance, type AppearanceDeps } from "./appearance.ts";
import { registerProjectReadiness, type ProjectReadinessDeps } from "./project/readiness.ts";

/** Host seams, injected by tests. */
export interface ByteflyDeps {
	/** Seams for the notify capability. */
	notify?: NotifyDeps;
	/** Seams for the package-update surface. */
	update?: UpdateDeps;
	/** Seams for Pi's own release notice. */
	release?: ReleaseDeps;
	/** Seam for the mode editor's load, so a test can hold or fail it. */
	mode?: { load?: () => Promise<typeof import("./composer/mode/editor.ts")> };
	/** Seam for the check-phase task that re-seats the editor after host teardown. */
	defer?: Defer;
	/** Seam for project readiness's agent directory. */
	projectReadiness?: ProjectReadinessDeps;
	/** Seam for the package-default appearance and explicit-settings reads. */
	appearance?: AppearanceDeps;
}

/**
 * How many rows the footer bar occupies — the one number a consumer outside bytefly needs.
 *
 * The dock prices a screen from the rows left under the bar, measured in a real terminal, so the
 * count is a surface rather than a render detail: through this entry it is one export away from
 * the extension Pi loads, and a bar that grows a row says so here rather than in a private module
 * a consumer reaches into.
 */
export { FOOTER_ROWS } from "./footer/render/lines.ts";

/** Register every bytefly surface; the factory only registers. */
export default function bytefly(pi: ExtensionAPI, deps: ByteflyDeps = {}): void {
	if (!isExtensionEnabled("bytefly")) return;

	// One store per load: the update check writes this package's new version and
	// the header reads it, so the marker and every re-install agree. Pi's own
	// release notice writes the second store the same way.
	const updates = createUpdateState();
	const piUpdates = createUpdateState();
	const header = registerHeader(pi, updates, piUpdates, deps.appearance);
	registerAppearance(pi, deps.appearance);
	registerProjectReadiness(pi, deps.projectReadiness);
	// Notify first, so the footer's unpriced-models notice can raise one OS
	// notification through the same capability the triggers use instead of a second
	// dispatch path.
	const notifications = registerNotify(pi, deps.notify);
	registerFooter(pi, { notify: notifications.notify });
	registerUserMessage(pi);
	// One store per load: the tool frame and the notice record Pi's output pad and
	// the turn separator reads it, so bytefly's transcript blocks share one margin.
	const pad = createPadStore();
	// The rail glyph is read from `bytefly.json` at session start; the tool results
	// and the notice read it through this one store.
	const rail = registerChrome(pi);
	registerNotice(pi, pad, rail);
	registerToolBlocks(pi, pad, rail);
	registerTurnSeparator(pi, pad);
	registerWorkingTimer(pi);
	// The update surface paints the header marker and posts the session notice; the
	// panel below only opens the settings center.
	registerUpdate(pi, updates, { ...deps.update, onUpdate: () => header.refresh() });
	// Pi's own release notice is the second source of a header marker, so it shares
	// the one repaint hook rather than installing a header of its own.
	registerPiRelease(pi, piUpdates, { ...deps.release, onUpdate: () => header.refresh() });
	registerPanel(pi);
	// Shift+Tab is a chord Pi reserves for the thinking cycle, so the mode key is
	// an editor rather than a shortcut. The module starts loading with the extension,
	// before Pi paints the frame it installs into: a cold import awaited in the
	// session handler puts the editor a frame behind the footer. A replacement session
	// gets a fresh extension instance, so its first install awaits the same cached import;
	// the outgoing instance re-seats its editor across that gap until the new one attaches.
	// Every install still installs nothing unless `plan` is loaded, so a session without it
	// keeps Pi's key.
	const loadModeEditor = deps.mode?.load ?? (() => import("./composer/mode/editor.ts"));
	const modeEditor = loadModeEditor();
	// A load that rejects before any session awaits it must not surface as an
	// unhandled rejection; each install still awaits the same settled rejection.
	modeEditor.catch(() => undefined);
	const defer = deps.defer ?? defaultDefer;
	/**
	 * Whether the host has finished tearing down this session and invalidated the old
	 * extension context. `session.dispose()` is synchronous and runs right after the UI
	 * reset, so the call that throws marks the first safe turn to re-seat the editor.
	 */
	const tornDown = (): boolean => hostTornDown(pi);
	let loadedMode: typeof import("./composer/mode/editor.ts") | undefined;
	let modeHost: import("./composer/mode/editor.ts").ModeEditorHost | undefined;
	let modeHandle: import("./composer/mode/editor.ts").ModeKeyHandle | undefined;
	let cancelReseat: (() => void) | undefined;
	let modeEpoch = 0;
	const attachNow = (mod: typeof import("./composer/mode/editor.ts"), ctx: ExtensionContext, epoch: number): void => {
		if (epoch !== modeEpoch || ctx.mode !== "tui") return;
		modeHost ??= mod.createModeEditorHost(pi, ctx);
		const handle = mod.attachModeKey(pi, ctx, modeHost);
		if (handle) modeHandle = handle;
	};
	const installModeKey = (ctx: ExtensionContext): void | Promise<void> => {
		const epoch = ++modeEpoch;
		cancelReseat?.();
		cancelReseat = undefined;
		const previous = modeHandle;
		modeHandle = undefined;
		previous?.release();
		if (ctx.mode !== "tui") return;
		if (loadedMode) {
			attachNow(loadedMode, ctx, epoch);
			return;
		}
		return modeEditor.then((mod) => {
			loadedMode = mod;
			// A shutdown or a newer session may land while the module loads; the stale
			// reply must not install an editor nothing will release.
			attachNow(mod, ctx, epoch);
		});
	};
	pi.on("session_start", (_event, ctx) => installModeKey(ctx));
	pi.on("session_tree", (_event, ctx) => installModeKey(ctx));
	pi.on("session_shutdown", (event, ctx) => {
		const epoch = ++modeEpoch;
		cancelReseat?.();
		cancelReseat = undefined;
		const current = modeHandle;
		modeHandle = undefined;
		if (!current) return;
		const ui = ctx.mode === "tui" ? ctx.ui : undefined;
		modeHost?.clear();
		const replacement = event.reason === "new" || event.reason === "resume" || event.reason === "fork";
		if (ui && replacement && loadedMode) {
			// The host resets the editor and invalidates this context in one synchronous
			// step; the check-phase pump waits for that step and re-seats before Pi's next
			// frame, so its default editor never paints its thinking ink on the composer.
			cancelReseat = loadedMode.reseatModeKey(ui, current.factory, () => epoch === modeEpoch, tornDown, defer);
		}
		current.release();
	});
}

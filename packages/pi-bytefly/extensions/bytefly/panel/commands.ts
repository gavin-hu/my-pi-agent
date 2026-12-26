/**
 * The `/bytefly` surface: one command, `/bytefly [settings] [update] [upgrade] [prices]`.
 *
 * Without a section word it opens the settings screen: the dock in `tui`, the grouped
 * settings listing elsewhere. `update` re-runs the published-version check and reports
 * what it found, which is the one place a request is made on demand; `upgrade` asks
 * Pi's own package manager to install what that check found, behind a confirmation,
 * so the two verbs stay one job each — ask, and act. `prices` answers a question about
 * this session's totals. The update handle is injected by the composition root, so the
 * screen keeps reading one state and the command paints the marker it finds.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import pkg from "../../../package.json";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { updateOutcomeText } from "../update/format.ts";
import type { UpdateHandle } from "../update/register.ts";
import { usageRecords } from "../footer/collect/entries.ts";
import { loadByteflyConfig } from "../footer/price/config.ts";
import { createPricer } from "../footer/price/price.ts";
import type { SettingsRuntime, SettingsRuntimeDeps } from "../settings/runtime.ts";
import type { SettingsStore, WriteScope } from "../settings/store.ts";
import { loadDock } from "../footer/register.ts";

/**
 * What `/bytefly` reads once it opens, imported on demand rather than at registration.
 * The listing, its prices, and the theme names are this command's alone, and a start
 * pays every static import of every entry.
 */
type PanelKit = typeof import("./kit.ts");

/** The panel's listing helpers, loaded the first time `/bytefly` opens a surface. */
const panelKit = lazy<PanelKit>(() => import("./kit.ts"));

/**
 * The kit, remembered for the process once it loads. A rejected load is not kept, so a
 * transient failure costs one command and the next one tries again — the `lazy` contract.
 */
function loadPanelKit(): Promise<PanelKit> {
	return panelKit.get();
}

/** Host seams for the panel command, injected by tests and the composition root. */
export interface PanelCommandDeps {
	/** The update handle `registerUpdate` returns, for `/bytefly update`. */
	update: UpdateHandle;
	/** The Settings runtime seam. */
	settings?: (deps: SettingsRuntimeDeps) => SettingsRuntime;
}

/** The values a bare `/bytefly <tab>` offers, in screen order. */
const FIRST_TOKENS = ["prices", "settings", "update", "upgrade"] as const;

/**
 * Argument completions. The host replaces the whole argument text with the
 * returned `value`, so a bare token returns the full word plus a space.
 */
function completions(prefix: string): Array<{ value: string; label: string }> | null {
	const [first = "", second, ...rest] = prefix.trimStart().split(/\s+/);
	if (rest.length > 0 || second !== undefined) return null;
	const options = FIRST_TOKENS.filter((option) => option.startsWith(first));
	return options.length > 0 ? options.map((option) => ({ value: `${option} `, label: option })) : null;
}

/** Which bytefly surface the arguments select. */
type PanelMode = "screen" | "update" | "upgrade" | "prices";

/** `/bytefly [settings|update|upgrade|prices]`, parsed. */
interface PanelArgs {
	mode: PanelMode;
	/** Trailing words the command does not accept, named in the warning. */
	extra?: string;
}

/** Parse `/bytefly [settings|update|upgrade|prices]`; anything else is reported as an unknown argument. */
function parseArgs(args: string): PanelArgs {
	const parts = args.trim().split(/\s+/).filter(Boolean);
	const [first, ...rest] = parts;
	const extra = rest.length > 0 ? rest.join(" ") : undefined;
	if (first === undefined || first === "settings")
		return extra === undefined ? { mode: "screen" } : { mode: "screen", extra };
	if (first === "update" || first === "upgrade" || first === "prices") {
		return extra === undefined ? { mode: first } : { mode: first, extra };
	}
	return { mode: "screen", extra: parts.join(" ") };
}

/**
 * Theme names the row offers: the host's resolved list, narrowed to this
 * package's own palettes. The list is empty outside the TUI (RPC, print, JSON),
 * where the row still shows the stored value.
 */
async function settingsThemeNames(ctx: ExtensionCommandContext): Promise<string[]> {
	try {
		const { shippedThemeNames } = await loadPanelKit();
		return shippedThemeNames(ctx.ui.getAllThemes());
	} catch {
		return [];
	}
}

/** The state one `/bytefly` invocation carries into the branch that answers it. */
interface PanelRun {
	pi: ExtensionAPI;
	deps: PanelCommandDeps;
	ctx: ExtensionCommandContext;
	cwd: string;
	agentDir: string;
	trusted: boolean;
	themes: string[];
	/** Where the project document lives: the repository's checkout, resolved before the screen. */
	settingsRoot: string;
	/** The scope the last invocation left, when the agent dir has a record of one. */
	remembered: WriteScope | undefined;
	mode: PanelMode;
}

/** The mounted panel, so a notice before the screen exists still reaches the transcript. */
interface PanelHolder {
	current: InstanceType<typeof import("./tui.ts").PanelComponent> | undefined;
}

/** `/bytefly prices`: one question about the transcript, no resolution. */
async function pricesAnswer(ctx: ExtensionCommandContext, cwd: string): Promise<void> {
	const { pricesReport } = await loadPanelKit();
	const config = loadByteflyConfig(cwd);
	const active = ctx.model ? { provider: ctx.model.provider, model: ctx.model.id } : undefined;
	const scanned = usageRecords(ctx.sessionManager.getEntries(), active);
	ctx.ui.notify(pricesReport(createPricer(config)(scanned.records), config.currency).join("\n"), "info");
}

/** `/bytefly update` and `/bytefly upgrade`: the check, and the install it offers. */
async function updateAnswer(
	deps: PanelCommandDeps,
	mode: "update" | "upgrade",
	ctx: ExtensionCommandContext,
): Promise<void> {
	if (mode === "update") {
		const outcome = await deps.update.recheck();
		const { text, severity } = updateOutcomeText(outcome, pkg.version);
		ctx.ui.notify(text, severity);
		return;
	}
	const confirmed = await ctx.ui.confirm(
		"Update packages?",
		`Run Pi's package manager for every configured package, then reload to use it.`,
	);
	if (!confirmed) {
		ctx.ui.notify("bytefly: update cancelled.", "info");
		return;
	}
	const outcome = await deps.update.apply();
	const { text, severity } = updateOutcomeText(outcome, pkg.version);
	ctx.ui.notify(text, severity);
}

/** Settings outside `tui`: the grouped listing in the scope the screen opens on. */
async function settingsText(
	run: PanelRun,
	makeSettings: NonNullable<PanelCommandDeps["settings"]>,
	createAppStore: (cwd: string, agentDir: string) => SettingsStore,
	surfaceNotice: (message: string, kind?: "warning" | "error") => void,
): Promise<void> {
	const { formatSettingsListing } = await loadPanelKit();
	const settings = makeSettings({
		store: createAppStore(run.cwd, run.agentDir),
		cwd: run.cwd,
		agentDir: run.agentDir,
		settingsRoot: run.settingsRoot,
		trusted: run.trusted,
		themes: run.themes,
		remembered: run.remembered,
		onError: (message) => surfaceNotice(message, "warning"),
	});
	const scope = settings.scope();
	run.ctx.ui.notify(formatSettingsListing(scope, settings.views(scope)), "info");
}

/** The TUI branch: mount the screen, then apply any pending write. */
async function mountPanel(
	run: PanelRun,
	state: {
		settings: SettingsRuntime;
		holder: PanelHolder;
	},
): Promise<void> {
	const { settings, holder } = state;
	const { ctx, agentDir, cwd, settingsRoot } = run;

	const { PanelComponent } = await import("./tui.ts");
	const { withRailsSuppressed } = await import("@gavin-hu/pi-bytefly/lib/host/rails.ts");
	// The slot, resolved where the screen is mounted: the bar owns this entry's one loader.
	const { dockSlot } = await loadDock();
	// The dock screen owns the editor slot; hide the rails for its lifetime.
	await withRailsSuppressed(run.pi, () =>
		ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
			// The settings runtime re-reads its snapshot after a write; without a
			// subscriber that repaint depends on every write chain's own callback.
			const unsubscribeSettings = settings.onChange(() => tui.requestRender());
			const component = new PanelComponent({
				settings,
				theme,
				agentDir,
				cwd,
				settingsRoot,
				viewportRows: () => dockSlot(tui.terminal?.rows),
				requestRender: () => tui.requestRender(),
				onClose: () => {
					// A late error falls back to the transcript, never a disposed screen.
					holder.current = undefined;
					unsubscribeSettings();
					done();
				},
			});
			holder.current = component;
			return component;
		}),
	);

	const { applyPending } = await loadPanelKit();
	const outcome = await applyPending({
		writes: settings.pending(),
		confirm: (question, body) => ctx.ui.confirm(question, body),
		// A refusal names the writes where the session can read them, rather than
		// leaving written-but-unnamed changes behind a closed screen.
		notify: (message) => ctx.ui.notify(message, "info"),
		markApplied: () => {
			settings.markApplied();
		},
	});
	if (outcome === "applied") await ctx.reload();
}

/** Register the single `/bytefly` command. */
export function registerPanel(pi: ExtensionAPI, deps: PanelCommandDeps): void {
	const handler = async (args: string, ctx: ExtensionCommandContext): Promise<void> => {
		const { mode, extra } = parseArgs(args);
		if (extra !== undefined) {
			ctx.ui.notify(
				`bytefly: unknown argument "${sanitizeLine(extra)}"; use /bytefly [settings|update|upgrade|prices]`,
				"warning",
			);
			return;
		}
		const cwd = ctx.cwd ?? process.cwd();
		// `/bytefly prices` answers one question about the session and resolves nothing: it
		// prices what the transcript already recorded and names what that left out. It runs
		// in every mode, because the footer that would carry the same fact exists only in
		// `tui`.
		if (mode === "prices") return pricesAnswer(ctx, cwd);
		const agentDir = getAgentDir();
		const trusted = ctx.isProjectTrusted();
		const themes = await settingsThemeNames(ctx);
		// The mounted screen owns its feedback: a refusal or a failed write belongs in
		// the frame, not appended to the transcript behind it. Before the screen
		// exists (the non-TUI settings path, a pre-mount failure) the transcript is
		// the only surface.
		const holder: PanelHolder = { current: undefined };
		const surfaceNotice = (message: string, kind: "warning" | "error" = "warning"): void => {
			if (holder.current) holder.current.notify(message);
			else ctx.ui.notify(message, kind);
		};
		const settingsNotice = (message: string): void => surfaceNotice(message, "warning");
		// What the last `/bytefly` in this agent dir left, and where this one records its own
		// flip. The record is the agent dir's, not the document the scope governs: see
		// `settings/scope.ts`. Loaded here rather than at registration, like the rest of the
		// panel's modules.
		const { readScope, writeScope } = await import("../settings/scope.ts");
		const remembered = readScope(agentDir);
		const run: PanelRun = {
			pi,
			deps,
			ctx,
			cwd,
			agentDir,
			trusted,
			themes,
			mode,
			settingsRoot: cwd,
			remembered,
		};

		// `/bytefly update` answers one question and resolves nothing; `upgrade` is the
		// same subject one verb further, behind a confirmation because it writes.
		if (mode === "update" || mode === "upgrade") return updateAnswer(deps, mode, ctx);

		// The project document is the repository's, not the tree the shell sits in: a worktree's
		// `.pi/bytefly.json` is not tracked, so a setting written there is one nothing reads. One
		// resolution, before the screen and before the listing.
		const { settingsRootFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
		run.settingsRoot = await settingsRootFor(pi, cwd);

		// Settings and its store are the command's, not registration's: the price, update,
		// and upgrade answers above resolve none of them.
		const makeSettings = deps.settings ?? (await import("../settings/runtime.ts")).createSettingsRuntime;
		const { createAppStore } = await import("../settings/store.ts");

		// Settings outside `tui` prints its grouped listing without resolving packages.
		if (ctx.mode !== "tui") {
			await settingsText(run, makeSettings, createAppStore, surfaceNotice);
			return;
		}

		let settings: SettingsRuntime;
		try {
			settings = makeSettings({
				store: createAppStore(cwd, agentDir),
				cwd,
				agentDir,
				settingsRoot: run.settingsRoot,
				trusted,
				themes,
				remembered,
				remember: (scope) => writeScope(agentDir, scope),
				onError: settingsNotice,
			});
		} catch (error) {
			ctx.ui.notify(`Could not open settings: ${error instanceof Error ? error.message : String(error)}`, "error");
			return;
		}

		await mountPanel(run, { settings, holder });
	};

	pi.registerCommand("bytefly", {
		description:
			"Open the bytefly settings center: /bytefly [settings] edits preferences; update, upgrade and prices answer the package and session questions",
		getArgumentCompletions: completions,
		handler,
	});
}

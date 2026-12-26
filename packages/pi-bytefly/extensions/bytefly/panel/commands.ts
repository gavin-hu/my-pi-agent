/**
 * The `/bytefly` surface: one command, `/bytefly [settings] [skills] [update] [upgrade] [extension]`.
 *
 * Without a section word it opens the extension screen: the dock in `tui`, the
 * grouped listing elsewhere. `settings` opens the Settings section, or prints
 * its grouped listing outside `tui` without resolving packages. `skills` opens
 * the Skills section and lists the resolved skills in text modes. `update`
 * re-runs the published-version check and reports what it found, which is the
 * one place a request is made on demand; `upgrade` asks Pi's own package manager
 * to install what that check found, behind a confirmation, so the two verbs stay
 * one job each — ask, and act. Discovery and the dirty-to-reload confirm live
 * here, and the update handle is injected by the composition root, so the screen
 * keeps reading one state and the command paints the marker it finds.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import pkg from "../../../package.json";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { updateOutcomeText } from "../update/format.ts";
import type { UpdateHandle } from "../update/register.ts";
import type { DiscoveryDeps } from "../resources/discovery.ts";
import type { PickerRuntime } from "../resources/runtime.ts";
import type { Discovery } from "../resources/types.ts";
import type { WriteScope } from "../settings/store.ts";
import { usageRecords } from "../footer/collect/entries.ts";
import { loadByteflyConfig } from "../footer/price/config.ts";
import { createPricer } from "../footer/price/price.ts";
import type { SettingsRuntime, SettingsRuntimeDeps } from "../settings/runtime.ts";
import type { SkillIndex } from "../resources/skills.ts";
import type { PanelSection } from "./types.ts";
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
	/** The picker's discovery seam. */
	discover?: (deps: DiscoveryDeps) => Promise<Discovery>;
	/** The Settings runtime seam. */
	settings?: (deps: SettingsRuntimeDeps) => SettingsRuntime;
	/** The skill-metadata seam; `loadSkillIndex` unless a test supplies one. */
	skills?: (paths: readonly string[], cwd: string, agentDir: string) => SkillIndex;
}

/**
 * Names `/bytefly <name>` accepts: the directory of any resource in either
 * discovery view. Reading both views keeps a project-only name valid before the
 * screen has switched to Project scope.
 */
async function selectableNames(discovery: Discovery): Promise<Set<string>> {
	const { extensionName } = await loadPanelKit();
	const names = new Set<string>();
	for (const item of [...discovery.extensions.global, ...discovery.extensions.effective]) {
		names.add(extensionName(item.path));
	}
	return names;
}

/** The values a bare `/bytefly <tab>` offers, in screen order. */
const FIRST_TOKENS = ["prices", "settings", "skills", "update", "upgrade"] as const;

/**
 * Argument completions. The host replaces the whole argument text with the
 * returned `value`, so a bare token returns the full word plus a space. The
 * section words take no name, and extension names are not offered: the set is
 * whatever Pi resolved, which is not known synchronously here.
 */
function completions(prefix: string): Array<{ value: string; label: string }> | null {
	const [first = "", second, ...rest] = prefix.trimStart().split(/\s+/);
	if (rest.length > 0 || second !== undefined) return null;
	const options = FIRST_TOKENS.filter((option) => option.startsWith(first));
	return options.length > 0 ? options.map((option) => ({ value: `${option} `, label: option })) : null;
}

/** Which bytefly surface the arguments select. */
type PanelMode = "screen" | "update" | "upgrade" | "prices";

/** `/bytefly [settings] [skills] [extension]`, parsed. */
interface PanelArgs {
	mode: PanelMode;
	/** The section the screen opens on. */
	section: PanelSection;
	/** The extension to narrow to, when one is named. */
	name?: string;
}

/** Parse `/bytefly [settings] [skills] [update] [extension]`; extra tokens are ignored. */
function parseArgs(args: string): PanelArgs {
	const parts = args.trim().split(/\s+/).filter(Boolean);
	const rest = parts;
	// `update` is already a refresh of the published version.
	if (rest[0] === "update") return { mode: "update", section: "extensions" };
	// `upgrade` is the same subject as `update`, one verb further: it installs what a
	// check found. Refusing to fold them into one word is what keeps a command that
	// writes behind a confirmation instead of behind an argument.
	if (rest[0] === "upgrade") return { mode: "upgrade", section: "extensions" };
	// `prices` answers a question about this session's totals, so it takes no name and
	// no refresh: it prices what the session holds, once, when asked.
	if (rest[0] === "prices") return { mode: "prices", section: "extensions" };
	if (rest[0] === "settings") return { mode: "screen", section: "settings", name: rest[1] };
	if (rest[0] === "skills") return { mode: "screen", section: "skills", name: rest[1] };
	return { mode: "screen", section: "extensions", name: rest[0] };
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
	/** The scope this invocation opens on: trust, then the agent dir's record, then the default. */
	opening: WriteScope;
	section: PanelSection;
	name: string | undefined;
	mode: PanelMode;
}

/** The mounted panel, so a notice before the screen exists still reaches the transcript. */
interface PanelHolder {
	current: InstanceType<typeof import("./tui.ts").PanelComponent> | undefined;
}

/** `/bytefly prices`: one question about the transcript, no discovery. */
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

/** Settings outside `tui`: the grouped listing without resolving packages, in the scope the screen opens on. */
async function settingsText(
	run: PanelRun,
	makeSettings: NonNullable<PanelCommandDeps["settings"]>,
	createSettingsStores: (cwd: string, agentDir: string, trusted: boolean) => Discovery["stores"],
	surfaceNotice: (message: string, kind?: "warning" | "error") => void,
): Promise<void> {
	const { formatSettingsListing } = await loadPanelKit();
	const stores = createSettingsStores(run.cwd, run.agentDir, run.trusted);
	const settings = makeSettings({
		stores,
		cwd: run.cwd,
		agentDir: run.agentDir,
		settingsRoot: run.settingsRoot,
		trusted: run.trusted,
		themes: run.themes,
		onError: (message) => surfaceNotice(message, "warning"),
	});
	// The screen opens on the scope this host left, when the project can honour it: one rule,
	// shared with the picker's own initial value, so a print run and the screen cannot disagree.
	const scope = run.opening;
	run.ctx.ui.notify(formatSettingsListing(scope, settings.views(scope)), "info");
}

/** Skills outside `tui`: the grouped listing from Pi's metadata, with no probe. */
async function skillsText(
	run: PanelRun,
	runtime: PickerRuntime,
	discovery: Discovery,
	loadSkills: (paths: readonly string[], cwd: string, agentDir: string) => SkillIndex,
	resolveSkillPaths: (discovery: Discovery) => string[],
): Promise<void> {
	const { buildSkillModel, formatListing, SKILL_NOUN } = await loadPanelKit();
	const index = loadSkills(resolveSkillPaths(discovery), run.cwd, run.agentDir);
	const model = buildSkillModel({ items: runtime.items("skills"), index, agentDir: run.agentDir });
	run.ctx.ui.notify(
		formatListing(model, runtime.scope(), { noun: SKILL_NOUN, emptyLabel: "No skills found." }),
		"info",
	);
}

/** Text modes: print the grouped listing, narrowed when the command named one. */
async function listingText(run: PanelRun, runtime: PickerRuntime): Promise<void> {
	const { buildPanelModel, formatListing } = await loadPanelKit();
	const model = buildPanelModel({
		items: runtime.items("extensions"),
		agentDir: run.agentDir,
		filter: run.name,
	});
	run.ctx.ui.notify(formatListing(model, runtime.scope()), "info");
}

/** The TUI branch: mount the screen, then apply any pending write. */
async function mountPanel(
	run: PanelRun,
	state: {
		runtime: PickerRuntime;
		settings: SettingsRuntime;
		discovery: Discovery;
		loadSkills: (paths: readonly string[], cwd: string, agentDir: string) => SkillIndex;
		resolveSkillPaths: (discovery: Discovery) => string[];
		holder: PanelHolder;
	},
): Promise<void> {
	const { runtime, settings, discovery, loadSkills, resolveSkillPaths, holder } = state;
	const { ctx, section, name, agentDir, cwd, settingsRoot } = run;

	const { PanelComponent } = await import("./tui.ts");
	const { installedExtensions } = await loadPanelKit();
	const { withRailsSuppressed } = await import("@gavin-hu/pi-bytefly/lib/host/rails.ts");
	// The slot, resolved where the screen is mounted: the bar owns this entry's one loader.
	const { dockSlot } = await loadDock();
	// The dock screen owns the editor slot; hide the rails for its lifetime.
	await withRailsSuppressed(run.pi, () =>
		ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
			const unsubscribe = runtime.onChange(() => tui.requestRender());
			// The settings runtime re-reads its snapshot after a write; without a
			// subscriber that repaint depends on every write chain's own callback.
			const unsubscribeSettings = settings.onChange(() => tui.requestRender());
			const component = new PanelComponent({
				runtime,
				settings,
				// Both views, so a facet configured in Project is installed at Global too.
				installed: installedExtensions([discovery.extensions.global, discovery.extensions.effective]),
				filter: section === "extensions" ? name : undefined,
				section,
				theme,
				agentDir,
				cwd,
				settingsRoot,
				viewportRows: () => dockSlot(tui.terminal?.rows),
				requestRender: () => tui.requestRender(),
				skills: () => loadSkills(resolveSkillPaths(discovery), cwd, agentDir),
				onClose: () => {
					// A late error falls back to the transcript, never a disposed screen.
					holder.current = undefined;
					unsubscribe();
					unsubscribeSettings();
					done();
				},
			});
			holder.current = component;
			component.prime();
			return component;
		}),
	);

	const { applyPending } = await loadPanelKit();
	const outcome = await applyPending({
		writes: [...runtime.pending(), ...settings.pending()],
		confirm: (question, body) => ctx.ui.confirm(question, body),
		// A refusal names the writes where the session can read them, rather than
		// leaving written-but-unnamed changes behind a closed screen.
		notify: (message) => ctx.ui.notify(message, "info"),
		markApplied: () => {
			runtime.markApplied();
			settings.markApplied();
		},
	});
	if (outcome === "applied") await ctx.reload();
}

/** Register the single `/bytefly` command. */
export function registerPanel(pi: ExtensionAPI, deps: PanelCommandDeps): void {
	const handler = async (args: string, ctx: ExtensionCommandContext): Promise<void> => {
		const { mode, section, name } = parseArgs(args);
		// Only the Extensions section takes an extension argument; a stray word is a
		// typo, not a filter, so say so rather than ignoring it.
		if (section !== "extensions" && name !== undefined) {
			ctx.ui.notify(`bytefly: /bytefly ${section} takes no extension name (got "${sanitizeLine(name)}").`, "warning");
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
		const { openingScope } = await import("../resources/runtime.ts");
		const remembered = readScope(agentDir);
		const run: PanelRun = {
			pi,
			deps,
			ctx,
			cwd,
			agentDir,
			trusted,
			themes,
			section,
			name,
			mode,
			settingsRoot: cwd,
			opening: openingScope(remembered, trusted),
		};

		// `/bytefly update` answers one question and resolves nothing; `upgrade` is the
		// same subject one verb further, behind a confirmation because it writes.
		if (mode === "update" || mode === "upgrade") return updateAnswer(deps, mode, ctx);

		// The project document is the repository's, not the tree the shell sits in: a worktree's
		// `.pi/bytefly.json` is not tracked, so a setting written there is one nothing reads. One
		// resolution, before the screen and before the listing.
		const { settingsRootFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
		run.settingsRoot = await settingsRootFor(pi, cwd);

		// Settings, discovery, and the picker are the command's, not registration's: the
		// price, update, and upgrade answers above resolve none of them.
		const makeSettings = deps.settings ?? (await import("../settings/runtime.ts")).createSettingsRuntime;
		const { discoverResources } = await import("../resources/discovery.ts");
		const { createSettingsStores } = await import("../settings/store.ts");
		const discover = deps.discover ?? discoverResources;

		// Settings outside `tui` prints its grouped listing without resolving
		// packages or probing the doctor.
		if (section === "settings" && ctx.mode !== "tui") {
			await settingsText(run, makeSettings, createSettingsStores, surfaceNotice);
			return;
		}

		// A cold session pays package resolution and the settings reads inside discovery. The pause is
		// not announced here: a transcript line above the dock costs the screen one of its own rows —
		// the row its closing rule needs — so the panel says what it is doing in its hint row once it
		// has the keyboard.

		let discovery: Discovery;
		try {
			discovery = await discover({ cwd, agentDir, trusted });
		} catch (error) {
			ctx.ui.notify(`Could not list resources: ${error instanceof Error ? error.message : String(error)}`, "error");
			return;
		}

		const settings = makeSettings({
			stores: discovery.stores,
			cwd,
			agentDir,
			settingsRoot: run.settingsRoot,
			trusted: discovery.trusted,
			themes,
			onError: settingsNotice,
		});

		const { createPickerRuntime } = await import("../resources/runtime.ts");
		const runtime = createPickerRuntime({
			discovery,
			cwd,
			agentDir,
			remembered: run.opening,
			remember: (scope) => writeScope(agentDir, scope),
			onError: (message) => surfaceNotice(message, "error"),
		});

		// The name is checked before the probe: a typo should not pay for every
		// prerequisite check, and the set is available as soon as discovery is.
		if (name !== undefined && section === "extensions" && !(await selectableNames(discovery)).has(name)) {
			ctx.ui.notify(`bytefly: no extension named "${sanitizeLine(name)}"`, "warning");
			return;
		}

		const { loadSkillIndex, resolvedSkillPaths } = await import("../resources/skills.ts");
		const loadSkills = deps.skills ?? loadSkillIndex;

		// Skills outside `tui` print the same grouped listing, from the metadata Pi's
		// loader reads; there is no report to probe for and no package to resolve.
		if (section === "skills" && ctx.mode !== "tui") {
			await skillsText(run, runtime, discovery, loadSkills, resolvedSkillPaths);
			return;
		}

		// Text modes print the listing now. The dock screen derives it from the
		// picker's items on every render.
		if (ctx.mode !== "tui") {
			await listingText(run, runtime);
			return;
		}

		await mountPanel(run, {
			runtime,
			settings,
			discovery,
			loadSkills,
			resolveSkillPaths: resolvedSkillPaths,
			holder,
		});
	};

	pi.registerCommand("bytefly", {
		description:
			"Open the bytefly control center: /bytefly [extension] lists extensions, /bytefly skills lists skills, /bytefly settings opens settings",
		getArgumentCompletions: completions,
		handler,
	});
}

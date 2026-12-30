/**
 * The Settings section's catalogue and value arithmetic.
 *
 * A row is one preference: an app setting from Pi's `settings.json`, or a leaf
 * of a `bytefly.json` section. This module is pure — descriptors, a snapshot to
 * views, cycling, and validation — so the screen, the text listing, and the
 * runtime share one definition and the tests need no host.
 *
 * The catalogue is the shortlist a session changes, not the whole document: every
 * row is one a workflow differs on, and each states its own rule so a value the
 * screen accepts is a value the loader keeps. The catalogue order is the screen's
 * order: base rows first, then each loaded facet pack's contributed rows, and it
 * is capped by {@link MAX_SETTING_ROWS} over the assembled list — while a shorter
 * terminal scrolls the list rather than the frame. Everything else stays
 * `bytefly.json` — a table (`price.rates`), a schedule
 * (`price.peak`), and the tuning numbers and labels this screen deliberately does
 * not carry — documented in the loader modules and reachable from the JSON
 * pane of any row whose section is still on the list.
 *
 * Sections base owns through a normalizer show what their loader keeps. Other
 * rows — including every facet-contributed row — are read through their declared
 * validation rule, so base renders and validates them without importing another
 * extension's normalizer.
 */

import type {
	SettingOption,
	SettingRowContribution,
	SettingsContribution,
} from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { configSection, configValueAt } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { declaredLeaf, splitList, validateText } from "./rules.ts";
import {
	CURRENCY_DEFAULTS,
	DEFAULT_BYTEFLY_CONFIG,
	DEFAULT_CURRENCY,
	normalizeByteflyConfig,
} from "../footer/price/config.ts";
import type { CurrencyCode } from "../footer/price/types.ts";
import { DEFAULT_NOTIFY_CONFIG, normalizeNotifyConfig } from "../notify/config.ts";
import type { Settings, WriteScope } from "./store.ts";

/** Where the effective value came from. */
type SettingOrigin = "default" | "global" | "project" | "inherited";

/** The heading a row sits under. The screen draws one heading per group, in row order. */
export type SettingGroup = string;

/** Where a `bytefly.json` row lives: a section, and the path to its leaf. */
interface SettingConfig {
	section: string;
	path: readonly string[];
}

/** One `bytefly.json` leaf a row writes alongside its own. */
interface SettingLeaf {
	section: string;
	path: readonly string[];
	value: unknown;
}

/** The static definition of one preference. */
export interface SettingDescriptor extends SettingRowContribution {
	/** Curated values, in cycle order; empty for a text row. */
	options: readonly SettingOption[];
	/**
	 * Extra leaves written with this row's own, for a value that implies another.
	 * Kept on the row so the writer stays generic and the rule is stated once.
	 */
	also?: (raw: string) => readonly SettingLeaf[];
}

/** A row with the value read from one scope. */
export interface SettingView extends SettingDescriptor {
	/** The effective raw value; a bytefly row may hold a valid custom value. */
	value: string;
	/** The display label for {@link value}. */
	valueLabel: string;
	origin: SettingOrigin;
	/**
	 * This scope cannot write the row: it is `globalOnly` and the scope is Project.
	 * Project states the value, refuses the write, and draws the row to read rather
	 * than churn.
	 */
	readOnly: boolean;
	/** Whether both documents state the leaf, with different values, so a global edit is ignored. */
	shadow: boolean;
}

/** The two config documents and the personal settings a render reads. */
export interface SettingsSnapshot {
	app: Settings;
	global: Record<string, unknown>;
	project: Record<string, unknown>;
	/** Theme names the Theme row offers, narrowed to this package's palettes by the caller. */
	themes: readonly string[];
}

const ON_OFF: readonly SettingOption[] = [
	{ value: "false", label: "Off" },
	{ value: "true", label: "On" },
];

/**
 * How many rows the assembled catalogue may hold: base rows plus every facet's contributions.
 *
 * One number, held exactly in both directions at the full team-loaded surface, the way a named
 * module holds its height: a row added without one removed fails, and so does one removed without
 * the number following. Base alone holds fewer, and a facet's rows arrive only when that pack is
 * loaded.
 */
export const MAX_SETTING_ROWS = 15;

/**
 * The base catalogue, in screen order.
 *
 * Every scope lists every row: the screen is the catalogue, and hiding a
 * row from a scope is how a reader loses the way to reach it. The three rows under
 * General are personal-file choices — the two app rows in Pi's `settings.json`, and
 * Currency in `bytefly.json` — so `settings/runtime.ts` refuses a Project write to
 * them and the screen draws them disabled instead. The list is capped, and the cap
 * with its reason is stated where the screen's height is.
 */
export const BASE_SETTING_ROWS: readonly SettingDescriptor[] = [
	{
		id: "byteflyUi",
		group: "General",
		label: "Startup screen",
		description:
			"Show bytefly's header in place of Pi's own, so a session opens on the versions, the help keys, and the update marker.",
		source: "app",
		kind: "boolean",
		fallback: "false",
		json: "boolean",
		options: ON_OFF,
		globalOnly: true,
	},
	{
		id: "theme",
		group: "General",
		label: "Theme",
		description:
			"The palette every bytefly surface is drawn with; `system` follows Pi's own colors. Takes effect after reload.",
		source: "app",
		kind: "enum",
		fallback: "system",
		globalOnly: true,
		// The host supplies this package's theme names in the snapshot; the static list stays empty.
		options: [],
	},
	{
		id: "price.currency.code",
		group: "General",
		label: "Currency",
		description:
			"The currency the footer prices a session in. USD uses Pi's recorded dollars; CNY uses the published rates. Written to your personal `bytefly.json`.",
		source: "bytefly",
		kind: "enum",
		fallback: DEFAULT_CURRENCY.code,
		globalOnly: true,
		options: [
			{ value: "CNY", label: "CNY (¥)" },
			{ value: "USD", label: "USD ($)" },
		],
		config: { section: "price", path: ["currency", "code"] },
		// Choosing a currency also sets its default precision, so the screen and the
		// footer agree; the precision stays overridable in `bytefly.json` afterwards.
		also: (raw) => {
			const currency = CURRENCY_DEFAULTS[raw as CurrencyCode];
			return currency === undefined
				? []
				: [{ section: "price", path: ["currency", "decimals"], value: currency.decimals }];
		},
	},
	{
		id: "notify.enabled",
		group: "Notifications",
		label: "Desktop notifications",
		description: "The master switch for OS notifications; with it off, none of the three below is raised.",
		source: "bytefly",
		kind: "boolean",
		fallback: "false",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["enabled"] },
	},
	{
		id: "notify.turnFinished",
		group: "Notifications",
		label: "When a turn ends",
		description: "Raise a notification once the agent has finished a reply.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["turnFinished"] },
	},
	{
		id: "notify.needsInput",
		group: "Notifications",
		label: "When the agent needs you",
		description: "Raise a notification when a question or a permission prompt is waiting.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["needsInput"] },
	},
	{
		id: "notify.jobFinished",
		group: "Notifications",
		label: "When a job ends",
		description: "Raise a notification when a background job settles.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["jobFinished"] },
	},
	{
		id: "job.wakeOnFinish",
		group: "Session",
		label: "Resume after a job",
		description: "Wake the agent once a background job finishes, so it can read the output.",
		source: "bytefly",
		kind: "boolean",
		fallback: "false",
		json: "boolean",
		options: ON_OFF,
		config: { section: "job", path: ["wakeOnFinish"] },
	},
	{
		id: "capability.profile",
		group: "Session",
		label: "Capability profile",
		description:
			"Whether the effect guardrail runs: workspace runs ordinary work in the workspace — including inline code and scripts — plainly and asks about deletes without recoverability evidence, writes or deletes outside the workspace, egress, secrets, protected surfaces, destructive git, privilege and unclassifiable commands; off stops the gate. An effect guardrail, not a permission system or sandbox: project trust and auto mode do not bypass it, and a project value can only tighten.",
		source: "bytefly",
		kind: "enum",
		fallback: "workspace",
		options: [
			{ value: "workspace", label: "Workspace" },
			{ value: "off", label: "Off" },
		],
		config: { section: "capability", path: ["profile"] },
	},
	{
		id: "rewind.autoSnapshots",
		group: "Session",
		label: "Snapshot before a turn",
		description: "Keep one rewind point per prompt, so `/rewind` can take you back.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "rewind", path: ["autoSnapshots"] },
	},
];

/**
 * Assemble the catalogue: base rows followed by every loaded pack's contributed rows.
 *
 * A duplicated id or a catalogue over {@link MAX_SETTING_ROWS} is refused loudly rather than
 * silently dropping a row the screen would disappear.
 */
export function settingRows(contributions: readonly SettingsContribution[] = []): readonly SettingDescriptor[] {
	const rows: SettingDescriptor[] = [
		...BASE_SETTING_ROWS,
		...contributions.flatMap((contribution) =>
			contribution.rows.map((row) => ({ ...row, options: row.options ?? [] })),
		),
	];
	const ids = new Set<string>();
	for (const row of rows) {
		if (ids.has(row.id)) throw new Error(`Duplicate setting row ${row.id}.`);
		ids.add(row.id);
	}
	if (rows.length > MAX_SETTING_ROWS) {
		throw new Error(`Settings catalogue holds at most ${MAX_SETTING_ROWS} rows; got ${rows.length}.`);
	}
	return rows;
}

/** The one refusal for a Project write while the project is untrusted. */
export const UNTRUSTED_SETTINGS_NOTE = "Project is not trusted; settings can only be changed in Global scope.";

/**
 * Why a text row cannot store `raw`, or `undefined` when it can.
 *
 * A row that is not text is refused here rather than in the caller, so a programmatic `setValue`
 * gets the same reason the screen would show.
 */
export function textError(row: SettingDescriptor, raw: string): string | undefined {
	return validateText(row, raw);
}

/** The Theme row's values: `system` first, then the names the caller offers. */
function themeOptions(themes: readonly string[]): readonly SettingOption[] {
	const names = ["system", ...new Set(themes.filter((name) => name !== "" && name !== "system"))];
	return names.map((name) => ({ value: name, label: name }));
}

/** The display label for `raw`, or the raw value when it is a valid custom one. */
function labelFor(row: SettingDescriptor, raw: string): string {
	// A list reads as a list: the file joins it with a comma, a reader sees the entries apart.
	if (row.json === "list") {
		const entries = splitList(raw);
		// An empty list is a stated value, not a blank row.
		return entries.length === 0 ? (row.emptyLabel ?? "(none)") : entries.join(", ");
	}
	const option = row.options.find((entry) => entry.value === raw);
	if (option) return option.label;
	// A stored light/dark pair is Pi's automatic mode, not a missing theme.
	return row.id === "theme" && raw.includes("/") ? `${raw} (automatic)` : raw;
}

/** Read an app preference and where it came from. */
function appValue(snapshot: SettingsSnapshot, row: SettingDescriptor): { value: string; origin: SettingOrigin } {
	switch (row.id) {
		case "byteflyUi": {
			const quiet = snapshot.app.quietStartup;
			return { value: quiet === true ? "true" : row.fallback, origin: quiet === undefined ? "default" : "global" };
		}
		case "theme": {
			const theme = snapshot.app.theme;
			const set = typeof theme === "string" && theme !== "";
			return { value: set ? theme : row.fallback, origin: set ? "global" : "default" };
		}
		default:
			throw new Error(`Unknown app setting ${row.id}`);
	}
}

/** Whether a document states this row's leaf, so the origin is truthful. */
function statesConfig(config: SettingConfig, document: Record<string, unknown>): boolean {
	return configValueAt(document, [config.section, ...config.path]) !== undefined;
}

/** Where the effective value came from: the project file, the personal one, or nothing. */
function originFor(config: SettingConfig, snapshot: SettingsSnapshot, scope: WriteScope): SettingOrigin {
	if (scope === "project") {
		if (statesConfig(config, snapshot.project)) return "project";
		if (statesConfig(config, snapshot.global)) return "inherited";
		return "default";
	}
	return statesConfig(config, snapshot.global) ? "global" : "default";
}

/** Read one leaf of a `bytefly.json` section: project over global over defaults. */
type SectionReader = (
	globalRaw: Record<string, unknown> | undefined,
	projectRaw: Record<string, unknown> | undefined,
	path: readonly string[],
) => unknown;

/** The sections base owns through a normalizer, so the screen shows what their loader keeps. */
const SECTION_READERS: Partial<Record<string, SectionReader>> = {
	notify: (globalRaw, projectRaw, path) =>
		configValueAt(normalizeNotifyConfig(projectRaw, normalizeNotifyConfig(globalRaw, DEFAULT_NOTIFY_CONFIG)), path),
	price: (globalRaw, projectRaw, path) =>
		configValueAt(normalizeByteflyConfig(projectRaw, normalizeByteflyConfig(globalRaw, DEFAULT_BYTEFLY_CONFIG)), path),
};

/** Read a leaf whose section has no reader here; its descriptor's rule normalizes it. */
function rawLeaf(snapshot: SettingsSnapshot, config: SettingConfig, scope: WriteScope): unknown {
	const projectLeaf =
		scope === "project" ? configValueAt(configSection(snapshot.project, config.section), config.path) : undefined;
	return projectLeaf ?? configValueAt(configSection(snapshot.global, config.section), config.path);
}

/**
 * Whether the two documents state this row's leaf with different values. Two files that agree are
 * one fact written twice, and only a disagreement earns the second line: the case where the edit
 * the reader just made in Global is the one being ignored.
 */
function conflicts(config: SettingConfig | undefined, snapshot: SettingsSnapshot, scope: WriteScope): boolean {
	if (config === undefined || scope !== "project") return false;
	if (!statesConfig(config, snapshot.global) || !statesConfig(config, snapshot.project)) return false;
	const at = (document: Record<string, unknown>): unknown => configValueAt(document, [config.section, ...config.path]);
	return JSON.stringify(at(snapshot.global)) !== JSON.stringify(at(snapshot.project));
}

/** Read a `bytefly.json` preference: normalized where bytefly owns the section. */
function byteflyValue(
	snapshot: SettingsSnapshot,
	row: SettingDescriptor,
	scope: WriteScope,
): { value: string; origin: SettingOrigin } {
	const config = row.config;
	if (!config) throw new Error(`Setting ${row.id} has no config section`);
	const globalRaw = configSection(snapshot.global, config.section);
	const projectRaw = scope === "project" ? configSection(snapshot.project, config.section) : undefined;
	const reader = SECTION_READERS[config.section];
	const leaf = reader ? reader(globalRaw, projectRaw, config.path) : rawLeaf(snapshot, config, scope);
	return {
		// A normalizer is total, so its fallback only covers a future row whose
		// normalizer has no default yet. A descriptor-read leaf is normalized by
		// its own declared rule, so base never imports another pack's normalizer.
		value: reader ? (leaf === undefined ? row.fallback : String(leaf)) : declaredLeaf(row, leaf),
		origin: originFor(config, snapshot, scope),
	};
}

/** Build the rows for `scope` from a snapshot; base rows alone when no pack contributed. */
export function settingViews(
	snapshot: SettingsSnapshot,
	scope: WriteScope,
	rows: readonly SettingDescriptor[] = BASE_SETTING_ROWS,
): SettingView[] {
	return rows.map((row) => {
		const options = row.id === "theme" ? themeOptions(snapshot.themes) : row.options;
		const { value, origin } = row.source === "app" ? appValue(snapshot, row) : byteflyValue(snapshot, row, scope);
		const readOnly = row.globalOnly === true && scope !== "global";
		const view = { ...row, options, value, readOnly };
		const shadow = !readOnly && conflicts(row.config, snapshot, scope);
		return { ...view, valueLabel: labelFor(view, value), origin, shadow };
	});
}

/** The next curated value, wrapping; an uncurated value starts the cycle. */
export function nextValue(row: SettingDescriptor, current: string): SettingOption {
	// A text row has no cycle: the value it holds is the value it keeps.
	if (row.options.length === 0) return { value: current, label: current };
	const index = row.options.findIndex((option) => option.value === current);
	return row.options[(index + 1) % row.options.length] as SettingOption;
}

/** The JSON value a raw option stores, per the row's declared JSON type. */
export function storedValue(row: { readonly json?: "boolean" | "number" | "list" }, raw: string): unknown {
	switch (row.json) {
		case "boolean":
			return raw === "true";
		case "number":
			return Number(raw);
		case "list":
			return splitList(raw);
		default:
			return raw;
	}
}

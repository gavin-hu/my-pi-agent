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
 * order, and it is capped by {@link MAX_SETTING_ROWS} — `settings.test.ts` holds that
 * number exactly, so a new row has to displace one — while a shorter terminal scrolls
 * the list rather than the frame (`layout.test.ts` measures the height it stops
 * scrolling at). Everything else stays
 * `bytefly.json` — a table (`price.rates`), a schedule
 * (`price.peak`), and the tuning numbers and labels this screen deliberately does
 * not carry — documented in `docs/configuration.md` and reachable from the JSON
 * pane of any row whose section is still on the list.
 *
 * Two sections have a normalizer here, so the screen shows what the notifier and
 * the footer keep. The two owned by other extensions (`rewind`
 * and `job`) are read as the file states them, because importing their
 * normalizer would be one extension importing another's module; each such row
 * declares the loader's default, and `test/settings-coverage.test.ts` holds the
 * pair together.
 */

import { configSection, configValueAt } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import {
	DEFAULT_AUTHORITY,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WAIVER,
	DEFAULT_WIP,
	MAX_WIP,
	normalizeAuthority,
	normalizeTeamConfig,
	normalizeWaiver,
	normalizeWipConfig,
} from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { countRule, splitList, teammatesRule, type TextRule } from "./settings-rules.ts";
import {
	CURRENCY_DEFAULTS,
	DEFAULT_BYTEFLY_CONFIG,
	DEFAULT_CURRENCY,
	normalizeByteflyConfig,
} from "../footer/price/config.ts";
import type { CurrencyCode } from "../footer/price/types.ts";
import { DEFAULT_NOTIFY_CONFIG, normalizeNotifyConfig } from "../notify/config.ts";
import type { Settings, WriteScope } from "../picker/types.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

/** Where a preference is stored. */
type SettingSource = "app" | "bytefly";

/** The row control a preference uses. */
type SettingKind = "boolean" | "enum" | "text";

/** Where the effective value came from. */
type SettingOrigin = "default" | "global" | "project" | "inherited";

/**
 * The heading a row sits under. The screen draws one heading per group, so the catalogue
 * reads as five short lists: what a session is set up with, what it tells you about, what
 * it keeps, what its board holds, and who answers its pen.
 */
export type SettingGroup = "Setup" | "Notifications" | "Session" | "Board" | "Team";

/** One curated value a row can take. */
interface SettingOption {
	value: string;
	label: string;
}

/** The `bytefly.json` sections a row still reaches, in catalogue order. */
export const CONFIG_SECTIONS = ["notify", "price", "rewind", "job", "board", "pen", "team"] as const;

/** One of those sections. A closed set: a row folds in a section only if its name is here. */
export type ConfigSectionName = (typeof CONFIG_SECTIONS)[number];

/** Where a `bytefly.json` row lives: a section, and the path to its leaf. */
interface SettingConfig {
	section: ConfigSectionName;
	path: readonly string[];
}

/** One `bytefly.json` leaf a row writes alongside its own. */
interface SettingLeaf {
	section: ConfigSectionName;
	path: readonly string[];
	value: unknown;
}

/** The static definition of one preference. */
export interface SettingDescriptor {
	/** Stable identity, also the focus key. */
	id: string;
	/** The heading this row is listed under. */
	group: SettingGroup;
	label: string;
	description: string;
	source: SettingSource;
	kind: SettingKind;
	/** Curated values, in cycle order; empty for a text row. */
	options: readonly SettingOption[];
	/** For `kind: "text"`: the length limit and any rule the value must satisfy. */
	text?: TextRule;
	/** The value shown when neither file sets the key. */
	fallback: string;
	/** The JSON type the row stores; string when omitted. */
	json?: "boolean" | "number" | "list";
	/** For `bytefly` rows: the section and leaf path this row edits. */
	config?: SettingConfig;
	/**
	 * A personal-file choice: Global is the only scope that writes it.
	 *
	 * `source` says which file holds the row; this says the screen offers one place to
	 * write it. A set-once-per-machine value read from a file the reader is not editing
	 * is one they cannot verify from here, so Project lists it to read and the runtime
	 * refuses the write.
	 */
	globalOnly?: true;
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

/** Who answers the board's pen: the words the loader reads, in the order a screen offers them. */
const AUTHORITY: readonly SettingOption[] = [
	{ value: "person", label: "A person signs" },
	{ value: "lead", label: "The lead signs for itself" },
];

/** Whether that pen may skip a spot-check, in the order a screen offers the words. */
const WAIVER: readonly SettingOption[] = [
	{ value: "off", label: "A check is needed" },
	{ value: "lead", label: "The lead may waive" },
];

/**
 * How many rows the catalogue may hold.
 *
 * One number, asserted exactly by `settings.test.ts` in both directions, the way a named module
 * holds its height: a row added without one removed fails, and so does one removed without the
 * number following. It is not a shelf — the ceiling and the catalogue are the same size, so the
 * next preference arrives by displacing one, which is the decision the screen's shortness asks
 * for rather than a line nobody re-read.
 */
export const MAX_SETTING_ROWS = 16;

/**
 * The catalogue, in screen order.
 *
 * Every scope lists every row: the screen is the catalogue, and hiding a
 * row from a scope is how a reader loses the way to reach it. The three rows under
 * Setup are personal-file choices — the two app rows in Pi's `settings.json`, and
 * Currency in `bytefly.json` — so `settings-runtime.ts` refuses a Project write to
 * them and the screen draws them disabled instead. The list is capped, and the cap
 * with its reason is stated where the screen's height is.
 */
export const SETTING_ROWS: readonly SettingDescriptor[] = [
	{
		id: "byteflyUi",
		group: "Setup",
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
		group: "Setup",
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
		group: "Setup",
		label: "Currency",
		description:
			"The currency the footer prices a session in, at that currency's published rates. Written to your personal `bytefly.json`.",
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
		description: "The master switch for OS notifications; with it off, none of the four below is raised.",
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
		description: "Raise a notification when a background job or a watcher settles.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["jobFinished"] },
	},
	{
		id: "notify.matchFound",
		group: "Notifications",
		label: "When a watcher matches",
		description: "Raise a notification when a watched pattern appears, once the agent is idle.",
		source: "bytefly",
		kind: "boolean",
		fallback: "true",
		json: "boolean",
		options: ON_OFF,
		config: { section: "notify", path: ["matchFound"] },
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
	{
		id: "board.wip.plan",
		group: "Board",
		label: "Plan limit",
		description: "How many cards the board lets a repository plan at once, 1 to 20; `bytefly.json` `board.wip.plan`.",
		source: "bytefly",
		kind: "text",
		fallback: String(DEFAULT_WIP.plan),
		json: "number",
		options: [],
		text: countRule(1, MAX_WIP),
		config: { section: "board", path: ["wip", "plan"] },
	},
	{
		id: "board.wip.execute",
		group: "Board",
		label: "Execute limit",
		description:
			"How many cards the board lets a repository execute at once, 1 to 20; `bytefly.json` `board.wip.execute`.",
		source: "bytefly",
		kind: "text",
		fallback: String(DEFAULT_WIP.execute),
		json: "number",
		options: [],
		text: countRule(1, MAX_WIP),
		config: { section: "board", path: ["wip", "execute"] },
	},
	{
		id: "board.wip.perOwner",
		group: "Board",
		label: "Cards per session",
		description: "How many cards one session may hold in flight at once, 1 to 20; `bytefly.json` `board.wip.perOwner`.",
		source: "bytefly",
		kind: "text",
		fallback: String(DEFAULT_WIP.perOwner),
		json: "number",
		options: [],
		text: countRule(1, MAX_WIP),
		config: { section: "board", path: ["wip", "perOwner"] },
	},
	{
		// The pen and the names are one subject, which is why both are under Team: a heading here
		// names the job, not the `bytefly.json` section the value happens to live in.
		id: "pen.who",
		group: "Team",
		label: "Who signs",
		description:
			"Whether a person answers the board's pen or the lead does: `person` (the default) needs a keyboard for every sign, land and decision, `lead` lets the lead run unattended. `bytefly.json` `pen.who`.",
		source: "bytefly",
		kind: "enum",
		fallback: DEFAULT_AUTHORITY,
		options: AUTHORITY,
		config: { section: "pen", path: ["who"] },
	},
	{
		id: "pen.waiver",
		group: "Team",
		label: "Spot-check waiver",
		description:
			"Whether the pen may close a card nobody looked at: `off` needs a spot-check for every card, and `lead` lets a lead that holds the seat waive it per card, naming a reason the card keeps. `bytefly.json` `pen.waiver`.",
		source: "bytefly",
		kind: "enum",
		fallback: DEFAULT_WAIVER,
		options: WAIVER,
		config: { section: "pen", path: ["waiver"] },
	},
	{
		id: "team.teammates",
		group: "Team",
		label: "Teammates",
		description:
			"Who is on the team, comma separated: the footer draws a session's name only when it is one of these, and a session with no name of its own draws the first free one; empty means no names at all. `bytefly.json` `team.teammates`.",
		source: "bytefly",
		kind: "text",
		fallback: DEFAULT_TEAM_CONFIG.teammates.join(","),
		json: "list",
		options: [],
		text: teammatesRule(),
		config: { section: "team", path: ["teammates"] },
	},
];

/** The one refusal for a Project write while the project is untrusted. */
export const UNTRUSTED_SETTINGS_NOTE = "Project is not trusted; settings can only be changed in Global scope.";

/**
 * Why a text row cannot store `raw`, or `undefined` when it can.
 *
 * The limits are the loaders' own (the board's WIP range, the team's cap and label
 * length) so the editor cannot save a value the next read shortens. A row that is not
 * text is refused here rather than in the caller, so a programmatic `setValue` gets the
 * same reason the screen would show.
 */
export function textError(row: SettingDescriptor, raw: string): string | undefined {
	const rule = row.text;
	if (!rule) return `${row.label} is not a text setting.`;
	if (raw.length > rule.maxLength) {
		return overLimit(row.label, raw.length, rule.maxLength);
	}
	return rule.validate?.(raw);
}

/** The Theme row's values: `system` first, then the names the caller offers. */
function themeOptions(themes: readonly string[]): readonly SettingOption[] {
	const names = ["system", ...new Set(themes.filter((name) => name !== "" && name !== "system"))];
	return names.map((name) => ({ value: name, label: name }));
}

/** The display label for `raw`, or the raw value when it is a valid custom one. */
function labelFor(row: SettingDescriptor, raw: string): string {
	// An empty team is a value rather than a blank row: the file states nobody, and the loader's
	// default fills the row only while the file says nothing at all.
	if (row.id === "team.teammates" && splitList(raw).length === 0) return "(no one)";
	// A list reads as a list: the file joins it with a comma, a reader sees the names apart.
	if (row.json === "list") return splitList(raw).join(", ");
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

/** The sections bytefly owns, each read through its own normalizer so the screen shows what the loader keeps. */
const SECTION_READERS: Partial<Record<ConfigSectionName, SectionReader>> = {
	notify: (globalRaw, projectRaw, path) =>
		configValueAt(normalizeNotifyConfig(projectRaw, normalizeNotifyConfig(globalRaw, DEFAULT_NOTIFY_CONFIG)), path),
	price: (globalRaw, projectRaw, path) =>
		configValueAt(normalizeByteflyConfig(projectRaw, normalizeByteflyConfig(globalRaw, DEFAULT_BYTEFLY_CONFIG)), path),
	// `normalizeWipConfig` is the loader's own layering, and it answers the limits flat
	// (`{perOwner, plan, execute}`) while a row's path is the document's spelling — `["wip",
	// "plan"]`. Both halves of that difference were wrong once: the section was given to a
	// document reader, and the answer was looked up under `wip`. So the reader rebuilds the
	// document's own shape, and every row this section carries has to be named here, or it reads
	// as its default while the file states otherwise.
	board: (globalRaw, projectRaw, path) =>
		configValueAt({ wip: normalizeWipConfig(projectRaw, normalizeWipConfig(globalRaw, DEFAULT_WIP)) }, path),
	// The pen's two answers are the same rebuild, one section over: `who` and `waiver` are stated
	// beside each other in the file and read through the loader's own clamps.
	pen: (globalRaw, projectRaw, path) =>
		configValueAt(
			{
				who: normalizeAuthority(projectRaw?.who, normalizeAuthority(globalRaw?.who, DEFAULT_AUTHORITY)),
				waiver: normalizeWaiver(projectRaw?.waiver, normalizeWaiver(globalRaw?.waiver, DEFAULT_WAIVER)),
			},
			path,
		),
	team: (globalRaw, projectRaw, path) =>
		configValueAt(normalizeTeamConfig(projectRaw, normalizeTeamConfig(globalRaw, DEFAULT_TEAM_CONFIG)), path),
};

/**
 * Read a leaf whose owning extension owns the normalizer.
 *
 * A section without a reader here belongs to another extension, and importing its
 * normalizer would be one extension importing another's module. So the row states
 * the loader's default in `fallback`, `test/settings-coverage.test.ts` holds the
 * two together, and the visible cost is that a hand-edited value outside the
 * loader's clamp shows as written until it is reset.
 */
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
		// normalizer has no default yet; a raw read needs it when neither document
		// states the key.
		value: leaf === undefined ? row.fallback : String(leaf),
		origin: originFor(config, snapshot, scope),
	};
}

/** Build the rows for `scope` from a snapshot. */
export function settingViews(snapshot: SettingsSnapshot, scope: WriteScope): SettingView[] {
	return SETTING_ROWS.map((row) => {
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
export function storedValue(row: SettingDescriptor, raw: string): unknown {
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

/**
 * The panel's pure model: the filter, the places, the join from resolved
 * resources to rows, the text listings and badges, the prices report, and the
 * entries and key table the screen dispatches through.
 */

import { describe, expect, test } from "bun:test";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import type { ResourceItem } from "../resources/types.ts";
import { NO_FILTER, isFiltering, rowMatches, settingMatches } from "./filter.ts";
import {
	formatHeadline,
	formatListing,
	formatSettingsListing,
	rowBadge,
	summarySegments,
	verdictText,
} from "./format.ts";
import {
	buildPanelModel,
	buildSkillModel,
	extensionName,
	installedExtensions,
	markPending,
	resourceName,
} from "./join.ts";
import { pricesReport, REPORTED_MODELS } from "./prices.ts";
import { PANEL_PLACES, panelPlaces, panelTitle, tabCounts, tabEmpty } from "./tabs.ts";
import { entriesOf, entryKey, SCOPE_ENTRY, settingEntries, unserved } from "./tui/entries.ts";
import { hintsFor, keyFor, PANEL_KEYS } from "./tui/keys.ts";
import type { PanelRow, PanelSection } from "./types.ts";

const AGENT_DIR = "/agent";

function item(
	path: string,
	options: { enabled?: boolean; source?: string; origin?: "top-level" | "package"; scope?: "user" | "project" } = {},
): ResourceItem {
	return {
		path,
		enabled: options.enabled ?? true,
		metadata: {
			source: options.source ?? "auto",
			scope: options.scope ?? "user",
			origin: options.origin ?? "top-level",
			...(options.origin === "package" ? { baseDir: "/packages/pack" } : {}),
		},
	};
}

function row(path: string, overrides: Partial<PanelRow> = {}): PanelRow {
	return {
		key: `auto:${path}`,
		item: item(path),
		label: "row",
		group: "g",
		...overrides,
	};
}

const SNAPSHOT: SettingsSnapshot = {
	app: {},
	global: {},
	project: {},
	themes: ["bytefly-dark"],
};

describe("the filter", () => {
	test("narrows only a non-blank query", () => {
		expect(isFiltering(NO_FILTER)).toBe(false);
		expect(isFiltering({ query: "  " })).toBe(false);
		expect(isFiltering({ query: "x" })).toBe(true);
	});

	test("matches a row on its label, key, path, description or verdict word", () => {
		const off = row("/agent/extensions/plan/index.ts", {
			label: "plan",
			item: item("/agent/extensions/plan/index.ts", { enabled: false }),
		});
		expect(rowMatches(off, { query: "PLAN" })).toBe(true);
		expect(rowMatches(off, { query: "extensions/plan" })).toBe(true);
		expect(rowMatches(off, { query: "off" })).toBe(true);
		expect(rowMatches(off, { query: "skills" })).toBe(false);
	});

	test("matches a setting on its label, id, description, value, origin or heading qualifier", () => {
		const view = settingViews(SNAPSHOT, "global").find((entry) => entry.id === "price.currency.code");
		if (view === undefined) throw new Error("no currency row");
		expect(settingMatches(view, { query: "currency" })).toBe(true);
		expect(settingMatches(view, { query: "price.currency.code" })).toBe(true);
		expect(settingMatches(view, { query: "default" })).toBe(true);
		expect(settingMatches(view, { query: "not installed" }, "not installed")).toBe(true);
		expect(settingMatches(view, { query: "nope" })).toBe(false);
	});
});

describe("the places", () => {
	test("names each place in the title rule and the empty state", () => {
		expect(panelTitle("extensions")).toBe("Bytefly · Extensions");
		expect(panelTitle("settings")).toBe("Bytefly · Settings");
		expect(tabEmpty("extensions", false).hint).toContain("pi config");
		expect(tabEmpty("settings", false).hint).toBeUndefined();
		expect(tabEmpty("skills", true)).toEqual({ label: "Nothing matches the filter.", hint: "Esc clears it." });
	});

	test("counts each place unfiltered and exposes the strip's cells", () => {
		const views = settingViews(SNAPSHOT, "project");
		const source = {
			scope: "project" as const,
			items: (kind: "extensions" | "skills") => (kind === "extensions" ? [item("/agent/extensions/a/index.ts")] : []),
			settings: {
				views: () => views,
				change: async () => {},
				setValue: async () => true,
				reset: async () => true,
				sectionDocument: () => ({}),
				isDirty: () => false,
				pending: () => [],
				markApplied: () => {},
			},
			installed: new Set<string>(),
			agentDir: AGENT_DIR,
			filter: NO_FILTER,
			commandFilter: undefined,
			pending: [],
		};
		expect(tabCounts(source)).toEqual({ extensions: 1, skills: 0, settings: views.length });
		const places = panelPlaces(tabCounts(source));
		expect(places.map((place) => place.key)).toEqual([...PANEL_PLACES.keys]);
	});
});

describe("the join", () => {
	test("names an entry by its directory or its file stem and keeps a shared directory's path", () => {
		expect(extensionName("/agent/extensions/plan/index.ts")).toBe("plan");
		expect(resourceName("/agent/extensions/plan/index.ts")).toBe("plan");
		expect(resourceName("/agent/extensions/auto.ts")).toBe("auto");
		expect(resourceName("/agent/skills/pdf/SKILL.md")).toBe("pdf");

		const model = buildPanelModel({
			items: [item("/a/extensions/plan/index.ts"), item("/b/extensions/plan/index.ts")],
			agentDir: AGENT_DIR,
		});
		expect(model.rows.map((entry) => entry.label)).toEqual(["plan/index.ts", "plan/index.ts"]);
	});

	test("keeps only package rows for installed extensions across both views", () => {
		const installed = installedExtensions([
			[
				item("/x/packages/pi-bytefly-team/extensions/team/index.ts", {
					origin: "package",
					source: "npm:@gavin-hu/pi-bytefly-team",
				}),
			],
			[item("/agent/extensions/plan/index.ts")],
			[item("/y/packages/pack/extensions/codebase/index.ts", { origin: "package", source: "npm:pack" })],
		]);
		expect([...installed].sort()).toEqual(["codebase", "team"]);
	});

	test("filters and counts each group by what survives", () => {
		const model = buildPanelModel({
			items: [item("/agent/extensions/plan/index.ts"), item("/agent/extensions/todo/index.ts", { enabled: false })],
			agentDir: AGENT_DIR,
			filter: "plan",
		});
		expect(model.rows.map((entry) => entry.label)).toEqual(["plan"]);
		expect(model.groups).toHaveLength(1);
		expect(model.groups[0]?.count).toBe(1);

		const where = buildPanelModel({
			items: [item("/agent/extensions/plan/index.ts"), item("/agent/extensions/todo/index.ts", { enabled: false })],
			agentDir: AGENT_DIR,
			where: (entry) => entry.item.enabled,
		});
		expect(where.rows.map((entry) => entry.label)).toEqual(["plan"]);
	});

	test("marks a pending row without touching the rest", () => {
		const model = buildPanelModel({
			items: [item("/agent/extensions/plan/index.ts"), item("/agent/extensions/todo/index.ts")],
			agentDir: AGENT_DIR,
		});
		const marked = markPending(model, [{ key: model.rows[0]?.key ?? "" }]);
		expect(marked.rows[0]?.pending).toBe(true);
		expect(marked.rows[1]?.pending).toBeUndefined();
		expect(markPending(model, [])).toBe(model);
	});

	test("joins skill metadata and recounts the groups after a where filter", () => {
		const pdf = item("/agent/skills/pdf/SKILL.md");
		const hidden = item("/agent/skills/hidden/SKILL.md");
		const index = new Map([
			[pdf.path, { name: "pdf-tools", description: "Read PDFs.", modelHidden: false }],
			[hidden.path, { name: "hidden", description: "", modelHidden: true }],
		]);
		const model = buildSkillModel({ items: [pdf, hidden], index, agentDir: AGENT_DIR });
		expect(model.rows.map((entry) => entry.label)).toEqual(["hidden", "pdf-tools"]);
		expect(model.rows.find((entry) => entry.label === "hidden")?.skill?.modelHidden).toBe(true);

		const narrowed = buildSkillModel({
			items: [pdf, hidden],
			index,
			agentDir: AGENT_DIR,
			where: (entry) => entry.skill?.modelHidden === true,
		});
		expect(narrowed.rows.map((entry) => entry.label)).toEqual(["hidden"]);
		expect(narrowed.groups[0]?.count).toBe(1);
	});
});

describe("the listings and badges", () => {
	test("a row's badge reads enablement first, then a skill's own verdict", () => {
		const off = row("/a/extensions/x.ts", { item: item("/a/extensions/x.ts", { enabled: false }) });
		expect(rowBadge(off)).toEqual({ role: "faint", text: "off" });
		expect(
			rowBadge(row("/a/extensions/x.ts", { skill: { description: "", modelHidden: false, problem: "bad file" } })),
		).toMatchObject({
			role: "warn",
			text: "not loaded",
		});
		expect(rowBadge(row("/a/extensions/x.ts", { skill: { description: "", modelHidden: true } }))).toMatchObject({
			text: "hidden",
		});
		expect(rowBadge(row("/a/extensions/x.ts"))).toEqual({ role: "faint" });
	});

	test("the verdict carries a pending suffix and the listing prints the checkbox and groups", () => {
		const pending = row("/agent/extensions/plan/index.ts", { label: "plan", pending: true });
		expect(verdictText(pending)).toBe("pending");
		expect(
			verdictText(row("/agent/extensions/x.ts", { item: item("/agent/extensions/x.ts", { enabled: false }) })),
		).toBe("off");

		const model = buildPanelModel({
			items: [item("/agent/extensions/plan/index.ts"), item("/agent/extensions/todo/index.ts", { enabled: false })],
			agentDir: AGENT_DIR,
		});
		const listing = formatListing(model, "project");
		expect(listing).toContain("bytefly: Project · 2 extensions · 1 off");
		expect(listing).toContain("[x] plan");
		expect(listing).toContain("[ ] todo — off");

		const empty = formatListing({ groups: [], rows: [] }, "global", { emptyLabel: "No skills found." });
		expect(empty).toContain("No skills found.");
	});

	test("the settings listing names the scope and prints each row's value", () => {
		const views = settingViews(SNAPSHOT, "global");
		const text = formatSettingsListing("global", views);
		expect(text.split("\n")[0]).toBe(`bytefly: Settings · Global · ${views.length} settings`);
		expect(text).toContain("  Startup screen: Off");
		expect(text).toContain("  Currency: CNY (¥)");
	});

	test("the headline names the filter, or counts rows and the off ones, compact on request", () => {
		const model = buildPanelModel({
			items: [item("/agent/extensions/plan/index.ts"), item("/agent/extensions/todo/index.ts", { enabled: false })],
			agentDir: AGENT_DIR,
		});
		expect(summarySegments(model, "project").map((segment) => segment.text)).toEqual([
			"Project",
			"2 extensions",
			"1 off",
		]);
		expect(summarySegments(model, "global", { filter: "plan" }).map((segment) => segment.text)).toEqual([
			"Global",
			"plan only",
		]);
		expect(formatHeadline(model, "project", { compact: true })).toBe("bytefly: Project · 2 ext · 1 off");
	});
});

describe("the prices report", () => {
	const CURRENCY = { code: "CNY" as const, decimals: 2 };
	const PRICED = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.5, unpriced: 0, unpricedModels: [] };

	test("answers one sentence when every record was priced", () => {
		expect(pricesReport(PRICED, CURRENCY)).toEqual([
			"bytefly: every record in this session has a rate — nothing to add.",
		]);
	});

	test("names the unpriced keys, counts the records, and collapses the tail", () => {
		const report = pricesReport(
			{
				...PRICED,
				unpriced: 3,
				unpricedModels: [
					{ key: "anthropic/claude-fable-5", records: 2 },
					{ key: "x/y\u001b", records: 1 },
				],
			},
			CURRENCY,
		);
		expect(report[0]).toBe("bytefly: ¥0.50 priced · 3 records in 2 models have no rate");
		expect(report[1]).toContain("anthropic/claude-fable-5 · 2 records");
		expect(report[2]).not.toContain("\u001b");
		expect(report.at(-1)).toContain("price.rates");

		const many = pricesReport(
			{
				...PRICED,
				unpriced: REPORTED_MODELS + 1,
				unpricedModels: Array.from({ length: REPORTED_MODELS + 1 }, (_, index) => ({
					key: `m${index}/x`,
					records: 1,
				})),
			},
			CURRENCY,
		);
		expect(many.join("\n")).toContain(`+1 more`);
	});
});

describe("the entries and the key table", () => {
	test("interleaves a model's groups and rows into display entries", () => {
		const model = buildPanelModel({ items: [item("/agent/extensions/plan/index.ts")], agentDir: AGENT_DIR });
		const entries = entriesOf(model);
		expect(entries[0]?.kind).toBe("group");
		expect(entryKey(entries[0])).toBeUndefined();
		expect(entryKey(entries[1])).toBe(model.rows[0]?.key);
	});

	test("settings entries group by heading and qualify an unserved heading", () => {
		const views = settingViews(SNAPSHOT, "global");
		const entries = settingEntries(views, new Set());
		expect(entries[0]?.kind).toBe("group");
		expect(entryKey(SCOPE_ENTRY)).toBe("screen:scope");
		const teamHeading = entries.find((entry) => entry.kind === "group" && entry.label === "Team");
		expect(teamHeading?.kind === "group" && teamHeading.qualifier).toBe("not installed");
		expect(unserved("Team", new Set(["team"]))).toBe(false);
		expect(unserved("Setup", new Set())).toBe(false);
	});

	test("binds six actions and reads each key", () => {
		expect(PANEL_KEYS.map((key) => key.id)).toEqual(["close", "nextSection", "act", "scope", "reset", "filter"]);
		expect(keyFor("\t")).toBe("nextSection");
		expect(keyFor(" ")).toBe("act");
		expect(keyFor("s")).toBe("scope");
		expect(keyFor("u")).toBe("reset");
		expect(keyFor("/")).toBe("filter");
		expect(keyFor("x")).toBeUndefined();
	});

	test("the hint row leads with the way out while filtering and offers reset only where it acts", () => {
		const texts = (section: PanelSection, filtering: boolean, scope: "global" | "project"): string[] =>
			hintsFor(section, { filtering, scope }).map((hint) => (typeof hint === "string" ? hint : hint.text));
		expect(texts("extensions", true, "project")[0]).toBe("Esc clear");
		const project = texts("extensions", false, "project");
		expect(project).toContain("u reset");
		expect(project).toContain("Space toggle");
		const global = texts("extensions", false, "global");
		expect(global).not.toContain("u reset");
		expect(texts("settings", false, "project")).toContain("Space change");
	});
});

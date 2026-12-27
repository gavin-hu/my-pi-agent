/**
 * The settings-center component: the two-layer list and its header, the active write
 * layer's `▸` and bracket, the filter editor's key ownership, the write keys on a
 * setting, the text editor's commit, the Enter detail pane, and the narrow frame.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { settingRows, settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import type { PendingWrite } from "../settings/pending.ts";
import { openingScope } from "../settings/scope.ts";
import type { SettingsSurface } from "../settings/runtime.ts";
import type { WriteScope } from "../settings/store.ts";
import { PanelComponent } from "./tui.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const AGENT_DIR = "/agent";
const CWD = "/repo";

interface Options {
	trusted?: boolean;
	snapshot?: Partial<SettingsSnapshot>;
	pending?: readonly PendingWrite[];
	contributions?: readonly SettingsContribution[];
}

const CONTRIBUTION: SettingsContribution = {
	rows: [
		{
			id: "team.wip.plan",
			group: "Team",
			label: "Plan limit",
			description: "How many cards the board lets a repository plan at once, 1 to 20; `bytefly.json` `team.wip.plan`.",
			source: "bytefly",
			kind: "text",
			fallback: "3",
			json: "number",
			options: [],
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "team", path: ["wip", "plan"] },
		},
		{
			id: "team.names",
			group: "Team",
			label: "Names",
			description:
				"Who is on the team, comma separated: the footer draws a session's name only when it is one of these, and a session with no name of its own draws the first free one; empty means no names at all. `bytefly.json` `team.names`.",
			source: "bytefly",
			kind: "text",
			fallback: "gavin,tom,jack,mike,sam",
			json: "list",
			options: [],
			maxLength: 840,
			validation: { kind: "list", maxItems: 20, maxItemLength: 40, unique: true },
			emptyLabel: "(no one)",
			config: { section: "team", path: ["names"] },
		},
	],
};

interface Fixture {
	component: PanelComponent;
	calls: Array<[string, ...unknown[]]>;
	state: { closes: number; renders: number; notices: string[] };
	scope: () => WriteScope;
	type(data: string): void;
	text(width?: number): string;
}

function fixture(options: Options = {}): Fixture {
	const trusted = options.trusted ?? true;
	const snapshot: SettingsSnapshot = {
		app: {},
		global: {},
		project: {},
		themes: [],
		...options.snapshot,
	};
	let scope: WriteScope = openingScope(undefined, trusted);
	const calls: Array<[string, ...unknown[]]> = [];
	const state = { closes: 0, renders: 0, notices: [] as string[] };
	const settings: SettingsSurface = {
		scope: () => scope,
		setScope: (next) => {
			if (next === "project" && !trusted) return;
			if (next === scope) return;
			scope = next;
		},
		projectAvailable: () => trusted,
		views: (viewScope) => settingViews(snapshot, viewScope, settingRows(options.contributions ?? [])),
		change: async (viewScope, id) => {
			calls.push(["change", viewScope, id]);
		},
		setValue: async (viewScope, id, raw) => {
			calls.push(["setValue", viewScope, id, raw]);
			return true;
		},
		reset: async (viewScope, id) => {
			calls.push(["reset", viewScope, id]);
			return true;
		},
		sectionDocument: () => ({}),
		isDirty: () => false,
		pending: () => options.pending ?? [],
		markApplied: () => {},
	};
	const component = new PanelComponent({
		settings,
		theme: plainTheme,
		agentDir: AGENT_DIR,
		cwd: CWD,
		viewportRows: 40,
		requestRender: () => {
			state.renders += 1;
		},
		onClose: () => {
			state.closes += 1;
		},
	});
	return {
		component,
		calls,
		state,
		scope: () => scope,
		type: (data) => component.handleInput(data),
		text: (width = 100) =>
			component
				.render(width)
				.join("\n")
				.replace(/\u001b\[[0-9;]*m/gu, ""),
	};
}

function flush(): Promise<void> {
	return (async () => {
		for (let index = 0; index < 25; index++) await Promise.resolve();
	})();
}

function filterTo(f: Fixture, query: string): void {
	f.type("/");
	for (const char of query) f.type(char);
	f.type("\r");
	f.text();
}

function lineOf(text: string, needle: string): string {
	const found = text.split("\n").find((line) => line.includes(needle));
	if (found === undefined) throw new Error(`no line containing ${needle} in:\n${text}`);
	return found;
}

describe("the settings screen", () => {
	test("opens on the settings list with General first, both layer headers, no places strip and no Tab ring", () => {
		const f = fixture();
		const text = f.text(80);
		expect(text).toContain("Bytefly · Settings");
		expect(text).toContain("General");
		expect(text).toContain("Startup screen");
		expect(text).not.toContain("Extensions");
		expect(text).not.toContain("Skills");

		const header = text.split("\n").find((line) => line.includes("Global") && line.includes("Project")) ?? "";
		expect(header).toContain("▸Project");
		expect(header).toContain("bytefly.json");
		const startup = lineOf(text, "Startup screen");
		expect(startup).toContain("[global only]");
		// The layer headers sit over their cells: Global at the row's Global cell, Project at its Project cell.
		expect(header.indexOf("Global")).toBe(startup.indexOf("Off"));
		expect(header.indexOf("Project")).toBe(startup.indexOf("[global only]"));

		const before = text;
		f.type("\t");
		expect(f.text(80)).toBe(before);
	});

	test("the filter narrows as it types, Esc cancels it, a commit keeps it and a second Esc clears it before closing", () => {
		const f = fixture();
		f.type("/");
		f.type("currency");
		expect(f.text()).toContain("Currency");
		expect(f.text()).not.toContain("Startup screen");
		expect(f.text()).toContain("Esc cancel");

		f.type("\x1b");
		expect(f.text()).toContain("Startup screen");
		expect(f.state.closes).toBe(0);

		f.type("/");
		f.type("currency");
		f.type("\r");
		expect(f.text()).toContain("Currency");
		expect(f.text()).not.toContain("Startup screen");
		expect(f.text()).toContain("Esc clear");
		expect(f.text()).toContain("/ edit");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.text()).toContain("Startup screen");
		expect(f.state.closes).toBe(0);

		f.type("\x1b");
		expect(f.state.closes).toBe(1);
	});
});

describe("the two layers", () => {
	test("s flips the active write layer and moves the ▸ header and the bracket", () => {
		const f = fixture();
		expect(f.scope()).toBe("project");
		expect(f.text(80)).toContain("▸Project");
		expect(lineOf(f.text(80), "Startup screen")).toContain("[global only]");

		f.type("s");
		expect(f.scope()).toBe("global");
		const globalText = f.text(80);
		expect(globalText).toContain("▸Global");
		expect(lineOf(globalText, "Startup screen")).toContain("[Off]");
		expect(lineOf(globalText, "Startup screen")).not.toContain("[global only]");

		f.type("s");
		expect(f.scope()).toBe("project");
		expect(f.text(80)).toContain("▸Project");
	});

	test("s refuses the project scope on an untrusted repository", () => {
		const f = fixture({ trusted: false });
		expect(f.scope()).toBe("global");
		const text = f.text(80);
		expect(text).toContain("▸Global");
		expect(text).toContain("Project not trusted");
		expect(lineOf(text, "Startup screen")).toContain("[Off]");

		f.type("s");
		expect(f.scope()).toBe("global");
		expect(f.text(80)).toContain("▸Global");
	});

	test("a Project override shows its value beside the Global value, and an unset Project cell is —", () => {
		const f = fixture({
			snapshot: { global: { notify: { enabled: true } }, project: { notify: { turnFinished: false } } },
		});
		filterTo(f, "turn ends");
		const row = lineOf(f.text(80), "When a turn ends");
		expect(row).toContain("On");
		expect(row).toContain("[Off]");

		const unset = fixture();
		filterTo(unset, "job ends");
		const dashRow = lineOf(unset.text(80), "When a job ends");
		expect(dashRow).toContain("On");
		expect(dashRow).toContain("[—]");
	});
});

describe("the fact block and pending writes", () => {
	test("wraps the description to two lines and keeps the height fixed across focus moves", () => {
		const f = fixture();
		const wide = f.text(80);
		const heightAtStart = wide.split("\n").length;
		f.type("j");
		expect(f.text(80).split("\n").length).toBe(heightAtStart);

		const currency = fixture();
		filterTo(currency, "currency");
		const lines = currency.text(80).split("\n");
		const at = lines.findIndex((line) => line.trimStart().startsWith("About"));
		expect(at).toBeGreaterThan(-1);
		expect(lines[at + 1]).toContain("published rates");

		const names = fixture({ contributions: [CONTRIBUTION] });
		filterTo(names, "Names");
		const longLines = names.text(80).split("\n");
		const longAt = longLines.findIndex((line) => line.trimStart().startsWith("About"));
		expect(longAt).toBeGreaterThan(-1);
		expect(longLines[longAt + 1]).toContain("…");
	});

	test("shows one pending line per layer in fixed slots and counts them in the title", () => {
		const key = "notify.turnFinished";
		const pending: PendingWrite[] = [
			{ key, label: "When a turn ends", scope: "project", file: ".pi/bytefly.json", from: "On", to: "Off" },
			{ key, label: "When a turn ends", scope: "global", file: "~/.pi/agent/bytefly.json", from: "Off", to: "On" },
		];
		const f = fixture({ pending });
		filterTo(f, "turn ends");
		const text = f.text(80);
		expect(text).toContain("2 pending");
		expect(text).toContain("Pending Global Off → On, saved, not applied");
		expect(text).toContain("Pending Project On → Off, saved, not applied");
	});
});

describe("verbs", () => {
	test("Space changes a setting in the active scope and u resets it", async () => {
		const f = fixture();
		f.text();
		f.type("s");
		// The first selectable entry is the first setting (General has no scope pseudo-row).
		f.type(" ");
		await flush();
		expect(f.calls).toContainEqual(["change", "global", "byteflyUi"]);
		f.type("u");
		await flush();
		expect(f.calls).toContainEqual(["reset", "global", "byteflyUi"]);
	});

	test("a text setting opens its editor, takes typed text and commits it on Enter", async () => {
		const f = fixture({
			snapshot: { project: { team: { wip: { plan: 5 } } } },
			contributions: [CONTRIBUTION],
		});
		filterTo(f, "Plan limit");
		f.type(" ");
		// Editing owns the keys now: backspace clears the seeded value and "7" replaces it.
		f.type("\x7f");
		f.type("7");
		expect(f.calls).toEqual([]);
		expect(f.text().replace(/\s+/g, " ")).toContain("[7▏]");
		f.type("\r");
		await flush();
		expect(f.calls).toContainEqual(["setValue", "project", "team.wip.plan", "7"]);
	});

	test("Enter opens the prose detail pane with both layers' facts and Esc returns to the list", () => {
		const f = fixture();
		filterTo(f, "currency");
		f.type("\r");
		const pane = f.text(80);
		expect(pane).toContain("Bytefly · Currency");
		expect(pane).toContain("price.currency.code");
		expect(pane).toContain("Global");
		expect(pane).toContain("USD ($) · default · /agent/bytefly.json");
		expect(pane).toContain("Project");
		expect(pane).toContain("— · global only");
		expect(pane).toContain("The currency the footer prices a session in");
		expect(pane).toContain("Esc back");

		f.type("\x1b");
		const list = f.text(80);
		expect(list).toContain("Bytefly · Settings");
		expect(list).not.toContain("Esc back");
		expect(f.state.closes).toBe(0);
	});
});

describe("the narrow frame", () => {
	test("drops tail hints whole and clips the header inside its cells at 60 columns", () => {
		const f = fixture();
		const text = f.text(60);
		const hints = text.split("\n").at(-2) ?? "";
		expect(hints).toContain("Esc close");
		expect(hints).toContain("Space change");
		expect(hints).not.toContain("Enter details");
		expect(hints).not.toContain("/ filter");
		const header = text.split("\n").find((line) => line.includes("Global") && line.includes("Project")) ?? "";
		expect(header).toContain("…");
	});

	test("120 columns fits the full write-target paths in the header", () => {
		const f = fixture();
		const text = f.text(120);
		const header = text.split("\n").find((line) => line.includes("Global") && line.includes("Project")) ?? "";
		expect(header).toContain("/agent/bytefly.json");
		expect(header).toContain(".pi/bytefly.json");
	});
});

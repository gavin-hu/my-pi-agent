/**
 * `PanelComponent`'s section switching: which section a key or a click selects,
 * what the tab row and the focused row's block show for it, and what a short
 * terminal keeps.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { ROLE_SGR, fakeTheme, roleSgrTheme } from "../../../test/helpers/fakes.ts";
import { buildPanel, enabledItem, focusPanel, selectedLine } from "../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface, settingsSnapshot } from "../../../test/helpers/fixtures/settings.ts";
import { settle } from "../../../test/helpers/process.ts";
import type { Settings } from "../picker/types.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { type SettingsSurface } from "./settings-runtime.ts";
import { groupAt, settingEntries } from "./tui/entries.ts";
import { tabsLine } from "./tui/frame.ts";

describe("PanelComponent sections", () => {
	test("draws every section name and accents the active one", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], theme: roleSgrTheme });

		const text = component.render(90).join("\n");
		expect(text).toContain(`${ROLE_SGR.accent}Extensions`);
		expect(text).toContain(`${ROLE_SGR.other}Skills`);
		expect(text).toContain(`${ROLE_SGR.other}Settings`);
	});

	test("opens on the Settings section when the command asks for it", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			theme: roleSgrTheme,
		});

		const text = component.render(80).join("\n");
		expect(text).toContain(`${ROLE_SGR.other}Extensions`);
		expect(text).toContain(`${ROLE_SGR.other}Skills`);
		expect(text).toContain(`${ROLE_SGR.accent}Settings`);
		expect(text).toContain(`${ROLE_SGR.other} ${MAX_SETTING_ROWS}`);
		expect(text).toContain("Startup screen");
		expect(text).toContain("Desktop notifications");
		expect(text).toContain("When a watcher matches");
		expect(text).not.toContain("plan/index.ts");
	});

	test("switches sections with the arrow keys and keeps the extension focus", () => {
		const { component } = buildPanel({ items: [enabledItem("alpha"), enabledItem("beta")] });

		component.render(80);
		component.handleInput("j");
		expect(selectedLine(component)).toContain("beta");

		component.handleInput("\u001b[C");
		expect(component.render(80).join("\n")).toContain("No skills found.");

		component.handleInput("\u001b[C");
		expect(component.render(80).join("\n")).toContain("Setup (3)");

		component.handleInput("\u001b[D");
		expect(component.render(80).join("\n")).toContain("No skills found.");

		component.handleInput("\u001b[D");
		expect(selectedLine(component)).toContain("beta");
	});

	test("wraps the section ring at both ends", () => {
		const { component } = buildPanel({ items: [enabledItem("alpha")] });

		component.handleInput("\u001b[D");
		expect(component.render(80).join("\n")).toContain("Setup (3)");

		component.handleInput("\u001b[D");
		expect(component.render(80).join("\n")).toContain("No skills found.");

		component.handleInput("\u001b[C");
		expect(component.render(80).join("\n")).toContain("Setup (3)");

		component.handleInput("\u001b[C");
		expect(component.render(80).join("\n")).toContain("alpha");
	});

	test("keeps the scope switch working in Settings", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		expect(component.render(80).join("\n")).toContain("Global rows are written to");

		component.handleInput("s");

		const text = component.render(80).join("\n");
		expect(text).toContain("scope: Global");
		expect(text).not.toContain("Global rows are written to");
		expect(text).toContain("Startup screen");
	});

	test("keeps the focus on a settings row across a scope switch", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		component.render(80);
		focusPanel(component, "Theme");

		component.handleInput("s");
		expect(component.render(80).join("\n")).toContain("scope: Global");
		expect(selectedLine(component)).toContain("Theme");
	});

	test("refuses the project scope in Settings when the project is untrusted", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", trusted: false });

		component.handleInput("s");

		const refused = component.render(80).join("\n");
		expect(refused).toContain("Project is not trusted");
		expect(refused).toContain("scope: Global");
		expect(refused).toContain(`Settings ${MAX_SETTING_ROWS}`);
		expect(refused).not.toContain("Esc close");

		component.handleInput("j");
		const restored = component.render(80).join("\n");
		expect(restored).not.toContain("Project is not trusted");
		expect(restored).toContain("Esc close");
	});

	test("shows a refused setting change in the frame", async () => {
		const surface: SettingsSurface = {
			views: (scope) => settingViews(settingsSnapshot(), scope),
			change: async () => {
				throw new Error("disk full");
			},
			setValue: async () => {
				throw new Error("disk full");
			},
			reset: async () => {
				throw new Error("disk full");
			},
			sectionDocument: () => undefined,
			isDirty: () => false,
			pending: () => [],
			markApplied: () => {},
		};
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: surface });

		component.handleInput(" ");
		await settle();
		await settle();

		const text = component.render(80).join("\n");
		expect(text).toContain("disk full");
		expect(text).not.toContain("Esc close");
	});

	test("clips a long notice to the width like the hint it replaces", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		component.notify(`refused: ${"a path ".repeat(30)}`);
		for (const width of [30, 60, 90]) {
			for (const line of component.render(width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("keeps the reload marker when a short terminal collapses the body", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			rows: 12,
			settings: settings.surface,
		});

		component.render(80);
		focusPanel(component, "Desktop notifications");
		component.handleInput(" ");
		await settle();
		await settle();

		const lines = component.render(80);
		expect(lines.join("\n")).toContain(" pending");
		expect(lines.length).toBeLessThanOrEqual(12);
	});

	test("changes the focused setting with Space and marks the screen dirty", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: settings.surface });

		focusPanel(component, "Desktop notifications");
		component.handleInput(" ");
		await settle();
		await settle();

		expect(settings.changes).toEqual(["project:notify.enabled"]);
		expect(settings.isDirty()).toBe(true);
		const text = component.render(80).join("\n");
		expect(text).toContain("On");
		expect(text).toContain(" pending");
	});

	test("keeps Space the one editor, and Enter the one growth", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: settings.surface });

		focusPanel(component, "Desktop notifications");
		const collapsed = component.render(120).join("\n");
		component.handleInput("\r");
		await settle();
		await settle();

		// Enter is the same growth as on a list row: details, never a write, and its own state.
		expect(settings.changes).toEqual([]);
		const grown = component.render(120).join("\n");
		expect(grown).not.toBe(collapsed);

		// The same key again puts it back, which is one state rather than a second flag.
		component.handleInput("\r");
		await settle();
		expect(component.render(120).join("\n")).toBe(collapsed);

		component.handleInput(" ");
		await settle();
		await settle();

		expect(settings.changes).toEqual(["project:notify.enabled"]);
		expect(component.render(80).join("\n")).toContain("On");
	});

	test("writes nothing for an app row in Project scope, and keeps it listed", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: settings.surface });

		component.handleInput(" ");
		await settle();

		// The focused row is Startup screen, which only Pi's personal file can hold.
		expect(settings.changes).toEqual([]);
		const text = component.render(80).join("\n");
		expect(text).toContain("Startup screen");
		expect(text).not.toContain(" pending");
	});

	test("hints the section switch and the change key, and lists the scope key in the key table", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		const text = component.render(140).join("\n");
		expect(text).toContain("←/→ section");
		expect(text).toContain("Space change");

		component.handleInput("?");
		const help = component.render(140).join("\n");
		const scope = help.split("\n").find((line) => line.includes("Switch where a change is written")) ?? "";
		expect(scope.trimStart().startsWith("s ")).toBe(true);
	});

	test("gives the key table the body's width, so no sentence is clipped", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		component.handleInput("?");
		const help = component.render(100);

		// 100 columns is wide enough for the fact pane, and that pane's 42–56 columns cut
		// `Move to the next or previous r…`; the key table is drawn at the body's width instead.
		expect(help.join("\n")).toContain("Move to the next or previous row");
		expect(help.join("\n")).toContain("Show the `bytefly.json` section the value lives in");
	});

	test("names the source and target file in the detail pane", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			app: { quietStartup: true } as Settings,
		});

		const text = component.render(120).join("\n");
		expect(text).toContain("Startup screen");
		// A row only Global writes names its scope and its file, whatever the screen shows.
		expect(text).toContain(`Global only · ${join("/agent", "settings.json")}`);
	});
});

describe("the tab row's width budget", () => {
	const counts = { extensions: 8, skills: 3, settings: 4 };

	test("keeps the scope and drops the filter chips whole", () => {
		const line = tabsLine(fakeTheme, 60, "extensions", counts, {
			chips: [{ text: "/workt", color: "meta" }],
			scope: "Project",
		});

		expect(line).toContain("scope: Project");
		expect(line).not.toContain("/workt");
		expect(line).toContain("…");
		// The scope keeps the right edge, so the mark sits before it rather than at the end.
		expect(line.trimEnd().endsWith("scope: Project")).toBe(true);
		expect(visibleWidth(line)).toBe(60);
	});

	test("drops the scope before it clips a section name", () => {
		const line = tabsLine(fakeTheme, 28, "extensions", counts, { scope: "Project" });

		expect(line).not.toContain("scope:");
		expect(line).toContain("Extensions 8");
		expect(line).not.toContain("Sett");
		expect(line.trimEnd().endsWith("…")).toBe(true);
		expect(visibleWidth(line)).toBeLessThanOrEqual(28);
	});
});

describe("the divider beside the focused row", () => {
	test("accents the one row the list has selected", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
			theme: roleSgrTheme,
		});
		const lines = component.render(120);
		const accented = lines.filter((line) => line.includes(`${ROLE_SGR.accent}╎`));

		// One accent, on the focused row: a note row above the list and the list's padding
		// are body lines too, and none of them may take it.
		expect(accented).toHaveLength(1);
		expect(accented[0]).toContain("plan");
	});
});

describe("the range row's group", () => {
	test("names the heading above the first visible row", () => {
		const entries = settingEntries(settingViews(settingsSnapshot(), "global"));
		const groups = entries.filter((entry) => entry.kind === "group");
		const second = groups[1];
		if (second === undefined) throw new Error("expected the catalogue to have a second group");
		const first = groups[0];

		expect(groupAt(entries, 0)).toBe(first?.label);
		// The heading is one entry above the window's first row, so the row has to look up.
		expect(groupAt(entries, entries.indexOf(second) + 1)).toBe(second.label);
		expect(groupAt([], 0)).toBeUndefined();
	});
});

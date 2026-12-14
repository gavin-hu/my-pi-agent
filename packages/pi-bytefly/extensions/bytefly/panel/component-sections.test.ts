/**
 * `PanelComponent`'s section switching: which section a key selects, what the tab row
 * and the focused row's facts show for it, and what a short terminal keeps.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { ROLE_SGR, roleSgrTheme } from "../../../../../test/helpers/fakes.ts";
import {
	buildPanel,
	enabledItem,
	focusPanel,
	selectedLine,
	SKILLS_INDEX,
	TEAM_INSTALLED,
} from "../../../../../test/helpers/fixtures/panel.ts";
import { skillItem } from "../../../../../test/helpers/fixtures/picker.ts";
import { fakeSettingsSurface, settingsSnapshot } from "../../../../../test/helpers/fixtures/settings.ts";
import { settle, waitFor } from "../../../../../test/helpers/process.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { type SettingsSurface } from "./settings-runtime.ts";
import { groupAt, settingEntries } from "./tui/entries.ts";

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
		expect(text).toContain(`${ROLE_SGR.accent}Settings`);
		// The place on screen wears one ink: its name and its count are the same role, so the count
		// cannot read as a second, quieter selection beside it.
		expect(text).toContain(`${ROLE_SGR.accent}${MAX_SETTING_ROWS}`);
		expect(text).not.toContain(`${ROLE_SGR.other} ${MAX_SETTING_ROWS}`);
		expect(text).toContain("Startup screen");
		expect(text).toContain("Desktop notifications");
		expect(text).toContain("When a watcher matches");
		expect(text).not.toContain("plan/index.ts");
	});

	test("switches section with Tab and keeps the extension focus", () => {
		const { component } = buildPanel({ items: [enabledItem("alpha"), enabledItem("beta")] });

		component.render(80);
		component.handleInput("j");
		expect(selectedLine(component)).toContain("beta");

		component.handleInput("\t");
		expect(component.render(80).join("\n")).toContain("No skills found.");

		component.handleInput("\t");
		expect(component.render(80).join("\n")).toContain("Setup (3)");

		component.handleInput("\t");
		expect(selectedLine(component)).toContain("beta");
	});

	test("keeps the focus on a settings row across a section switch", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		component.render(80);
		focusPanel(component, "Theme");
		component.handleInput("\t");
		component.handleInput("\t");
		component.handleInput("\t");

		expect(selectedLine(component)).toContain("Theme");
	});

	test("flips the scope from its row, and the whole list follows", () => {
		const { component, runtime } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			globalDoc: { notify: { enabled: true } },
		});

		component.render(80);
		expect(selectedLine(component)).toContain("Where changes are written");
		expect(component.render(80).join("\n")).toContain("Project");

		component.handleInput(" ");

		expect(runtime.scope()).toBe("global");
		const text = component.render(80).join("\n");
		expect(text).toContain("Global");
		expect(text).toContain("Startup screen");
		expect(text).not.toContain("scope:");
	});

	test("refuses the project scope in Settings when the project is untrusted", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")], section: "settings", trusted: false });

		component.handleInput(" ");

		const refused = component.render(80).join("\n");
		expect(runtime.scope()).toBe("global");
		expect(refused).toContain("Project is not trusted");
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

		focusPanel(component, "Desktop notifications");
		component.handleInput(" ");
		await waitFor(() => component.render(80).join("\n").includes("disk full"));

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

	test("keeps the reload marker when a short terminal sheds the fact block", async () => {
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
		await waitFor(() => component.render(80).join("\n").includes(" pending"));

		const lines = component.render(80);
		expect(lines.join("\n")).toContain(" pending");
		expect(lines.length).toBeLessThanOrEqual(12);
	});

	test("changes the focused setting with Space and marks the screen dirty", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: settings.surface });

		focusPanel(component, "Desktop notifications");
		component.handleInput(" ");
		await waitFor(() => settings.changes.length === 1);
		expect(settings.changes).toEqual(["project:notify.enabled"]);
		expect(settings.isDirty()).toBe(true);
		const text = component.render(80).join("\n");
		expect(text).toContain("On");
		expect(text).toContain(" pending");
	});

	test("opens the editor on a text row with Space, and Enter writes nothing", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			scope: "global",
			globalDoc: { team: { lead: "gavin" } },
			settings: settings.surface,
		});

		focusPanel(component, "Teammates");
		const idle = component.render(120).join("\n");
		component.handleInput("\r");
		await settle();
		await settle();

		// Enter is not a key of this screen: the row and the frame are unchanged.
		expect(settings.changes).toEqual([]);
		expect(component.render(120).join("\n")).toBe(idle);

		component.handleInput(" ");
		component.handleInput("x");
		expect(component.render(120).join("\n")).toContain("▏");
		expect(component.render(120).join("\n")).toContain("Esc cancel");
	});

	test("writes nothing for an app row in Project scope, and keeps it listed", async () => {
		const settings = fakeSettingsSurface();
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", settings: settings.surface });

		component.handleInput("j");
		component.handleInput(" ");
		await settle();

		// Startup screen only Pi's personal file can hold.
		expect(settings.changes).toEqual([]);
		const text = component.render(80).join("\n");
		expect(text).toContain("Startup screen");
		expect(text).not.toContain(" pending");
	});

	test("hints the scope key, the change key and the reset", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		const hint = component.render(140).at(-2) ?? "";
		expect(hint).toContain("Tab section");
		expect(hint).toContain("Space change");
		expect(hint).toContain("u reset");
		expect(hint).toContain("s scope");
		expect(hint).not.toContain("? keys");
	});

	test("flips the scope with s from a name-narrowed Extensions list", () => {
		const { component, runtime } = buildPanel({
			items: [enabledItem("alpha"), enabledItem("beta")],
			filter: "alpha",
		});

		component.render(80);
		expect(selectedLine(component)).toContain("alpha");
		expect(runtime.scope()).toBe("project");

		component.handleInput("s");

		expect(runtime.scope()).toBe("global");
		// The key flips the scope, not the list: the command's narrowing survives it, the
		// cursor stays on the same row, and the write the fact block names moves with it.
		const text = component.render(80).join("\n");
		expect(text).toContain("alpha only");
		expect(selectedLine(component)).toContain("alpha");
		expect(text).toContain(join("/agent", "settings.json"));
	});

	test("flips the scope with s from Skills", () => {
		const { component, runtime } = buildPanel({
			items: [],
			skills: [skillItem("pdf")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});

		component.render(80);
		component.handleInput("s");

		expect(runtime.scope()).toBe("global");
		expect(selectedLine(component)).toContain("pdf");
	});

	test("refuses s in an untrusted project from a list section", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")], trusted: false });

		component.handleInput("s");

		const refused = component.render(80).join("\n");
		expect(runtime.scope()).toBe("global");
		expect(refused).toContain("Project is not trusted; manage extensions in Global scope only.");
	});

	test("does not flip the scope while an editor owns the s key", () => {
		const settings = fakeSettingsSurface();
		const { component, runtime } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			globalDoc: { team: { lead: "gavin" } },
			settings: settings.surface,
		});

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		component.handleInput("s");

		// The caret claimed the key: it is a letter in a value, not the scope.
		expect(runtime.scope()).toBe("project");
		expect(component.render(120).join("\n")).toContain("▏");
	});

	test("names the file whose value is on screen, whatever the scope", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			app: { quietStartup: true },
		});

		focusPanel(component, "Startup screen");
		const text = component.render(120).join("\n");
		expect(text).toContain("Startup screen");
		// A row only Global writes names its scope and its file, whatever the screen shows.
		expect(text).toContain(`Global only · ${join("/agent", "settings.json")}`);
	});
});

describe("the range row's group", () => {
	test("names the heading above the first visible row", () => {
		const entries = settingEntries(settingViews(settingsSnapshot(), "global"), TEAM_INSTALLED);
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

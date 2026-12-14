/**
 * The Settings section of `PanelComponent`: changing, resetting, and reading a row,
 * its frame, the scope row above it, and the theme row's interaction.
 *
 * The catalogue behind it is `settings.test.ts`; the writer is
 * `settings-runtime.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
	buildPanel,
	enabledItem,
	focusPanel,
	pendingWrite,
	selectedLine,
} from "../../../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface, settingsSnapshot } from "../../../../../test/helpers/fixtures/settings.ts";
import { waitFor } from "../../../../../test/helpers/process.ts";
import type { Settings } from "../picker/types.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { type SettingsSurface } from "./settings-runtime.ts";

/** The selectable rows: the scope row above the catalogue, then one per setting. */
const SELECTABLE = MAX_SETTING_ROWS + 1;

describe("PanelComponent settings actions", () => {
	test("names the reset key, and has no key list to open", () => {
		const { component } = buildPanel({ items: [], section: "settings" });

		const text = component.render(140).join("\n");
		expect(text).toContain("u reset");
		expect(text).not.toContain("? keys");

		component.handleInput("?");
		expect(component.render(140).join("\n")).toBe(text);
	});

	test("resets the focused row and marks the screen saved", async () => {
		const { component } = buildPanel({
			items: [],
			section: "settings",
			scope: "global",
			globalDoc: { job: { wakeOnFinish: true } },
		});

		focusPanel(component, "Resume after a job");
		component.handleInput("u");
		await waitFor(() => component.render(80).join("\n").includes("not applied"));

		const text = component.render(80).join("\n");
		const row = text.split("\n").find((line) => line.includes("Resume after a job")) ?? "";
		// The value went back to its default, and the row says the change is not applied.
		expect(row).toContain("Off");
		expect(row).toContain("· pending");
	});

	test("shows a failed reset in the frame instead of behind it", async () => {
		const surface: SettingsSurface = {
			views: (scope) => settingViews(settingsSnapshot(), scope),
			change: async () => {},
			setValue: async () => false,
			reset: async () => {
				throw new Error("read-only file");
			},
			sectionDocument: () => undefined,
			isDirty: () => false,
			pending: () => [],
			markApplied: () => {},
		};
		const { component } = buildPanel({ items: [], section: "settings", settings: surface });

		focusPanel(component, "Startup screen");
		component.handleInput("u");
		await waitFor(() => component.render(80).join("\n").includes("read-only file"));

		expect(component.render(80).join("\n")).toContain("read-only file");
	});

	test("moves to the ends of the list with the kit's g and G", () => {
		const { component } = buildPanel({ items: [], section: "settings" });

		component.render(80);
		expect(selectedLine(component)).toContain("Where changes are written");

		component.handleInput("G");
		expect(selectedLine(component)).toContain("Teammates");

		component.handleInput("g");
		expect(selectedLine(component)).toContain("Where changes are written");

		component.handleInput("j");
		expect(selectedLine(component)).toContain("Startup screen");
	});

	test("names the global file for an inherited row and calls a default a default", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			section: "settings",
			rows: 40,
			globalDoc: { job: { wakeOnFinish: true } },
		});

		focusPanel(component, "Resume after a job");
		let text = component.render(140).join("\n");
		expect(text).toContain(`Inherited from Global · ${join("/agent", "bytefly.json")}`);

		focusPanel(component, "Snapshot before a turn");
		text = component.render(140).join("\n");
		expect(text).toContain(`Default · ${join("/proj", ".pi", "bytefly.json")}`);
		expect(text).not.toContain("Inherited from Global");
	});

	test("counts the rows it shows in the range row, the scope row included, in both scopes", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")], section: "settings", rows: 12 });

		const project = component.render(80).join("\n");
		expect(project).toContain(`of ${SELECTABLE}`);

		component.handleInput(" ");
		// Every scope lists the catalogue, so the count is the same on both layers.
		expect(component.render(80).join("\n")).toContain(`of ${SELECTABLE}`);
	});

	test("keeps the label and the caret while editing a long value on a narrow terminal", () => {
		const { component } = buildPanel({ items: [], section: "settings", globalDoc: { team: { lead: "gavin" } } });

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		component.handleInput("1234567890");

		const line = component.render(30).find((candidate) => candidate.startsWith("❯")) ?? "";
		expect(line).toContain("Teammates");
		expect(line).toContain("▏");
		expect(line).toContain("…");
	});

	test("fits an eight-row terminal in both scopes and while dirty", () => {
		for (const global of [false, true]) {
			const { component } = buildPanel({ items: [], section: "settings", rows: 8 });
			component.render(80);
			if (global) component.handleInput(" ");
			expect(component.render(80).length).toBeLessThanOrEqual(8);
		}

		const base = fakeSettingsSurface({ global: { notify: { enabled: true } } });
		const surface: SettingsSurface = {
			...base.surface,
			pending: () => [pendingWrite({ section: "settings", key: "theme" })],
		};
		const dirty = buildPanel({ items: [], section: "settings", rows: 8, settings: surface }).component;
		const lines = dirty.render(80);
		expect(lines.length).toBeLessThanOrEqual(8);
		expect(lines.join("\n")).toContain(" pending");
	});
});

describe("PanelComponent settings frame", () => {
	test("shows every curated setting and nothing that left the catalogue", () => {
		// Tall enough for the whole catalogue: at 96 columns the list scrolls a shorter terminal.
		const { component } = buildPanel({ items: [], section: "settings", rows: 40 });
		const text = component.render(96).join("\n");

		for (const gone of [
			"Notification title",
			"Probe timeout",
			"Rail glyph",
			"Base ref",
			"Snapshots kept",
			"Session budget",
		]) {
			expect(text, gone).not.toContain(gone);
		}
		expect(text).not.toContain(` of ${SELECTABLE}`);
		expect(text).toContain("Teammates");
	});

	test("scrolls the list on a 24-row terminal, saying how much it shows", () => {
		// Seventeen selectable rows, five headings and the scope row are taller than a 24-row
		// terminal, which is the trade the catalogue's cap states: the screen keeps its frame
		// and scrolls the list.
		const { component } = buildPanel({ items: [], section: "settings", rows: 24 });
		const lines = component.render(96);

		expect(lines.length).toBeLessThanOrEqual(24);
		expect(lines.join("\n")).toContain(`of ${SELECTABLE}`);
	});

	test("fits the whole catalogue on a terminal tall enough for it", () => {
		const { component } = buildPanel({ items: [], section: "settings", rows: 40 });
		const lines = component.render(96);

		expect(lines.join("\n")).not.toContain(` of ${SELECTABLE}`);
		expect(lines.join("\n")).toContain("Teammates");
		expect(lines.length).toBeLessThanOrEqual(40);
	});

	test("keeps a value beside its label on a wide terminal", () => {
		const { component } = buildPanel({ items: [], section: "settings" });
		const line = component.render(120).find((candidate) => candidate.includes("When a turn ends")) ?? "";

		const labelAt = line.indexOf("When a turn ends");
		const valueAt = line.indexOf("On");
		expect(labelAt).toBeGreaterThanOrEqual(0);
		expect(valueAt).toBeGreaterThan(labelAt);
		expect(visibleWidth(line)).toBeLessThanOrEqual(120);
	});

	test("spends two rows on the focused row's facts, at every width", () => {
		for (const width of [60, 120]) {
			const { component } = buildPanel({ items: [], section: "settings", rows: 40 });
			focusPanel(component, "Startup screen");
			const lines = component.render(width);
			const stored = lines.findIndex((line) => line.includes("Stored in"));

			expect({ width, stored: stored > 0 }).toEqual({ width, stored: true });
			expect({ width, about: (lines[stored + 1] ?? "").includes("About") }).toEqual({ width, about: true });
			// The line after the block is blank, and then the hint row: no third fact.
			expect(lines[stored + 2] ?? "").toBe("");
		}
	});
});

describe("the heading whose extension this install lacks", () => {
	test("says which extension is missing, and says nothing when the install has it", () => {
		const absent = buildPanel({ items: [], section: "settings", rows: 40 }).component.render(96).join("\n");
		expect(absent).toContain("Board (3) · not installed");
		expect(absent).toContain("Team (3) · not installed");

		const present = buildPanel({ items: [enabledItem("team")], section: "settings", rows: 40 })
			.component.render(96)
			.join("\n");
		expect(present).toContain("Board (3)");
		expect(present).toContain("Team (3)");
		expect(present).not.toContain("not installed");
	});

	test("leaves the rows under it listed, focusable, and writable", async () => {
		const { component } = buildPanel({ items: [], section: "settings", scope: "global" });

		focusPanel(component, "Who signs");
		component.handleInput(" ");
		await waitFor(() => component.render(80).join("\n").includes("· pending"));

		const text = component.render(80).join("\n");
		expect(text).toContain("Team (3) · not installed");
		// The row took the value: a row under a dead heading stays a row.
		expect(text).toContain("The lead signs for itself");
	});

	test("`/` plus `not installed` finds the six rows and no other", () => {
		const { component } = buildPanel({ items: [], section: "settings", rows: 40 });
		component.render(96);
		component.handleInput("/");
		for (const char of "not installed") component.handleInput(char);
		component.handleInput("\r");

		const text = component.render(96).join("\n");
		const served = ["Plan limit", "Execute limit", "Cards per session", "Who signs", "Spot-check waiver", "Teammates"];
		for (const label of served) expect(text, label).toContain(label);
		for (const gone of ["Setup", "Notifications", "Session", "Startup screen", "Currency", "Resume after a job"]) {
			expect(text, gone).not.toContain(gone);
		}
		// The headings that survived say why, and count only what they show.
		expect(text).toContain("Board (3) · not installed");
		expect(text).toContain("Team (3) · not installed");
	});
});

describe("PanelComponent theme setting", () => {
	test("renders the Theme row and cycles the resolved names in Global scope", async () => {
		const { component } = buildPanel({
			items: [],
			section: "settings",
			scope: "global",
			themes: ["system", "bytefly-dark", "bytefly-light"],
			app: { theme: "system" } as Settings,
		});

		focusPanel(component, "Theme");
		expect(component.render(80).join("\n")).toContain("Theme");

		component.handleInput(" ");
		await waitFor(() => component.render(80).join("\n").includes("bytefly-dark"));

		const after = component.render(80).join("\n");
		expect(after).toContain("bytefly-dark");
		expect(after).toContain(" pending");
	});
});

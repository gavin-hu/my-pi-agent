/**
 * What one row says, and what the focused row's two facts say under it: the
 * resource row grammar both list sections share, the settings row with its value
 * column, and `factRows` — the path, the write, and the one line the row above
 * cannot carry.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { coloringTheme, fakeTheme } from "../../../test/helpers/fakes.ts";
import { enabledItem, findRow, pendingWrite, skillIndex, textModel } from "../../../test/helpers/fixtures/panel.ts";
import type { PendingWrite } from "../picker/pending.ts";
import {
	documentFor,
	settingDescriptor,
	settingView,
	settingsSnapshot,
} from "../../../test/helpers/fixtures/settings.ts";
import type { PanelRow } from "./types.ts";
import { factRows, type FactPaths } from "./tui/facts.ts";
import { resourceRow, verdictColumn } from "./tui/list-view.ts";
import { editHints, settingLabelColumn, settingRow } from "./tui/settings-view.ts";

const PATHS: FactPaths = { scope: "global", cwd: "/proj", agentDir: "/agent" };

/** The two lines a resource row gets, at the width the list gives them. */
function block(row: PanelRow | undefined, options: { pending?: PendingWrite; width?: number; skill?: boolean } = {}) {
	return factRows({
		theme: fakeTheme,
		width: options.width ?? 80,
		section: options.skill === true ? "skills" : "extensions",
		row,
		pending: options.pending,
		paths: PATHS,
	});
}

describe("the resource row", () => {
	const model = textModel();

	test("draws the checkbox and the name", () => {
		const line = resourceRow(fakeTheme, 80, findRow(model, "plan"), false, 12);

		expect(line).toContain("◼");
		expect(line).toContain("plan");
		expect(line).not.toContain(GLYPHS.cross);
	});

	test("names the extension rather than its file", () => {
		expect(findRow(model, "plan").label).toBe("plan");
		expect(resourceRow(fakeTheme, 80, findRow(model, "plan"), false)).not.toContain("index.ts");
	});

	test("accents the focused name and dims a disabled one", () => {
		const focused = resourceRow(coloringTheme, 80, findRow(model, "plan"), true, 12);
		const disabled = resourceRow(coloringTheme, 80, findRow(model, "memory"), false, 12);

		expect(focused).toContain("[accent]");
		expect(focused).toContain("plan");
		expect(disabled).toContain("◻");
		expect(disabled).toContain("off");
	});

	test("keeps a clean row quiet and gives the verdict a column of its own", () => {
		const clean = findRow(model, "todo");
		const verdicts = verdictColumn(model.rows);

		expect(resourceRow(fakeTheme, 80, clean, false, verdicts)).not.toContain(GLYPHS.cross);
		// Every verdict starts at the same column, which is what makes the column
		// readable down; the name is padded to it rather than trailed by spaces.
		expect(verdicts).toBeGreaterThan(0);
		const line = resourceRow(fakeTheme, 80, findRow(model, "plan"), false, verdicts);
		expect(line).toContain("plan");
	});
});

describe("the focused row's facts", () => {
	test("draws two lines at every width", () => {
		for (const width of [40, 80, 120]) {
			const lines = block(findRow(textModel(), "plan"), { width });

			expect({ width, lines: lines.length }).toEqual({ width, lines: 2 });
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});

	test("names the path and the write the key makes", () => {
		const lines = block(findRow(textModel(), "plan")).join("\n");

		expect(lines).toContain("Path");
		expect(lines).toContain("Writes");
		expect(lines).toContain("packages[npm:pkg] extensions +plan/index.ts");
		// The file a toggle lands in is the scope's, built with the platform's joiner.
		expect(lines).toContain(join("/agent", "settings.json"));
	});

	test("says nothing twice: the block has no name, source, or state line", () => {
		const lines = block(findRow(textModel(), "plan")).join("\n");

		expect(lines).not.toContain("Source");
		expect(lines).not.toContain("State");
		expect(lines).not.toContain("enabled");
	});

	test("states the transition while a write is waiting", () => {
		const lines = block(findRow(textModel(), "plan"), { pending: pendingWrite() }).join("\n");

		expect(lines).toContain("Pending off → on, saved, not applied");
		// A row with nothing waiting says nothing about a reload.
		expect(block(findRow(textModel(), "plan")).join("\n")).not.toContain("Pending");
	});

	test("paints the transition as a warning, not as meta", () => {
		const line = factRows({
			theme: coloringTheme,
			width: 80,
			section: "extensions",
			row: findRow(textModel(), "plan"),
			pending: pendingWrite(),
			paths: PATHS,
		}).join("\n");

		expect(line).toContain("[warning]");
	});

	test("names why Pi refused a skill file, in place of the write", () => {
		const skills = skillIndex({
			"/agent/skills/broken/SKILL.md": {
				name: "broken",
				description: "",
				modelHidden: false,
				problem: "missing description",
			},
		});
		const row: PanelRow = {
			key: "auto:/agent/skills/broken/SKILL.md",
			item: enabledItem("broken"),
			label: "broken",
			group: "auto",
			skill: skills.get("/agent/skills/broken/SKILL.md"),
		};
		const lines = block(row, { skill: true }).join("\n");

		expect(lines).toContain("Problem");
		expect(lines).toContain("missing description");
		expect(lines).not.toContain("Writes");
	});

	test("keeps a skill that loads on the write line", () => {
		const row: PanelRow = {
			key: "auto:/agent/skills/pdf/SKILL.md",
			item: enabledItem("pdf"),
			label: "pdf",
			group: "auto",
			skill: { name: "pdf", description: "Reads PDFs.", modelHidden: false },
		};
		const lines = block(row, { skill: true }).join("\n");

		expect(lines).toContain("Writes");
		expect(lines).toContain("skills +");
	});

	test("keeps both ends of a path too long for the row", () => {
		const line = block(findRow(textModel(), "plan"), { width: 40 })[0] ?? "";

		expect(line).toContain("…");
		expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});
});

describe("the settings row", () => {
	const snapshot = settingsSnapshot({ app: { quietStartup: true, theme: "bytefly-dark" } });
	const views = ["byteflyUi", "theme", "notify.enabled", "board.wip.plan"].map((id) =>
		settingView(snapshot, "global", id),
	);

	test("draws a checkbox for a boolean and no box for a text row", () => {
		const boolean = settingRow(fakeTheme, 80, settingView(snapshot, "global", "byteflyUi"), false, undefined, 0);
		const text = settingRow(fakeTheme, 80, settingView(snapshot, "global", "board.wip.plan"), false, undefined, 0);

		expect(boolean).toContain("◼");
		expect(boolean).toContain("Startup screen");
		expect(boolean).toContain("On");
		expect(text).toContain("Plan limit");
		expect(text).toContain("3");
		expect(text).not.toContain("◻");
	});

	test("puts every value in one column, measured from the labels on screen", () => {
		const column = settingLabelColumn(views, 80);
		const lines = views.map((view, index) =>
			settingRow(fakeTheme, 80, view, index === 0, undefined, column).replace("❯ ", "  "),
		);
		const starts = lines.map((line) => line.indexOf(views[lines.indexOf(line)]?.valueLabel ?? ""));

		expect(new Set(starts).size).toBe(1);
		expect(column).toBeGreaterThan(0);
	});

	test("accents the focused row's label", () => {
		const line = settingRow(coloringTheme, 80, settingView(snapshot, "global", "theme"), true, undefined, 12);

		expect(line).toContain("[accent]");
		expect(line).toContain("Theme");
	});

	test("keeps the label and the caret while editing a long value at a narrow width", () => {
		const line = settingRow(
			fakeTheme,
			40,
			settingView(snapshot, "global", "board.wip.plan"),
			true,
			{ buffer: "123456789012345", caret: 15 },
			12,
		);

		expect(line).toContain("Plan limit");
		expect(line).toContain("▏");
		expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});

	test("names the editor's three keys", () => {
		expect(editHints()).toEqual(["Esc cancel", "←/→ caret", "Enter save"]);
	});
});

describe("the settings facts", () => {
	const snapshot = settingsSnapshot({
		app: { theme: "bytefly-dark" },
		global: { notify: { enabled: true } },
		project: documentFor(settingDescriptor("board.wip.plan"), 4),
	});

	test("names the file and what the setting does", () => {
		const view = settingView(snapshot, "global", "theme");
		const lines = factRows({
			theme: fakeTheme,
			width: 200,
			section: "settings",
			setting: view,
			paths: PATHS,
		}).join("\n");

		expect(lines).toContain("Stored in");
		expect(lines).toContain("About");
		expect(lines).toContain(view.description);
		// The path is data: the file is built with the platform's joiner, so the
		// assertion has to be too, or it passes on macOS and fails on Windows.
		expect(lines).toContain(join("/agent", "settings.json"));
	});

	test("names an inherited project value and its file", () => {
		const view = settingView(snapshot, "project", "notify.enabled");
		const lines = factRows({
			theme: fakeTheme,
			width: 200,
			section: "settings",
			setting: view,
			paths: { ...PATHS, scope: "project" },
		}).join("\n");

		expect(lines).toContain("Inherited from Global");
		expect(lines).toContain(join("/agent", "bytefly.json"));
	});

	test("keeps a pending change in place of the description", () => {
		const view = settingView(snapshot, "global", "theme");
		const lines = factRows({
			theme: fakeTheme,
			width: 200,
			section: "settings",
			setting: view,
			pending: pendingWrite({
				section: "settings",
				key: "theme",
				label: "Theme",
				from: "bytefly-dark",
				to: "bytefly-light",
			}),
			paths: PATHS,
		}).join("\n");

		expect(lines).toContain("Pending bytefly-dark → bytefly-light");
		expect(lines).not.toContain("About");
	});
});

describe("the scope row's facts", () => {
	const facts = (scope: "global" | "project"): string =>
		factRows({ theme: fakeTheme, width: 200, section: "settings", scopeRow: true, paths: { ...PATHS, scope } }).join(
			"\n",
		);

	test("names the file a change lands in, in each scope", () => {
		expect(facts("project")).toContain(join("/proj", ".pi", "bytefly.json"));
		expect(facts("global")).toContain(join("/agent", "bytefly.json"));
	});

	test("draws two lines and says what the choice means", () => {
		const lines = factRows({
			theme: fakeTheme,
			width: 200,
			section: "settings",
			scopeRow: true,
			paths: PATHS,
		});

		expect(lines).toHaveLength(2);
		expect(lines.join("\n")).toContain("both land in this scope");
	});
});

/**
 * `PanelComponent`'s frames: the docked screen, its headline and hint rows, and
 * the Extensions and Skills lists.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";
import { coloringTheme } from "../../../test/helpers/fakes.ts";
import { SKILLS_INDEX, buildPanel, enabledItem, selectedLine } from "../../../test/helpers/fixtures/panel.ts";
import { makeItem, skillItem } from "../../../test/helpers/fixtures/picker.ts";
import { settle } from "../../../test/helpers/process.ts";

describe("PanelComponent rendering", () => {
	test("draws the Bytefly header and a checkbox column", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		const lines = component.render(60);
		expect(lines[0]).toContain("Bytefly");
		expect(lines.join("\n")).toContain(GLYPHS.boxOn);
	});

	test("renders no glyph and no verdict for a clean item", () => {
		const { component } = buildPanel({ items: [enabledItem("memory")] });

		const text = component.render(80).join("\n");
		expect(text).toContain("memory/index.ts");
		expect(text).not.toContain(GLYPHS.check);
		expect(text).not.toContain("ok");
	});

	test("keeps every line inside the width at 44, 64, and 96", () => {
		const items = Array.from({ length: 12 }, (_, index) => enabledItem(`ext-${String(index).padStart(2, "0")}`));
		for (const width of [44, 64, 96]) {
			const { component } = buildPanel({ items });
			for (const line of component.render(width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("keeps every line within the width in all sections at 80, 48, and 40", () => {
		for (const section of ["extensions", "skills", "settings"] as const) {
			const { component } = buildPanel({ items: [enabledItem("plan")], section });
			for (const width of [80, 48, 40]) {
				for (const line of component.render(width)) {
					expect(visibleWidth(line)).toBeLessThanOrEqual(width);
				}
			}
		}
	});

	test("fits the terminal height, collapsing the detail pane when rows run out", () => {
		const items = Array.from({ length: 12 }, (_, index) => enabledItem(`ext-${String(index).padStart(2, "0")}`));
		for (const rows of [10, 14, 24, 40]) {
			const { component } = buildPanel({ items, rows });
			expect(component.render(80).length).toBeLessThanOrEqual(rows);
		}
	});

	test("keeps the section counts on the tabs at every width", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
		});
		expect(component.render(96).join("\n")).toContain("Extensions 2");
		expect(component.render(44).join("\n")).toContain("Extensions 2");
		expect(component.render(96).join("\n")).toContain("scope: Project");
		expect(component.render(44).join("\n").includes("Extensions 2")).toBe(true);
	});

	test("narrows the screen to one extension", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
			filter: "plan",
		});

		const text = component.render(80).join("\n");
		expect(text).toContain("plan only");
		expect(text).toContain("plan");
		expect(text).not.toContain("todo");
	});

	test("flips the Enter hint with the focused row", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
		});

		expect(component.render(96).join("\n")).toContain("Enter detail");
		component.handleInput("\r");
		expect(component.render(96).join("\n")).toContain("Enter collapse");
		component.handleInput("j");
		expect(component.render(96).join("\n")).toContain("Enter detail");
	});

	test("shows a row's resource path in the detail pane", () => {
		const { component } = buildPanel({ items: [enabledItem("memory")] });
		expect(component.render(80).join("\n")).toContain("/pkg/extensions/memory/index.ts");
	});

	test("accents the focused row and dims a disabled row", () => {
		const { component } = buildPanel({
			items: [enabledItem("alpha"), enabledItem("zulu", false)],
			theme: coloringTheme,
		});
		const text = component.render(60).join("\n");
		expect(text).toContain("[accent]alpha");
		expect(text).toContain("[dim]zulu");
	});

	test("reports an empty result", () => {
		const { component } = buildPanel({ items: [] });
		expect(component.render(60).join("\n")).toContain("No extensions found.");
	});
});

describe("PanelComponent skills", () => {
	test("draws one vertical row per skill under its group heading", () => {
		const { component } = buildPanel({
			items: [],
			skills: [skillItem("pdf"), skillItem("quiet")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});
		const lines = component.render(80);
		const rows = lines.filter((line) => line.includes("◼") || line.includes("◻"));
		const pdf = rows.filter((line) => line.includes("pdf"));
		const quiet = rows.filter((line) => line.includes("quiet"));

		expect(rows).toHaveLength(2);
		expect(pdf).toHaveLength(1);
		expect(quiet).toHaveLength(1);
		expect(pdf[0]).not.toBe(quiet[0]);
		expect(lines.join("\n")).toContain("Skills 2");
		expect(lines.join("\n")).toContain("User");
	});

	test("shows the description, the hidden verdict, and a refusal", () => {
		const { component } = buildPanel({
			items: [],
			skills: [skillItem("pdf")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});
		const text = component.render(120).join("\n");
		expect(text).toContain("/agent/skills/pdf/SKILL.md");
		expect(text).toContain("Extract text and tables from PDF files.");

		const hidden = buildPanel({
			items: [],
			skills: [skillItem("quiet")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		}).component;
		expect(hidden.render(120).join("\n")).toContain("hidden");

		const broken = buildPanel({
			items: [],
			skills: [skillItem("broken")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		}).component;
		const refused = broken.render(120).join("\n");
		expect(refused).toContain("not loaded");
		expect(refused).toContain("missing description");
	});

	test("toggles the focused skill into the skills array of the open scope", async () => {
		const { component, projectStore } = buildPanel({
			items: [],
			skills: [skillItem("pdf")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});
		component.render(80);

		component.handleInput(" ");
		await settle();
		await settle();

		// Project is the scope the screen opens on, so the skill is written there.
		expect(projectStore.calls.setProjectSkillPaths.at(-1)).toEqual([
			"/agent/skills/pdf/SKILL.md",
			"-/agent/skills/pdf/SKILL.md",
		]);
		expect(projectStore.calls.setSkillPaths).toEqual([]);
		expect(component.render(80).join("\n")).toContain("off");
	});

	test("writes a project override, then clears it with x", async () => {
		const { component, projectStore } = buildPanel({
			items: [],
			skills: [skillItem("pdf")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});
		component.render(80);

		component.handleInput(" ");
		await settle();
		await settle();
		expect(projectStore.calls.setProjectSkillPaths.at(-1)).toEqual([
			"/agent/skills/pdf/SKILL.md",
			"-/agent/skills/pdf/SKILL.md",
		]);

		component.handleInput("u");
		await settle();
		await settle();
		expect(projectStore.calls.setProjectSkillPaths.at(-1)).toEqual([]);
	});

	test("jumps groups and keeps the focus on a row identity", () => {
		const other = makeItem({
			path: "/other/skills/next/SKILL.md",
			metadata: { source: "auto", scope: "user", origin: "top-level", baseDir: "/other" },
		});
		const { component } = buildPanel({
			items: [],
			skills: [skillItem("pdf"), other],
			skillIndex: SKILLS_INDEX,
			section: "skills",
		});
		component.render(80);
		expect(selectedLine(component)).toContain("pdf");

		component.handleInput("]");
		expect(selectedLine(component)).toContain("next");
	});

	test("names skills in the untrusted-project refusal", () => {
		const { component } = buildPanel({
			items: [],
			skills: [skillItem("pdf")],
			skillIndex: SKILLS_INDEX,
			section: "skills",
			trusted: false,
		});

		component.handleInput("s");

		expect(component.render(80).join("\n")).toContain("manage skills in Global scope only");
	});

	test("reads the skill index once on first show", () => {
		let loads = 0;
		const { component } = buildPanel({
			items: [enabledItem("plan")],
			skills: [skillItem("pdf")],
			skillIndex: () => {
				loads += 1;
				return SKILLS_INDEX();
			},
			section: "skills",
		});

		component.prime();
		expect(loads).toBe(1);
		component.render(80);
		component.render(80);
		expect(loads).toBe(1);
	});

	test("reports an empty skill list with its own label", () => {
		const { component } = buildPanel({ items: [], section: "skills" });
		expect(component.render(80).join("\n")).toContain("No skills found.");
	});
});

describe("what Enter shows on a resource row", () => {
	test("names the write in the pane, and the page once the row grows", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });
		const wide = component.render(120).join("\n");

		expect(wide).toContain("Writes");
		// The fact pane is 50 columns at this terminal, so the pattern is marked cut — the
		// package, the list, the sign and the pattern's head all survive.
		expect(wide).toContain("packages[npm:pkg] extensions +plan/i");
		expect(wide).toContain("Stored in");
		expect(wide).toContain(".pi/settings.json");
		expect(wide).not.toContain("docs/extensions/plan.md");

		component.handleInput("\r");
		const expanded = component.render(120).join("\n");
		expect(expanded).toContain("Doc");
		expect(expanded).toContain("docs/extensions/plan.md");
	});

	test("grows the block under the list too, rather than only renaming the hint", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });
		const collapsed = component.render(80).join("\n");
		expect(collapsed).toContain("packages[npm:pkg] extensions +plan/index.ts");

		component.handleInput("\r");
		const expanded = component.render(80).join("\n");

		expect(expanded).not.toBe(collapsed);
		expect(expanded).toContain("Stored in");
		expect(expanded).toContain("docs/extensions/plan.md");
	});
});

test("folds in the section the extension owns, and no other", () => {
	const doc = { board: { notices: false } };
	const board = buildPanel({ items: [enabledItem("board")], scope: "global", globalDoc: doc });
	expect(board.component.render(120).join("\n")).not.toContain("── board");

	board.component.handleInput("\r");
	const grown = board.component.render(120).join("\n");
	expect(grown).toContain("── board");
	expect(grown).toContain('"notices": false');

	// A row whose name is no section shows none, even when the document holds another.
	const plan = buildPanel({ items: [enabledItem("plan")], scope: "global", globalDoc: doc });
	plan.component.handleInput("\r");
	expect(plan.component.render(120).join("\n")).not.toContain("── board");
});

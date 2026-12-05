/**
 * `PanelComponent`'s frames: the docked screen, its header, tabs, two-line fact block
 * and hint row, and the Extensions and Skills lists.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { coloringTheme } from "../../../test/helpers/fakes.ts";
import { SKILLS_INDEX, buildPanel, enabledItem, selectedLine } from "../../../test/helpers/fixtures/panel.ts";
import { makeItem, skillItem } from "../../../test/helpers/fixtures/picker.ts";
import { settle } from "../../../test/helpers/process.ts";
import { panelRows } from "./tui/frame.ts";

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

	test("fills the dock's slot and keeps the hint row at every size", () => {
		const items = Array.from({ length: 12 }, (_, index) => enabledItem(`ext-${String(index).padStart(2, "0")}`));
		for (const rows of [8, 10, 14, 24, 40]) {
			// The mount hands the panel the terminal less the footer, which is the slot Pi gives it.
			const { component } = buildPanel({ items, rows: panelRows(rows) });
			const lines = component.render(80);
			expect({ rows, fits: lines.length <= rows }).toEqual({ rows, fits: true });
			// With room for the chrome the slot itself is the bound: two rows of the terminal are
			// the footer's, and the panel stops above them rather than drawing into them.
			if (rows >= 14) expect(lines.length).toBeLessThanOrEqual(panelRows(rows)!);
			expect({ rows, hint: lines.some((line) => line.includes("Esc close")) }).toEqual({ rows, hint: true });
		}
	});

	test("keeps the section counts on the tabs at every width", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
		});
		expect(component.render(96).join("\n")).toContain("Extensions 2");
		expect(component.render(44).join("\n")).toContain("Extensions 2");
		// The scope is a row of the Settings list now, not a chip on this row.
		expect(component.render(96).join("\n")).not.toContain("scope:");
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

	test("names the six actions in the hint row, and nothing else", () => {
		const { component } = buildPanel({
			items: [enabledItem("plan"), enabledItem("todo")],
		});
		const hint = component.render(96).at(-2) ?? "";

		expect(hint).toContain("Esc close");
		expect(hint).toContain("Space toggle");
		expect(hint).toContain("Tab section");
		expect(hint).toContain("/ filter");
		expect(hint).not.toContain("Enter");
		expect(hint).not.toContain("?");
	});

	test("shows a row's path and the write it makes, in two lines", () => {
		const { component } = buildPanel({ items: [enabledItem("memory")] });
		const lines = component.render(120);
		const path = lines.findIndex((line) => line.includes("/pkg/extensions/memory/index.ts"));
		const write = lines.findIndex((line) => line.includes("Writes"));

		expect(path).toBeGreaterThan(0);
		expect(write).toBe(path + 1);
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

	test("names the skill's file, its hidden verdict, and why Pi refused one", () => {
		const pdf = buildPanel({ items: [], skills: [skillItem("pdf")], skillIndex: SKILLS_INDEX, section: "skills" });
		expect(pdf.component.render(120).join("\n")).toContain("/agent/skills/pdf/SKILL.md");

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

	test("writes a project override, then clears it with u", async () => {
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

	test("moves to the last and first row with the kit's G and g", () => {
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

		component.handleInput("G");
		expect(selectedLine(component)).toContain("next");

		component.handleInput("g");
		expect(selectedLine(component)).toContain("pdf");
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

describe("what the fact block says about a resource", () => {
	test("names the write the key makes, and no page", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });
		const text = component.render(120).join("\n");

		expect(text).toContain("Writes");
		expect(text).toContain("packages[npm:pkg] extensions +plan");
		expect(text).not.toContain("docs/extensions/plan.md");
	});

	test("no key grows it: the block is two lines before and after every key", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });
		const before = component.render(120).join("\n");

		component.handleInput("\r");
		const after = component.render(120).join("\n");

		expect(after).toBe(before);
	});
});

/**
 * The frame, pinned.
 *
 * The panel is the screen this card rewrites most: it leaves its own walk for `placeScreen` plus a
 * padded body, and the only honest proof that nothing moved is the frame a reader gets. So the drawn
 * lines and the height are recorded here — taken before the conversion — and every non-blank line is
 * expected back, in order, at the width a dock has and at the width where the strip starts dropping.
 */
describe("the pinned frame", () => {
	const frame = (width: number): string[] => {
		const { component } = buildPanel({ items: [enabledItem("plan"), enabledItem("memory")] });
		return component.render(width).map((line) => stripTerminalSequences(line).replace(/\s+$/, ""));
	};

	test("draws the same lines and the same height at 80", () => {
		const lines = frame(80);
		expect(lines.length).toBe(24);
		expect(lines.filter((line) => line.trim() !== "")).toEqual([
			"Bytefly · Extensions ───────────────────────────────────────────────── all clear",
			"  Extensions 2 · Skills 0 · Settings 16",
			"  npm:pkg (user) (2)",
			"❯ ◼   memory",
			"  ◼   plan",
			"  Path       /pkg/extensions/memory/index.ts",
			"  Writes     packages[npm:pkg] extensions +memory/index.ts · .pi/settings.json",
			"  Esc close · Space toggle · Tab section · / filter · u reset",
			"────────────────────────────────────────────────────────────────────────────────",
		]);
	});

	test("draws the same lines and the same height at 40", () => {
		const lines = frame(40);
		expect(lines.length).toBe(24);
		expect(lines.filter((line) => line.trim() !== "")).toEqual([
			"Bytefly · Extensions ───────── all clear",
			"  Extensions 2 · Skills 0 · Settings 16",
			"  npm:pkg (user) (2)",
			"❯ ◼   memory",
			"  ◼   plan",
			"  Path       /pkg/extensio…mory/index.ts",
			"  Writes     packages[npm:pkg] extensio…",
			"  Esc close · Space toggle · Tab section",
			"────────────────────────────────────────",
		]);
	});
});

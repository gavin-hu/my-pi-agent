/**
 * The bytefly panel's merged row model and its text projection: the
 * extension/skill join with its health rule, and the listings, headlines, and
 * counts `/bytefly` prints outside the TUI.
 */

import { describe, expect, test } from "bun:test";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import {
	enabledItem,
	findRow,
	pathRow,
	skillIndex,
	textModel,
	userRow,
} from "../../../../../test/helpers/fixtures/panel.ts";
import { settingsSnapshot, settingView } from "../../../../../test/helpers/fixtures/settings.ts";
import { makeItem, packageExtension, skillItem } from "../../../../../test/helpers/fixtures/picker.ts";
import { resourceKey } from "../picker/resources.ts";
import {
	attentionSegments,
	formatHeadline,
	formatListing,
	formatRow,
	formatSettingsHeadline,
	formatSettingsListing,
	panelCounts,
	SKILL_NOUN,
	summarySegments,
} from "./format.ts";
import { buildPanelModel, buildSkillModel, extensionName, groupedEntryCount, installedExtensions } from "./join.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { PANEL_TABS, tabLabel } from "./tabs.ts";

describe("panel model", () => {
	test("takes the extension directory, not the display name", () => {
		expect(extensionName("/pkg/extensions/web-access/index.ts")).toBe("web-access");
		expect(extensionName("/agent/extensions/a.ts")).toBe("extensions");
	});

	test("reads the extensions a package install has, from either view", () => {
		const installed = installedExtensions([
			// An off extension is installed: presence is about the row, not the box.
			[packageExtension("team", false)],
			[packageExtension("job", true), userRow("sketch")],
		]);

		// The reader's own `~/.pi/extensions/sketch` is not the facet a heading is about.
		expect(installed).toEqual(new Set(["team", "job"]));
		expect(installedExtensions([[], []])).toEqual(new Set());
	});

	test("names a row for its extension only when one resource uses that directory", () => {
		const unique = buildPanelModel({ items: [enabledItem("file-read")], agentDir: "/agent" });
		expect(unique.rows[0]?.label).toBe("file-read");

		const shared = buildPanelModel({
			items: [enabledItem("plan"), userRow("plan", "extra.ts")],
			agentDir: "/agent",
		});
		expect(shared.rows.map((row) => row.label)).toEqual(["plan", "extra"]);
	});

	test("keeps only the rows `where` accepts and counts groups from what survives", () => {
		const items = [enabledItem("plan"), enabledItem("todo"), enabledItem("memory", false)];
		const model = buildPanelModel({
			items,
			agentDir: "/agent",
			where: (row) => row.item.enabled === true,
		});

		expect(model.rows.map((row) => row.label)).toEqual(["plan", "todo"]);
		expect(model.groups.map((group) => group.count)).toEqual([2]);
		// The section's height counts the heading as well as the rows under it.
		expect(groupedEntryCount(items, "/agent", "extensions")).toBe(4);
	});

	test("keys a flat item by its resource identity", () => {
		const item = pathRow("/agent/extensions/a.ts");
		const model = buildPanelModel({ items: [item], agentDir: "/agent" });

		expect(model.rows[0]?.key).toBe("auto:/agent/extensions/a.ts");
	});

	test("keeps distinct keys for flat items sharing a directory", () => {
		const first = pathRow("/agent/extensions/a.ts");
		const second = makeItem({
			path: "/pkg/extensions/b.ts",
			metadata: { source: "npm:pkg", origin: "package", scope: "user", baseDir: "/pkg/extensions" },
		});
		const model = buildPanelModel({
			items: [first, second],
			agentDir: "/agent",
		});

		expect(model.rows).toHaveLength(2);
		expect(new Set(model.rows.map((row) => row.key)).size).toBe(2);
	});

	test("preserves the picker's groups and order", () => {
		const model = buildPanelModel({
			items: [pathRow("/agent/extensions/a.ts"), enabledItem("plan")],
			agentDir: "/agent",
		});

		expect(model.groups).toHaveLength(2);
		expect(model.groups[0]?.label).toContain("npm:pkg");
		expect(model.rows.map((row) => row.item?.path)).toEqual([
			"/pkg/extensions/plan/index.ts",
			"/agent/extensions/a.ts",
		]);
		expect(model.rows[0]?.label).toBe("plan");
	});

	test("narrows to one extension directory and drops empty groups", () => {
		const model = buildPanelModel({
			items: [enabledItem("plan"), enabledItem("todo")],
			agentDir: "/agent",
			filter: "todo",
		});

		expect(model.rows).toHaveLength(1);
		expect(model.rows[0]?.label).toBe("todo");
		expect(model.groups.every((group) => group.count > 0)).toBe(true);
	});

	test("retains the focused row identity when a shared directory name is rebuilt", () => {
		const packagePlan = enabledItem("plan");
		const userPlan = userRow("plan", "extra.ts");
		const before = buildPanelModel({ items: [packagePlan, userPlan], agentDir: "/agent" });
		const planRows = before.rows.filter((row) => row.item && extensionName(row.item.path) === "plan");
		const focusedKey = planRows[1]?.key;
		expect(focusedKey).toBe(resourceKey(userPlan));

		const after = buildPanelModel({
			items: [enabledItem("alpha"), userPlan, packagePlan],
			agentDir: "/agent",
		});
		expect(after.rows.find((row) => row.key === focusedKey)?.item?.path).toBe(userPlan.path);
	});
});

describe("panel text projection", () => {
	test("counts rows and off extensions", () => {
		expect(panelCounts(textModel())).toEqual({ rows: 3, off: 1 });
	});

	test("states the scope and counts", () => {
		expect(formatHeadline(textModel(), "global")).toBe("bytefly: Global · 3 extensions · 1 off");
		expect(formatHeadline(textModel(), "global", { compact: true })).toBe("bytefly: Global · 3 ext · 1 off");
		expect(formatHeadline(textModel(), "project")).toContain("Project");
	});

	test("names a narrowed extension through the summary segments", () => {
		const narrowed = buildPanelModel({
			items: [enabledItem("plan")],
			agentDir: "/agent",
			filter: "plan",
		});
		expect(
			summarySegments(narrowed, "global", { filter: "plan" })
				.map((segment) => segment.text)
				.join(" · "),
		).toBe("Global · plan only");
		expect(formatHeadline(narrowed, "global")).toBe("bytefly: Global · 1 extension");
	});

	test("colors the headline by meaning: scope accent, counts meta", () => {
		expect(summarySegments(textModel(), "global").map((segment) => segment.color)).toEqual(["accent", "meta", "meta"]);
	});

	test("names the three sections in bar order", () => {
		expect(PANEL_TABS.map(tabLabel)).toEqual(["Extensions", "Skills", "Settings"]);
	});

	test("states the attention line, then what waits to be applied", () => {
		expect(attentionSegments({ rows: 3, off: 2 }, 0)).toEqual([{ text: "2 off", color: "faint" }]);
		expect(attentionSegments({ rows: 3, off: 0 }, 0)).toEqual([{ text: "all clear", color: "ok" }]);
		expect(attentionSegments({ rows: 3, off: 1 }, 2).map((segment) => segment.text)).toEqual(["1 off", "2 pending"]);
	});

	test("states the settings scope and count", () => {
		expect(formatSettingsHeadline("project", 16)).toBe("bytefly: Settings · Project · 16 settings");
	});

	test("renders a row with no verdict and no glyph", () => {
		const row = findRow(textModel([enabledItem("memory")]), "memory");

		expect(formatRow(row)).toContain("[x] memory");
		expect(formatRow(row)).not.toContain(GLYPHS.check);
		expect(formatRow(row)).not.toContain("ok");
	});

	test("reads an off row as off", () => {
		const off = buildPanelModel({
			items: [enabledItem("plan", false)],
			agentDir: "/agent",
		}).rows[0];
		if (!off) throw new Error("expected a row");

		expect(formatRow(off)).toContain("[ ] plan — off");
		expect(formatRow(off)).not.toContain(GLYPHS.disabled);
		expect(formatRow(off)).not.toContain("ok");
	});

	test("lists groups with a heading and each row's verdict", () => {
		const text = formatListing(textModel(), "global");
		expect(text.split("\n")[0]).toBe("bytefly: Global · 3 extensions · 1 off");
		expect(text).toContain("npm:pkg (user) (3)");
		expect(text).toContain("[x] plan");
		expect(text).toContain("[ ] memory — off");
		expect(text).not.toContain(GLYPHS.disabled);
	});

	test("lists skills with the skills noun and one verdict per row", () => {
		const model = buildSkillModel({
			items: [skillItem("pdf"), skillItem("quiet"), skillItem("broken")],
			index: skillIndex({
				"/agent/skills/pdf/SKILL.md": {
					name: "pdf-tools",
					description: "Read PDFs.",
					modelHidden: false,
				},
				"/agent/skills/quiet/SKILL.md": {
					name: "quiet",
					description: "By name only.",
					modelHidden: true,
				},
				"/agent/skills/broken/SKILL.md": {
					description: "",
					modelHidden: false,
					problem: "missing description",
				},
			}),
			agentDir: "/agent",
		});

		const text = formatListing(model, "global", { noun: SKILL_NOUN });
		expect(text.split("\n")[0]).toBe("bytefly: Global · 3 skills");
		expect(text).toContain("[x] pdf-tools");
		expect(text).toContain("quiet — hidden");
		expect(text).toContain(`${GLYPHS.warn} broken — not loaded`);
		expect(formatHeadline(model, "global", { noun: SKILL_NOUN })).toBe("bytefly: Global · 3 skills");
		expect(panelCounts(model)).toEqual({ rows: 3, off: 0 });
	});

	test("narrows skills by the name their file declares", () => {
		const model = buildSkillModel({
			items: [skillItem("pdf"), skillItem("quiet")],
			index: skillIndex({
				"/agent/skills/pdf/SKILL.md": { name: "pdf-tools", description: "Read PDFs.", modelHidden: false },
				"/agent/skills/quiet/SKILL.md": { name: "quiet", description: "By name only.", modelHidden: true },
			}),
			agentDir: "/agent",
			where: (row) => row.label === "pdf-tools",
		});

		expect(model.rows.map((row) => row.label)).toEqual(["pdf-tools"]);
		expect(model.groups.map((group) => group.count)).toEqual([1]);
	});

	test("reports an empty skill list with its own empty label", () => {
		const empty = buildSkillModel({ items: [], index: new Map(), agentDir: "/agent" });
		expect(formatListing(empty, "global", { noun: SKILL_NOUN, emptyLabel: "No skills found." })).toContain(
			"No skills found.",
		);
	});

	test("reports an empty result", () => {
		const empty = buildPanelModel({ items: [], agentDir: "/agent" });
		expect(formatListing(empty, "global")).toContain("No extensions found.");
	});

	test("lists settings flat, in screen order, with their values", () => {
		const views = settingViews(settingsSnapshot(), "global");
		const lines = formatSettingsListing("global", views).split("\n");

		expect(lines[0]).toBe(`bytefly: Settings · Global · ${MAX_SETTING_ROWS} settings`);
		expect(lines).toHaveLength(MAX_SETTING_ROWS + 1);
		expect(lines.join("\n")).not.toContain("Notifications (");
		for (const row of [
			"Startup screen: Off",
			"Theme: system",
			"Currency: CNY (¥)",
			"Desktop notifications: Off",
			"When a turn ends: On",
			"When the agent needs you: On",
			"When a job ends: On",
			"When a watcher matches: On",
			"Resume after a job: Off",
			"Snapshot before a turn: On",
			"Plan limit: 3",
			"Execute limit: 5",
			"Teammates: gavin, tom, jack, mike, sam",
		]) {
			expect(lines.join("\n"), row).toContain(row);
		}
	});

	test("sanitizes a settings label and value before printing it", () => {
		const view = {
			...settingView(settingsSnapshot(), "global", "byteflyUi"),
			label: "Bad\u001b[31m",
			valueLabel: "On\u0007",
		};
		const text = formatSettingsListing("global", [view]);

		expect(text).not.toContain("\u001b");
		expect(text).not.toContain("\u0007");
	});
});

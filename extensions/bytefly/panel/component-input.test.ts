/**
 * `PanelComponent`'s keys: the focused row's own action — a toggle, a cycle, a
 * scope or section switch — the click that focuses a row, and the keys that do
 * nothing while a filter or a refusal is in the way.
 */

import { describe, expect, test } from "bun:test";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";
import { coloringTheme, mouseEvent } from "../../../test/helpers/fakes.ts";
import { buildPanel, enabledItem, selectedLine } from "../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface } from "../../../test/helpers/fixtures/settings.ts";
import { makeItem } from "../../../test/helpers/fixtures/picker.ts";
import { settle } from "../../../test/helpers/process.ts";
import type { ResourceItem } from "../picker/types.ts";
import { TAB_ROW } from "./tui/hit.ts";
import { MAX_SETTING_ROWS } from "./settings.ts";
import { PanelComponent } from "./tui.ts";

describe("PanelComponent input", () => {
	test("navigation skips group headers", async () => {
		const { component, projectStore } = buildPanel({
			items: [enabledItem("plan"), makeItem({ path: "/agent/extensions/auto.ts" })],
		});

		component.handleInput("j");
		component.handleInput(" ");
		await settle();

		// The screen opens on Project, so the write is the project document's.
		expect(projectStore.calls.setProjectExtensionPaths.at(-1)).toContain("-/agent/extensions/auto.ts");
	});

	test("space toggles the focused item and marks the screen dirty", async () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		expect(component.render(60).join("\n")).not.toContain("Saved");
		component.handleInput(" ");
		await settle();
		await settle();

		expect(component.render(60).join("\n")).toContain("saved, not applied");
	});

	test("s warns instead of switching when the project is untrusted", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")], trusted: false });

		component.handleInput("s");

		expect(runtime.scope()).toBe("global");
		expect(component.render(80).join("\n")).toContain("not trusted");
	});

	test("s switches to Global scope when trusted, where the personal file is written", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")] });

		expect(runtime.scope()).toBe("project");
		component.handleInput("s");

		expect(runtime.scope()).toBe("global");
	});

	test("u clears the project override the toggle wrote", async () => {
		const item = makeItem({ path: "/agent/extensions/auto.ts" });
		const { component, projectStore } = buildPanel({ items: [item] });

		component.handleInput(" ");
		await settle();
		await settle();
		expect(projectStore.calls.setProjectExtensionPaths.at(-1)).toEqual([
			"/agent/extensions/auto.ts",
			"-/agent/extensions/auto.ts",
		]);

		component.handleInput("u");
		await settle();
		await settle();

		expect(projectStore.calls.setProjectExtensionPaths.at(-1)).toEqual([]);
		const row = component
			.render(80)
			.find((line) => line.includes("auto.ts") && (line.includes("◼") || line.includes("◻")));
		expect(row).toContain(GLYPHS.boxOn);
		expect(component.render(80).join("\n")).toContain("saved, not applied");
	});

	test("u explains a row with no project override and writes nothing", async () => {
		const { component, projectStore } = buildPanel({ items: [enabledItem("plan")] });

		component.handleInput("u");
		await settle();
		await settle();

		expect(projectStore.calls.setProjectExtensionPaths).toEqual([]);
		const text = component.render(80).join("\n");
		expect(text).toContain("No project override for plan/index.ts.");
		expect(text).not.toContain("Esc close");
	});

	test("names u in the help block, and never spends a hint on it", () => {
		const overridden = buildPanel({
			items: [makeItem({ path: "/proj/extensions/p.ts", metadata: { scope: "project" } })],
		});

		// Seven hints is the row's cap, and only some rows carry an override: the help block
		// names the verb so it does not read as a key that was dropped.
		expect(overridden.component.render(120).join("\n")).not.toContain("u inherit");
		overridden.component.handleInput("?");
		expect(overridden.component.render(120).join("\n")).toContain("Drop the Project override");
	});

	test("u on an inherited row writes nothing", () => {
		const { component, store, projectStore } = buildPanel({ items: [enabledItem("plan")] });

		component.handleInput("u");
		expect(store.calls.setExtensionPaths).toEqual([]);
		expect(projectStore.calls.setProjectExtensionPaths).toEqual([]);
	});

	test("Escape closes the screen", () => {
		const { component, closedCount } = buildPanel({ items: [enabledItem("plan")] });

		component.handleInput("\u001b");

		expect(closedCount()).toBe(1);
	});

	test("drops whole hint keys rather than truncating one", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		const narrow = component.render(44).join("\n");
		expect(narrow).toContain("Esc close");
		expect(narrow).not.toContain("s scope");
		expect(component.render(140).join("\n")).toContain("s scope");
	});

	test("focuses the row under a click", () => {
		const { component } = buildPanel({ items: [enabledItem("alpha"), enabledItem("beta")] });

		component.render(80);
		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: 10, y: 5 }))).toEqual({
			handled: true,
		});
		expect(selectedLine(component)).toContain("beta");

		component.handleMouse(mouseEvent({ type: "click", button: "left", x: 10, y: 4 }));
		expect(selectedLine(component)).toContain("alpha");
	});

	test("ignores a click on the frame or a group header", () => {
		const { component } = buildPanel({ items: [enabledItem("alpha"), enabledItem("beta")] });

		component.render(80);
		const before = selectedLine(component);
		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: 10, y: 0 }))).toBeUndefined();
		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: 10, y: 3 }))).toBeUndefined();
		expect(selectedLine(component)).toBe(before);
	});

	test("keeps the focus when two rows share a directory name and the list reorders", () => {
		let items: ResourceItem[] = [enabledItem("plan"), makeItem({ path: "/home/me/.pi/extensions/plan/extra.ts" })];
		const runtime = {
			scope: () => "global" as const,
			setScope: () => {},
			items: (kind: "extensions" | "skills") => (kind === "extensions" ? items : []),
			disabledCount: () => 0,
			projectAvailable: () => true,
			isDirty: () => false,
			pending: () => [],
			markApplied: () => {},
			toggle: async () => {},
			clearOverride: async () => {},
			onChange: () => () => {},
		};
		const component = new PanelComponent({
			runtime,
			settings: fakeSettingsSurface().surface,
			skills: () => new Map(),
			theme: coloringTheme,
			agentDir: "/agent",
			cwd: "/proj",
			viewportRows: 24,
			requestRender: () => {},
			onClose: () => {},
		});

		component.render(60);
		component.handleInput("j");
		expect(component.render(60).join("\n")).toContain("[accent]extra");

		items = [enabledItem("alpha"), enabledItem("plan"), makeItem({ path: "/home/me/.pi/extensions/plan/extra.ts" })];
		expect(component.render(60).join("\n")).toContain("[accent]extra");
	});

	test("switches section and scope from the cells the tab row drew", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });
		const tabs = component.render(120)[TAB_ROW] ?? "";
		// The column the name is drawn in, rather than a count this case would have to repeat.
		const settings = tabs.indexOf("Settings") + 1;
		const scope = tabs.indexOf("scope:") + 2;

		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: settings, y: TAB_ROW }))).toEqual({
			handled: true,
		});
		expect(component.render(120)[TAB_ROW]).toContain(`Settings ${MAX_SETTING_ROWS}`);

		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: scope, y: TAB_ROW }))).toEqual({
			handled: true,
		});
		expect(component.render(120)[TAB_ROW]).toContain("scope: Global");
	});

	test("toggles the row whose box was clicked", async () => {
		const { component } = buildPanel({ items: [enabledItem("plan"), enabledItem("todo")] });
		expect(component.render(120).join("\n")).not.toContain("saved");

		// Row 0 is the group heading, so the first resource sits at body row 4.
		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: 2, y: 4 }))).toEqual({
			handled: true,
		});
		await settle();
		await settle();

		expect(component.render(120).join("\n")).toContain("saved, not applied");
		// The same click off the box only moves the focus.
		expect(component.handleMouse(mouseEvent({ type: "click", button: "left", x: 20, y: 5 }))).toEqual({
			handled: true,
		});
		expect(selectedLine(component)).toContain("todo");
	});

	test("restores the pressed filter on Esc, and lets Ctrl+U clear it", () => {
		const { component } = buildPanel({ items: [enabledItem("plan"), enabledItem("todo")] });
		component.render(80);
		component.handleInput("/");
		for (const char of "plan") component.handleInput(char);
		component.handleInput("\r");
		expect(component.render(80).join("\n")).not.toContain("todo");

		// A second editor, narrowed further, then cancelled: the committed "plan" comes back.
		component.handleInput("/");
		component.handleInput("x");
		component.handleInput("\u001b");
		const restored = component.render(80).join("\n");
		expect(restored).toContain("plan");
		expect(restored).not.toContain("todo");

		// `Ctrl+U` is the key that clears the query, and it leaves nothing behind.
		component.handleInput("/");
		component.handleInput("\u0015");
		expect(component.render(80).join("\n")).toContain("todo");
	});
});

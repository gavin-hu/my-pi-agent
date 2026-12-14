/**
 * `PanelComponent`'s seven keys: the focused row's own action — a toggle, a change, the
 * scope — the section switch, the scope flip, the reset, the filter, and the keys that do
 * nothing while a filter or a refusal is in the way.
 *
 * No pointer path to assert: the screen has none, and a case here says so.
 */

import { describe, expect, test } from "bun:test";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { coloringTheme, mouseEvent } from "../../../../../test/helpers/fakes.ts";
import { buildPanel, enabledItem, selectedLine } from "../../../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface } from "../../../../../test/helpers/fixtures/settings.ts";
import { makeItem } from "../../../../../test/helpers/fixtures/picker.ts";
import { settle, waitFor } from "../../../../../test/helpers/process.ts";
import type { ResourceItem } from "../picker/types.ts";
import { installedExtensions } from "./join.ts";
import { PanelComponent } from "./tui.ts";

describe("PanelComponent input", () => {
	test("navigation skips group headers", async () => {
		const { component, projectStore } = buildPanel({
			items: [enabledItem("plan"), makeItem({ path: "/agent/extensions/auto.ts" })],
		});

		component.handleInput("j");
		component.handleInput(" ");
		await waitFor(() => projectStore.calls.setProjectExtensionPaths.length === 1);

		// The screen opens on Project, so the write is the project document's.
		expect(projectStore.calls.setProjectExtensionPaths.at(-1)).toContain("-/agent/extensions/auto.ts");
	});

	test("space toggles the focused item and marks it pending", async () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		expect(component.render(80).join("\n")).not.toContain("Pending");
		component.handleInput(" ");
		await waitFor(() => component.render(80).join("\n").includes("saved, not applied"));

		expect(component.render(80).join("\n")).toContain("saved, not applied");
	});

	test("space on the scope row flips it, and the fact line names the directory", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")], section: "settings" });

		expect(runtime.scope()).toBe("project");
		const project = component.render(80).join("\n");
		expect(project).toContain("Where changes are written");
		expect(project).toContain("Writes");

		component.handleInput(" ");

		expect(runtime.scope()).toBe("global");
		const global = component.render(80).join("\n");
		expect(global).toContain("Global");
		// The focus is on a stable key, so it survives the flip.
		expect(selectedLine(component)).toContain("Where changes are written");
	});

	test("space on the scope row warns instead of switching when the project is untrusted", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")], section: "settings", trusted: false });

		component.handleInput(" ");

		expect(runtime.scope()).toBe("global");
		expect(component.render(80).join("\n")).toContain("not trusted");
	});

	test("u clears the project override the toggle wrote", async () => {
		const item = makeItem({ path: "/agent/extensions/auto.ts" });
		const { component, projectStore } = buildPanel({ items: [item] });

		component.handleInput(" ");
		await waitFor(() => projectStore.calls.setProjectExtensionPaths.at(-1)?.length === 2);
		expect(projectStore.calls.setProjectExtensionPaths.at(-1)).toEqual([
			"/agent/extensions/auto.ts",
			"-/agent/extensions/auto.ts",
		]);

		component.handleInput("u");
		await waitFor(() => projectStore.calls.setProjectExtensionPaths.at(-1)?.length === 0);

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

	test("Escape widens a filtered list before it closes the screen", () => {
		const { component, closedCount } = buildPanel({ items: [enabledItem("plan"), enabledItem("todo")] });

		component.handleInput("/");
		for (const char of "plan") component.handleInput(char);
		component.handleInput("\r");
		expect(component.render(80).join("\n")).not.toContain("todo");

		component.handleInput("\u001b");
		expect(closedCount()).toBe(0);
		expect(component.render(80).join("\n")).toContain("todo");

		component.handleInput("\u001b");
		expect(closedCount()).toBe(1);
	});

	test("Tab switches section and wraps at both ends", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		expect(component.render(80).join("\n")).toContain("plan");
		component.handleInput("\t");
		expect(component.render(80).join("\n")).toContain("No skills found.");
		component.handleInput("\t");
		expect(component.render(80).join("\n")).toContain("Setup");
		component.handleInput("\t");
		expect(component.render(80).join("\n")).toContain("plan");
	});

	test("a retired key does nothing at all", () => {
		const { component, runtime } = buildPanel({ items: [enabledItem("plan")] });

		// `s` is not in this list: card 1565 bound it to the scope, and `keys.test.ts` carries
		// the reason it came back.
		const before = component.render(100).join("\n");
		for (const retired of ["?", "\r", "h", "l", "[", "]", "\u001b[C", "\u001b[D", "x"]) {
			component.handleInput(retired);
			expect({ retired, same: component.render(100).join("\n") === before }).toEqual({ retired, same: true });
		}
		expect(runtime.scope()).toBe("project");
	});

	test("drops whole hint keys rather than truncating one", () => {
		const { component } = buildPanel({ items: [enabledItem("plan")] });

		const narrow = component.render(40).join("\n");
		expect(narrow).toContain("Esc close");
		expect(narrow).not.toContain("/ filter");
		expect(component.render(140).join("\n")).toContain("/ filter");
	});

	test("the wheel moves the selection, like every other list", () => {
		// The panel used to own no pointer path at all; the base's is the one every docked screen has.
		const { component } = buildPanel({ items: [enabledItem("plan"), enabledItem("memory")] });
		const before = component.render(80).find((line) => line.includes("❯"));

		component.handleMouse(mouseEvent({ type: "wheel", wheelDelta: 1 }));

		expect(component.render(80).find((line) => line.includes("❯"))).not.toEqual(before);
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
			installed: installedExtensions([items]),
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

	test("restores the pressed filter on Esc in the editor", () => {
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
	});
});

/**
 * The value editor: the inline text row's key map, and the same editor driven
 * through `PanelComponent` — caret, clear, commit, cancel, the label's length cap,
 * and the runtime's refusals.
 */

import { describe, expect, test } from "bun:test";
import { buildPanel, focusPanel, selectedLine } from "../../../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface } from "../../../../../test/helpers/fixtures/settings.ts";
import { settle, waitFor } from "../../../../../test/helpers/process.ts";
import { type SettingsSurface } from "./settings-runtime.ts";
import { applyEditKey, type EditingState } from "./tui/editing.ts";
import type { PanelComponent } from "./tui.ts";

/** Clear the open editor, one Backspace at a time: `Ctrl+U` is not a key of this screen. */
function clear(component: PanelComponent, times: number): void {
	for (let step = 0; step < times; step += 1) component.handleInput("\u007f");
}

describe("panel text editing", () => {
	const state = (buffer: string, caret = buffer.length): EditingState => ({ id: "team.teammates", buffer, caret });

	test("Esc and Ctrl+C cancel and Enter commits", () => {
		expect(applyEditKey("\u001b", state("Pi"), 40)).toEqual({ kind: "cancel" });
		expect(applyEditKey("\u0003", state("Pi"), 40)).toEqual({ kind: "cancel" });
		expect(applyEditKey("\r", state("Pi"), 40)).toEqual({ kind: "commit" });
	});

	test("Backspace edits before the caret", () => {
		const middle = state("Pilot", 2);
		expect(applyEditKey("\u007f", middle, 40)).toEqual({
			kind: "update",
			state: { id: "team.teammates", buffer: "Plot", caret: 1 },
			changed: true,
		});
	});

	test("a Backspace at the start changes nothing", () => {
		expect(applyEditKey("\u007f", state("Pi", 0), 40)).toEqual({
			kind: "update",
			state: state("Pi", 0),
			changed: false,
		});
	});

	test("Left and Right clamp at the ends", () => {
		expect(applyEditKey("\u001b[D", state("Pi", 0), 40)).toEqual({
			kind: "update",
			state: state("Pi", 0),
			changed: false,
		});
		expect(applyEditKey("\u001b[C", state("Pi"), 40)).toEqual({ kind: "update", state: state("Pi"), changed: false });
		expect(applyEditKey("\u001b[D", state("Pi"), 40)).toEqual({
			kind: "update",
			state: state("Pi", 1),
			changed: true,
		});
	});

	test("leaves the keys it does not bind alone", () => {
		// Delete, Home/End and the emacs spellings were five more keys on a one-row editor; a
		// control character is not text and does not move the caret.
		for (const key of ["\u001b[3~", "\u001b[H", "\u001b[F", "\u0001", "\u0005", "\u0015"]) {
			expect({ key, action: applyEditKey(key, state("Pi"), 40) }).toEqual({
				key,
				action: { kind: "update", state: state("Pi"), changed: false },
			});
		}
	});

	test("inserts a printable character at the caret", () => {
		expect(applyEditKey("x", state("Pi", 1), 40)).toEqual({
			kind: "update",
			state: { id: "team.teammates", buffer: "Pxi", caret: 2 },
			changed: true,
		});
	});

	test("strips bracketed-paste markers", () => {
		expect(applyEditKey("\x1b[200~4.5\x1b[201~", state("Pi"), 40)).toEqual({
			kind: "update",
			state: state("Pi4.5"),
			changed: true,
		});
	});

	test("refuses control characters and text past the row's limit", () => {
		expect(applyEditKey("\u0007", state("Pi"), 40)).toEqual({ kind: "update", state: state("Pi"), changed: false });
		expect(applyEditKey("t", state("Pi"), 2)).toEqual({ kind: "update", state: state("Pi"), changed: false });
		expect(applyEditKey("t", state("Pi"), 3)).toEqual({
			kind: "update",
			state: state("Pit"),
			changed: true,
		});
	});

	test("refuses text on a row with no text rule", () => {
		expect(applyEditKey("x", state("Pi"), undefined)).toEqual({ kind: "update", state: state("Pi"), changed: false });
	});
});

describe("PanelComponent text editing", () => {
	test("opens the editor on a text row", () => {
		const { component } = buildPanel({ items: [], section: "settings", globalDoc: { team: { teammates: ["sam"] } } });

		focusPanel(component, "Teammates");
		component.handleInput(" ");

		const text = component.render(80).join("\n");
		expect(text).toContain("sam▏");
		expect(selectedLine(component)).toContain("sam▏");
	});

	test("Space opens the editor on the stored value, with the caret at its end", () => {
		const { component } = buildPanel({ items: [], section: "settings", globalDoc: { team: { teammates: ["sam"] } } });

		focusPanel(component, "Teammates");
		component.handleInput(" ");

		const text = component.render(80).join("\n");
		expect(text).toContain("sam▏");
		expect(text).toContain("About");
		expect(selectedLine(component)).toContain("sam▏");
	});

	test("typing and Enter store the value", async () => {
		const settings = fakeSettingsSurface({ global: { team: { teammates: ["gavin"] } } });
		const { component } = buildPanel({ items: [], section: "settings", settings: settings.surface });

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		clear(component, "gavin".length);
		component.handleInput("sam");
		component.handleInput("\r");
		await waitFor(() => settings.changes.includes("project:team.teammates=sam"));

		expect(settings.changes).toContain("project:team.teammates=sam");
		expect(component.render(80).join("\n")).toContain(" pending");
		expect(selectedLine(component)).toContain("sam");
		// The block names the reload the change asks for once it has the height for it.
		expect(component.render(120).join("\n")).toContain("saved, not applied");
	});

	test("Esc cancels without writing", async () => {
		const settings = fakeSettingsSurface({ global: { team: { teammates: ["gavin"] } } });
		const { component } = buildPanel({ items: [], section: "settings", settings: settings.surface });

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		component.handleInput("9");
		component.handleInput("\u001b");
		await settle();

		expect(settings.changes.filter((change) => change.includes("team.teammates"))).toEqual([]);
		expect(component.render(80).join("\n")).not.toContain("9▏");
	});

	test("keeps the editor open when the runtime refuses the value", async () => {
		const base = fakeSettingsSurface({ global: { team: { teammates: ["gavin"] } } });
		const refusing: SettingsSurface = { ...base.surface, setValue: async () => false };
		const { component } = buildPanel({ items: [], section: "settings", settings: refusing });

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		component.handleInput("9");
		component.handleInput("\r");
		await settle();
		await settle();

		expect(component.render(80).join("\n")).toContain("9▏");
	});

	test("inserts at the caret and refuses characters past the limit", () => {
		const { component } = buildPanel({ items: [], section: "settings", globalDoc: { board: { wip: { plan: 1 } } } });

		focusPanel(component, "Plan limit");
		component.handleInput(" ");
		component.handleInput("\u001b[D");
		component.handleInput("2");
		expect(component.render(80).join("\n")).toContain("2▏1");

		// The buffer stops at the row's own limit — two digits, the loader's own cap — so the
		// editor cannot hold a value the loader would slice.
		component.handleInput("\u001b[C");
		component.handleInput("\u001b[C");
		clear(component, 2);
		for (let step = 0; step < 10; step += 1) component.handleInput("9");
		const text = component.render(80).join("\n");
		expect(text).toContain("99▏");
		expect(text).not.toContain("999");
	});

	test("strips bracketed-paste markers from a pasted value", async () => {
		const settings = fakeSettingsSurface({ global: { team: { teammates: ["gavin"] } } });
		const { component } = buildPanel({ items: [], section: "settings", settings: settings.surface });

		focusPanel(component, "Teammates");
		component.handleInput(" ");
		clear(component, "gavin".length);
		component.handleInput("\x1b[200~a.b\x1b[201~");

		const text = component.render(80).join("\n");
		expect(text).toContain("a.b▏");
		expect(text).not.toContain("[200~");

		component.handleInput("\r");
		await waitFor(() => settings.changes.includes("project:team.teammates=a.b"));
		expect(settings.changes).toContain("project:team.teammates=a.b");
	});
});

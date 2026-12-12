import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { createFakePi, fakeTheme as theme, fakeTui, mouseEvent } from "../../../../../test/helpers/fakes.ts";
import { settle } from "../../../../../test/helpers/process.ts";
import { plainRule } from "@gavin-hu/pi-bytefly/lib/surface/tui/rules.ts";
import { notesOf } from "../../../../../test/helpers/fixtures/memory.ts";
import type { MemoryEntries } from "../format.ts";

/** What a case writes for a store: the texts, every one unattributed. */
type Fixture = { project: string[]; global: string[] };
import { createMemoryRuntime } from "../runtime.ts";
import { type MemoryPickerCallbacks, MemoryPickerComponent } from "./memory-picker.ts";
import { registerTools, TOOL_NAME } from "../tools.ts";

const tui = fakeTui(24);

interface RecordedCalls {
	add: Array<[string, string]>;
	update: Array<[string, string, string]>;
	forget: Array<[string, string]>;
	clear: string[];
}

/** In-memory store double with the same match semantics as the runtime. */
function makeCallbacks(initial: Fixture, trusted = true, overrides: Partial<MemoryPickerCallbacks> = {}) {
	const entries: MemoryEntries = { project: notesOf(initial.project), global: notesOf(initial.global) };
	const calls: RecordedCalls = { add: [], update: [], forget: [], clear: [] };
	const callbacks: MemoryPickerCallbacks = {
		entries: () => ({ project: [...entries.project], global: [...entries.global] }),
		trusted: () => trusted,
		add: async (scope, text) => {
			calls.add.push([scope, text]);
			if (entries[scope].some((note) => note.text === text)) return { changed: false, existing: text };
			entries[scope].push({ text });
			return { changed: true };
		},
		update: async (scope, from, to) => {
			const list = entries[scope];
			const at = list.findIndex((note) => note.text === from);
			if (at < 0) throw new Error(`No ${scope} memory note matches.`);
			list[at] = { text: to };
			calls.update.push([scope, from, to]);
			return true;
		},
		forget: async (scope, entry) => {
			const list = entries[scope];
			const at = list.findIndex((note) => note.text === entry);
			if (at < 0) throw new Error(`No ${scope} memory note matches.`);
			list.splice(at, 1);
			calls.forget.push([scope, entry]);
			return true;
		},
		clear: async (scope) => {
			const held = entries[scope].length > 0;
			entries[scope].splice(0, entries[scope].length);
			calls.clear.push(scope);
			return held;
		},
	};
	return { callbacks: { ...callbacks, ...overrides }, calls, entries };
}

function harness(initial: Fixture, trusted = true, overrides: Partial<MemoryPickerCallbacks> = {}) {
	const { callbacks, calls, entries } = makeCallbacks(initial, trusted, overrides);
	let closed = 0;
	const component = new MemoryPickerComponent(
		tui,
		theme,
		callbacks,
		() => {
			closed += 1;
		},
		() => {},
		() => tui.terminal?.rows,
	);
	return {
		render: (width = 70): string[] => component.render(width),
		text: (width = 70): string => component.render(width).join("\n"),
		input: (data: string): void => component.handleInput(data),
		mouse: (delta: number): unknown => component.handleMouse(mouseEvent({ type: "wheel", wheelDelta: delta })),
		closeCount: () => closed,
		calls,
		entries,
	};
}

/** The registered tool, with a runtime that never touches disk during rendering. */
function memoryTool() {
	const fake = createFakePi();
	registerTools(fake.pi, createMemoryRuntime(fake.pi));
	return fake.tools.get(TOOL_NAME);
}

describe("memory result rendering", () => {
	test("sanitizes a rejected call's error text", () => {
		const result = {
			content: [{ type: "text", text: "" }],
			details: {
				action: "list",
				scope: "project",
				project: [],
				global: [],
				changed: false,
				error: "bad\u001b[31mtext",
			},
		};
		const text = memoryTool()
			.renderResult(result, { expanded: false, isPartial: false }, theme, { lastComponent: undefined })
			.render(80)
			.join("\n");
		expect(text).toContain("bad");
		expect(text).not.toContain("\u001b");
	});
});

describe("MemoryPickerComponent render", () => {
	test("shows an empty state", () => {
		expect(harness({ project: [], global: [] }).text()).toContain("No notes stored yet");
	});

	test("lists project then global notes with a scope tag and selection marker", () => {
		const text = harness({ project: ["repo fact"], global: ["global fact"] }).text();
		expect(text).toContain("❯ project · repo fact");
		expect(text).toContain("global · global fact");
	});

	test("stays within the width in the editor too", () => {
		for (const width of [80, 40, 20, 12, 6]) {
			const h = harness({ project: ["Use bun"], global: [] });
			h.input("e");
			for (const line of h.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});

	test("sanitizes note text at the boundary", () => {
		const text = harness({ project: ["bad\u001b[31mtext"], global: [] }).text();
		expect(text).toContain("bad");
		expect(text).not.toContain("\u001b");
	});

	test("never exceeds the render width", () => {
		const h = harness({ project: ["p".repeat(200)], global: ["g".repeat(200)] });
		for (const width of [80, 40, 20, 10]) {
			for (const line of h.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});
});

/**
 * The summary row and the rows it costs.
 *
 * The strip of scopes rides the summary the frame already spends, so it may not buy a row of its
 * own: the published capture renders this screen at 100 by 11, and one more row of chrome is one
 * body row the picture loses. These two sizes are the measurement that decides the design, so they
 * are pinned before the strip exists.
 */
describe("MemoryPickerComponent frame", () => {
	test("names every scope with its count on the summary row", () => {
		const h = harness({ project: ["a", "b", "c"], global: ["d", "e"] });
		expect(h.text(100).split("\n")[1]).toBe("  All 5 · Project 3 · Global 2");
	});

	test("spends the capture's eleven rows, so the strip costs no row of its own", () => {
		const h = harness({ project: ["a", "b", "c"], global: ["d", "e"] });
		expect(h.render(100)).toHaveLength(11);
	});

	test("keeps the whole strip at the floor width of forty columns", () => {
		const h = harness({ project: ["a", "b", "c"], global: ["d", "e"] });
		expect(h.text(40).split("\n")[1]).toBe("  All 5 · Project 3 · Global 2");
	});

	test("names the scope on screen in the title rule, so the accent is not the only mark", () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		expect(h.text().split("\n")[0]).toContain("Memory · All");
		h.input("\t");
		expect(h.text().split("\n")[0]).toContain("Memory · Project");
	});
});

describe("MemoryPickerComponent navigation", () => {
	test("moves the selection with j/k and the wheel", () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		h.input("j");
		expect(h.text()).toContain("❯ global · global fact");
		h.input("k");
		expect(h.text()).toContain("❯ project · repo fact");
		h.mouse(1);
		expect(h.text()).toContain("❯ global · global fact");
	});

	test("g and G jump to the first and last note", () => {
		const h = harness({ project: ["a", "b", "c"], global: ["d"] });
		h.input("G");
		expect(h.text()).toContain("❯ global · d");
		h.input("g");
		expect(h.text()).toContain("❯ project · a");
	});

	test("moves the place with Tab, and back with Shift+Tab", () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		h.input("\t");
		expect(h.text()).toContain("Project 1");
		expect(h.text()).toContain("❯ repo fact");
		expect(h.text()).not.toContain("global fact");
		h.input("\t");
		expect(h.text()).toContain("❯ global fact");
		expect(h.text()).not.toContain("repo fact");
		h.input("\x1b[Z");
		expect(h.text()).toContain("repo fact");
	});

	test("leaves s to the list: it is not a key any more", () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		h.input("s");
		expect(h.text()).toContain("All 2");
		expect(h.text()).toContain("global · global fact");
	});

	test("brings each scope back to the row it left", () => {
		const h = harness({ project: ["a", "b", "c"], global: ["d", "e"] });
		h.input("j");
		h.input("j");
		expect(h.text()).toContain("❯ project · c");
		// A scope never visited opens on its first row rather than on the row All was left on.
		h.input("\t");
		expect(h.text()).toContain("❯ a");
		h.input("G");
		h.input("\t");
		expect(h.text()).toContain("❯ d");
		// Coming back is coming back to a place.
		h.input("\x1b[Z");
		expect(h.text()).toContain("❯ c");
		h.input("\x1b[Z");
		expect(h.text()).toContain("❯ project · c");
	});

	test("drops the scope tag on a scope's own tab", () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		expect(h.text()).toContain("❯ project · repo fact");
		h.input("\t");
		expect(h.text()).toContain("❯ repo fact");
		expect(h.text()).not.toContain("project ·");
	});

	test("names the store an empty scope would write to", () => {
		const h = harness({ project: ["repo fact"], global: [] });
		h.input("\t");
		h.input("\t");
		expect(h.text()).toContain("No global notes yet.");
		expect(h.text()).toContain("Press a to add one.");
	});

	test("closes on Escape", () => {
		const h = harness({ project: [], global: [] });
		h.input("\x1b");
		expect(h.closeCount()).toBe(1);
	});
});

describe("MemoryPickerComponent actions", () => {
	test("edits the focused note inline", async () => {
		const h = harness({ project: ["repo fact"], global: [] });
		h.input("e");
		expect(h.text()).toContain("Edit project");
		h.input("!");
		h.input("\r");
		await settle();
		expect(h.calls.update).toEqual([["project", "repo fact", "repo fact!"]]);
		expect(h.text()).toContain("Updated project note.");
	});

	test("cancels an edit on Escape without writing", () => {
		const h = harness({ project: ["repo fact"], global: [] });
		h.input("e");
		h.input("x");
		h.input("\x1b");
		expect(h.calls.update).toEqual([]);
		expect(h.text()).toContain("repo fact");
	});

	test("adds a note to the current scope", async () => {
		const h = harness({ project: [], global: [] });
		h.input("a");
		expect(h.text()).toContain("Add project");
		h.input("new note");
		h.input("\r");
		await settle();
		expect(h.calls.add).toEqual([["project", "new note"]]);
		expect(h.entries.project.map((note) => note.text)).toEqual(["new note"]);
	});

	test("rejects a blank note", async () => {
		const h = harness({ project: [], global: [] });
		h.input("a");
		h.input("   ");
		h.input("\r");
		await settle();
		expect(h.calls.add).toEqual([]);
		expect(h.text()).toContain("cannot be blank");
	});

	test("reports a duplicate add instead of storing it", async () => {
		const h = harness({ project: ["Use tabs"], global: [] });
		h.input("a");
		h.input("Use tabs");
		h.input("\r");
		await settle();
		expect(h.entries.project.map((note) => note.text)).toEqual(["Use tabs"]);
		expect(h.text()).toContain("Already remembered: Use tabs");
	});

	test("adds to the store of the row under the cursor, which is what All can offer", async () => {
		const h = harness({ project: ["repo fact"], global: ["global fact"] });
		h.input("j");
		h.input("a");
		expect(h.text()).toContain("Add global");
		h.input("\x1b");
		h.input("g");
		h.input("a");
		expect(h.text()).toContain("Add project");
	});

	test("forgets the focused note after a y/N confirm", async () => {
		const h = harness({ project: ["keep", "gone"], global: [] });
		h.input("j");
		h.input("d");
		expect(h.text()).toContain('Forget project note "gone"? y/N');
		h.input("n");
		expect(h.calls.forget).toEqual([]);
		h.input("d");
		h.input("y");
		await settle();
		expect(h.calls.forget).toEqual([["project", "gone"]]);
		expect(h.entries.project.map((note) => note.text)).toEqual(["keep"]);
	});
});

describe("MemoryPickerComponent clear", () => {
	test("x clears the focused note's store after a y/N confirm", async () => {
		const h = harness({ project: ["keep", "gone"], global: ["global fact"] });
		h.input("x");
		expect(h.text()).toContain("Clear project memory? 2 notes. This cannot be undone. y/N");
		h.input("n");
		expect(h.calls.clear).toEqual([]);
		h.input("x");
		h.input("y");
		await settle();
		expect(h.calls.clear).toEqual(["project"]);
		expect(h.entries.project.map((note) => note.text)).toEqual([]);
		expect(h.entries.global.map((note) => note.text)).toEqual(["global fact"]);
		expect(h.text()).toContain("Cleared project memory.");
	});

	test("names how many of the store's notes have expired", () => {
		const h = harness({ project: [], global: [] }, true, {
			entries: () => ({
				project: [{ text: "stale", kind: "status", expires: "2020-01-01T00:00:00.000Z" }, { text: "live" }],
				global: [],
			}),
		});
		h.input("x");
		expect(h.text()).toContain("Clear project memory? 2 notes, 1 expired.");
	});

	test("marks a status past its expiry in the row", () => {
		const h = harness({ project: [], global: [] }, true, {
			entries: () => ({
				project: [{ text: "stale", kind: "status", expires: "2020-01-01T00:00:00.000Z" }],
				global: [],
			}),
		});
		expect(h.text()).toContain("status expired");
	});

	test("m, p and r are not acts: the store is untouched", async () => {
		const h = harness({ project: ["one", "two"], global: [] });
		for (const key of ["m", "p", "r"]) h.input(key);
		await settle();
		expect(h.calls.clear).toEqual([]);
		expect(h.calls.forget).toEqual([]);
		expect(h.entries.project.map((note) => note.text)).toEqual(["one", "two"]);
	});
});

/**
 * The whole frame, as one value.
 *
 * The cases above drive the parts; this holds what a reader gets — the rule naming the store on
 * screen, the strip of scopes, the rows, the hints and the closing rule — at the width a dock has
 * and at the width where the strip starts dropping cells.
 */
describe("the assembled frame", () => {
	test("names the scope on the rule, keeps the strip, and closes on the rule at 80 and at 40", () => {
		const screen = harness({ project: ["the base owns the field"], global: ["a durable note"] });
		for (const width of [80, 40]) {
			const lines = screen.render(width);
			expect(lines[0]).toContain("Memory");
			expect(lines[0]).toContain("All");
			const strip = lines.find((line) => line.includes("All") && line.includes("Global")) ?? "";
			expect(strip).not.toBe("");
			expect(lines.join("\n")).toContain("the base owns the field");
			expect(stripTerminalSequences(lines.at(-2) ?? "")).toContain("Esc close");
			expect(lines.at(-1)).toBe(plainRule(theme, width));
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});
});

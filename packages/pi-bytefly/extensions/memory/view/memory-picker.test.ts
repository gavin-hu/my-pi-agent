import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import type { MemoryEntries, MemoryNote, MemoryScope } from "../types.ts";
import { MemoryPickerComponent } from "./memory-picker.ts";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");

const THEME = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

const TUI = {
	requestRender: () => {},
	terminal: { rows: 24, columns: 80 },
} as unknown as TUI;

interface EditorHandle {
	setText(text: string): void;
	handleInput(data: string): void;
}

class TestPicker extends MemoryPickerComponent {
	focusedKey(): string | undefined {
		const row = this.focusedRow;
		return row === undefined ? undefined : this.idOf(row);
	}

	openEditor(): EditorHandle | undefined {
		return this.field.openEditor as unknown as EditorHandle | undefined;
	}
}

function harness(
	entries: MemoryEntries,
	overrides: Partial<{
		add: (scope: MemoryScope, text: string) => Promise<{ changed: boolean; existing?: string; note?: MemoryNote }>;
		update: (
			scope: MemoryScope,
			from: string,
			to: string,
		) => Promise<{ changed: boolean; existing?: string; note?: MemoryNote }>;
	}> = {},
) {
	let live = entries;
	const calls = { add: 0, update: 0 };
	const component = new TestPicker(
		TUI,
		THEME,
		{
			entries: () => live,
			trusted: () => true,
			now: () => NOW,
			add: async (scope, text) => {
				calls.add += 1;
				if (overrides.add) return overrides.add(scope, text);
				const note: MemoryNote = { text, id: "new111", kind: "fact" };
				live = { ...live, [scope]: [...live[scope], note] };
				return { changed: true, note };
			},
			update: async (scope, from, to) => {
				calls.update += 1;
				if (overrides.update) return overrides.update(scope, from, to);
				const note: MemoryNote = { text: to, id: "bbb222", kind: "fact" };
				live = {
					...live,
					[scope]: live[scope].map((entry) => (entry.id === "bbb222" ? { ...entry, text: to } : entry)),
				};
				return { changed: true, note };
			},
			forget: async () => true,
			clear: async () => true,
		},
		() => {},
		() => {},
		() => 24,
	);
	return { component, calls };
}

async function settle(): Promise<void> {
	for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

describe("MemoryPickerComponent", () => {
	test("editing an id-bearing note keeps the cursor on it", async () => {
		const { component, calls } = harness({
			project: [
				{ text: "one", id: "aaa111", kind: "fact" },
				{ text: "two", id: "bbb222", kind: "fact" },
			],
			global: [],
		});
		component.render(80);
		component.handleInput("j");
		expect(component.focusedKey()).toBe("project\u0000bbb222");

		component.handleInput("e");
		const editor = component.openEditor();
		expect(editor).toBeDefined();
		editor?.setText("two edited");
		editor?.handleInput("\r");
		await settle();

		expect(calls.update).toBe(1);
		expect(component.focusedKey()).toBe("project\u0000bbb222");
		expect(component.render(80).join("\n")).toContain("two edited");
	});

	test("adding a note refocuses the new note by its minted id", async () => {
		const { component, calls } = harness({ project: [], global: [] });
		component.render(80);
		component.handleInput("a");
		const editor = component.openEditor();
		editor?.setText("fresh note");
		editor?.handleInput("\r");
		await settle();

		expect(calls.add).toBe(1);
		expect(component.focusedKey()).toBe("project\u0000new111");
	});

	test("a status with no expiry says so in its row", () => {
		const { component } = harness({
			project: [{ text: "standing", kind: "status" }],
			global: [],
		});
		expect(component.render(80).join("\n")).toContain("status no expiry");
	});

	test("the forget prompt clips by code point and keeps a surrogate pair whole", () => {
		const label = `${"a".repeat(38)}😀tail`;
		const { component } = harness({
			project: [{ text: label, kind: "fact" }],
			global: [],
		});
		component.render(80);
		component.handleInput("d");
		const text = component.render(80).join("\n");
		expect(text).toContain(`${"a".repeat(38)}😀…`);
	});
});

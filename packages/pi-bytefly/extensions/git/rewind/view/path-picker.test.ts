import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { PathPickerComponent } from "./path-picker.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const paths = [
	{ path: "src/a.ts", change: "modified" as const },
	{ path: "src/b.ts", change: "added" as const },
];

function mount(onClose: (selection?: string[]) => void = () => {}): PathPickerComponent {
	return new PathPickerComponent({
		paths,
		theme,
		onClose,
		requestRender: () => {},
	});
}

function lineFor(lines: string[], needle: string): string {
	const line = lines.find((candidate) => candidate.includes(needle));
	if (!line) throw new Error(`no rendered line contains ${needle}`);
	return line;
}

describe("rewind path picker", () => {
	test("draws a checkbox on every file row and starts selecting all", () => {
		const picker = mount();
		const lines = picker.render(60);
		expect(lineFor(lines, "src/")).toContain("2 files");
		expect(lineFor(lines, "a.ts")).toContain("◼");
		expect(lineFor(lines, "b.ts")).toContain("◼");
	});

	test("shows a partially selected directory as 1/2 with mixed file boxes", () => {
		const picker = mount();
		picker.render(60);
		picker.handleInput(" ");
		picker.handleInput("j");
		picker.handleInput(" ");
		const lines = picker.render(60);
		expect(lineFor(lines, "src/")).toContain("1/2");
		expect(lineFor(lines, "a.ts")).toContain("◼");
		expect(lineFor(lines, "b.ts")).toContain("◻");
		expect(lines.join("\n")).toContain("1 of 2 selected");
	});

	test("returns the chosen paths on Enter and undefined on Escape", () => {
		const chosen: Array<string[] | undefined> = [];
		const picker = mount((selection) => chosen.push(selection));
		picker.render(60);
		picker.handleInput(" ");
		picker.handleInput("j");
		picker.handleInput(" ");
		picker.handleInput("\r");
		expect(chosen).toEqual([["src/a.ts"]]);

		const cancelled: Array<string[] | undefined> = [];
		const second = mount((selection) => cancelled.push(selection));
		second.render(60);
		second.handleInput("\u001b");
		expect(cancelled).toEqual([undefined]);
	});

	test("keeps every line inside narrow and normal widths", () => {
		const picker = mount();
		for (const width of [20, 40, 80]) {
			const lines = picker.render(width);
			for (const line of lines) expect(visibleWidth(line), `${width}: ${line}`).toBeLessThanOrEqual(width);
		}
	});
});

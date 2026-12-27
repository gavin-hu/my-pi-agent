import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { RewindPoint } from "../state/timeline.ts";
import type { Snapshot } from "../types.ts";
import { RewindListComponent } from "./rewind-tui.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const snapshot: Snapshot = {
	id: "c-1",
	ref: "refs/pi/rewind/c-1",
	commit: "commit-1",
	reason: "auto",
	timestamp: 1_700_000_000_000,
	root: "/repo",
	head: "head-1",
	clean: false,
	includeUntracked: true,
	sessionId: "session-1",
	entryId: "entry-1",
};

const points: RewindPoint[] = [
	{
		entryId: "entry-2",
		prompt: `${"alpha ".repeat(20)}TAIL_MARKER`,
		summary: "alpha alpha alpha",
		timestamp: 1_700_000_000_000,
		snapshot,
	},
	{
		entryId: "entry-1",
		prompt: "second prompt",
		summary: "second prompt",
		timestamp: 1_699_999_000_000,
	},
];

function mount(onClose: (point?: RewindPoint) => void = () => {}): RewindListComponent {
	return new RewindListComponent({
		points,
		theme,
		onClose,
		requestRender: () => {},
	});
}

describe("rewind timeline screen", () => {
	test("focus block shows snapshot state and the sanitized prompt beyond the row label", () => {
		const lines = mount().render(80);
		const text = lines.join("\n");
		expect(text).toContain("code snapshot #c-1");
		expect(text).toContain("TAIL_MARKER");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
	});

	test("moving focus updates the snapshot detail", () => {
		const screen = mount();
		screen.render(60);
		screen.handleInput("j");
		const text = screen.render(60).join("\n");
		expect(text).toContain("conversation only");
	});

	test("Enter chooses the focused point and Escape closes with none", () => {
		const chosen: Array<RewindPoint | undefined> = [];
		const screen = mount((point) => chosen.push(point));
		screen.render(60);
		screen.handleInput("\r");
		expect(chosen[0]?.entryId).toBe("entry-2");

		const cancelled: Array<RewindPoint | undefined> = [];
		const second = mount((point) => cancelled.push(point));
		second.render(60);
		second.handleInput("\u001b");
		expect(cancelled).toEqual([undefined]);
	});

	test("keeps every line inside narrow and normal widths", () => {
		for (const width of [24, 40, 80]) {
			const lines = mount().render(width);
			for (const line of lines) expect(visibleWidth(line), `${width}: ${line}`).toBeLessThanOrEqual(width);
		}
	});
});

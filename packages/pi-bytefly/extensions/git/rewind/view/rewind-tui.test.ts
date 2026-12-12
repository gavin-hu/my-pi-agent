/**
 * The `/rewind` list: the frame a reader gets, and the point it hands back.
 *
 * The screen is a picker — `Enter` closes it and hands the point to the command, which runs the scope
 * dialog only once the input focus is free — so this suite holds the two things that would break
 * quietly: the timeline's frame (rule, prompt count, the focused row's detail line, hints, closing
 * rule) and the point that leaves through `onClose`.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../../test/helpers/fakes.ts";
import { plainRule } from "@gavin-hu/pi-bytefly/lib/surface/tui/rules.ts";
import type { RewindPoint } from "../state/timeline.ts";
import { RewindListComponent } from "./rewind-tui.ts";

const NOW = 1_700_000_000_000;

/** One prompt on the timeline, two hours before the next. */
function point(entryId: string, summary: string, snapshot = false): RewindPoint {
	return {
		entryId,
		prompt: summary,
		summary,
		timestamp: NOW - Number(entryId) * 3_600_000,
		...(snapshot ? { snapshot: { id: `snap-${entryId}` } as RewindPoint["snapshot"] } : {}),
	};
}

/** A screen over `points`, with what `onClose` was handed. */
function screen(points: RewindPoint[]): { component: RewindListComponent; closed: (RewindPoint | undefined)[] } {
	const closed: (RewindPoint | undefined)[] = [];
	const component = new RewindListComponent({
		points,
		theme: fakeTheme,
		onClose: (chosen) => closed.push(chosen),
		requestRender: () => {},
		viewportRows: () => 24,
	});
	return { component, closed };
}

describe("the rewind timeline", () => {
	test("draws its rule, its count, the focused detail and the closing rule at 80 and at 40", () => {
		const { component } = screen([
			point("1", "move the validation earlier", true),
			point("2", "why is the strip one row"),
		]);
		for (const width of [80, 40]) {
			const lines = component.render(width);
			expect(lines[0]).toContain("Rewind");
			expect(stripTerminalSequences(lines.join("\n"))).toContain("2 prompts");
			// The focused row's detail says whether code comes back with the prompt.
			expect(stripTerminalSequences(lines.join("\n"))).toContain("code snapshot");
			expect(stripTerminalSequences(lines.at(-2) ?? "")).toContain("Esc close");
			expect(lines.at(-1)).toBe(plainRule(fakeTheme, width));
			for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
		}
	});

	test("an empty branch says so in one line rather than an empty frame", () => {
		const { component } = screen([]);
		const text = stripTerminalSequences(component.render(60).join("\n"));
		expect(text).toContain("No prompts on this branch yet.");
		expect(text).toContain("Esc close");
	});

	test("Enter hands back the focused point, and Esc hands back nothing", () => {
		const points = [point("1", "first"), point("2", "second")];
		const chosen = screen(points);
		chosen.component.handleInput("\r");
		expect(chosen.closed).toEqual([points[0]]);

		const dismissed = screen(points);
		dismissed.component.handleInput("\x1b");
		expect(dismissed.closed).toEqual([undefined]);
	});
});

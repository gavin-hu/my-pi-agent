/**
 * The band's note and step tallies, carried from the retired browser suite `web-band.test.ts`.
 * Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import { notesTally, paintBandCounts } from "./web-band.ts";

describe("the band's counts", () => {
	test("name each figure the row prints, and take the split from the one tally", () => {
		// The row is also the fold's own name, and "All 1/3 1" was three figures with no subject: `1/3`
		// beside the view chip read as a pager, and a bare `1` could have been anything (#1675).
		const nodes: Record<string, { text: string | null; labels: Record<string, string> }> = {
			"band-steps": { text: "", labels: {} },
			"band-comments": { text: "", labels: {} },
		};
		const scope = globalThis as unknown as { document?: unknown };
		const before = scope.document;
		scope.document = {
			getElementById: (id: string) => {
				const node = nodes[id];
				if (node === undefined) return null;
				return {
					get textContent(): string {
						return node.text ?? "";
					},
					set textContent(value: string) {
						node.text = value;
					},
					setAttribute(name: string, value: string) {
						node.labels[name] = value;
					},
				};
			},
		};
		try {
			paintBandCounts({ done: 1, total: 3 }, [{}, { resolved: true }]);
		} finally {
			scope.document = before;
		}
		expect(nodes["band-steps"]?.text).toBe("1/3 steps");
		expect(nodes["band-steps"]?.labels["aria-label"]).toBe("1 of 3 steps done");
		expect(nodes["band-comments"]?.text, "the open notes, and it says so").toBe("1 open");
		expect(nodes["band-comments"]?.labels["aria-label"]).toBe("1 open note");
	});

	test("divides the list in one place", () => {
		// The header's chip, this row's two, the rail's fact and the column's head all read this, so a
		// settled note cannot be counted by one and forgotten by another (#1674).
		expect(notesTally([])).toEqual({ total: 0, open: 0, resolved: 0 });
		expect(notesTally([{}, { resolved: true }, {}])).toEqual({ total: 3, open: 2, resolved: 1 });
	});
});

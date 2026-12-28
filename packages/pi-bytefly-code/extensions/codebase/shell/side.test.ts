/**
 * The rail's fold, as both served codebase pages splice it.
 */

import { describe, expect, test } from "bun:test";
import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { SIDE_FOLD_JS, syncSide } from "./side.ts";

describe("the rail's fold", () => {
	test("ships the shared body as the kit's spliced source", () => {
		expect(SIDE_FOLD_JS).toBe(pageSource(syncSide));
		expect(SIDE_FOLD_JS).toContain("function syncSide(");
	});

	test("folds the panel from the query at once and follows every change", () => {
		const listeners: Array<() => void> = [];
		const media = {
			matches: true,
			addEventListener: (type: string, run: () => void) => {
				if (type === "change") listeners.push(run);
			},
		};
		const panel = { open: true };
		syncSide(panel, media);
		expect(panel.open).toBe(false);
		media.matches = false;
		for (const run of listeners) run();
		expect(panel.open).toBe(true);
	});

	test("is a no-op without a panel or query, and follows a legacy listener", () => {
		expect(() => syncSide(null, { matches: true })).not.toThrow();
		expect(() => syncSide({ open: true }, undefined)).not.toThrow();
		const listeners: Array<() => void> = [];
		const panel = { open: true };
		const media = { matches: true, addListener: (run: () => void) => listeners.push(run) };
		syncSide(panel, media);
		expect(panel.open).toBe(false);
		media.matches = false;
		for (const run of listeners) run();
		expect(panel.open).toBe(true);
	});
});

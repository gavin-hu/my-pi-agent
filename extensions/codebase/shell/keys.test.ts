/**
 * The one keys map: every row a reader can press, and the sheet drawn from it.
 *
 * The suite holds three things the map can get wrong: a key that is not what `event.key` reports
 * (so a handler looks it up and finds nothing), two rows claiming one key in one view (so the
 * handler's lookup is ambiguous), and a view whose sheet is not the view's own rows.
 */

import { describe, expect, test } from "bun:test";
import { CODEBASE_KEYS, keysFor, sheetFor } from "./keys.ts";
import { VIEWS } from "./views.ts";

describe("the page's keys map", () => {
	test("gives every view the reload, the switch to the *other* view, and never one that lands on itself", () => {
		for (const view of VIEWS) {
			const keys = keysFor(view.id).map((row) => row.key);
			// The switch is one action each way: the drawing you are in does not offer a way to itself, and
			// a sheet that printed it would advertise a press that can only reload the page.
			for (const other of VIEWS) {
				const action = `view-${other.id}`;
				const rows = keysFor(view.id).filter((row) => row.action === action);
				if (other.id === view.id) expect(rows).toEqual([]);
				else expect(rows.length).toBe(1);
			}
			// `r` is Review now, so reload moved: this is the one deliberate key change on the page.
			expect(keys).toContain("R");
		}
	});

	test("keeps one key to one action within a view, so a handler's lookup is never ambiguous", () => {
		for (const view of VIEWS) {
			// A bare `k` and `⌘K` are two bindings; the chord is part of the key's identity.
			const keys = keysFor(view.id).map((row) => `${row.modifier ?? ""}:${row.key}`);
			expect(new Set(keys).size, `${view.id} binds a key twice`).toBe(keys.length);
		}
	});

	test("prints a sheet that is exactly the view's own rows", () => {
		for (const view of VIEWS) {
			const sheet = sheetFor(view.id);
			// The wrap key is one line per drawing, whichever letter that drawing binds.
			const wraps = keysFor(view.id).filter((row) => row.action === "wrap");
			expect(sheet.length).toBe(keysFor(view.id).length - Math.max(0, wraps.length - 1));
			expect(sheet.map((row) => row.label)).toContain(
				`${VIEWS.find((other) => other.id !== view.id)?.label}: ${view.id === "browse" ? "the diff" : "the tree"}`,
			);
		}
	});

	test("names no third view's key, because a key that switches to nothing is worse than none", () => {
		expect(CODEBASE_KEYS.some((row) => row.key === "g")).toBe(false);
	});

	test("spells the shift on the reload row, so a reader can press it", () => {
		const reload = CODEBASE_KEYS.find((row) => row.action === "reload");
		expect(reload?.key).toBe("R");
		expect(reload?.label).toBe("⇧R");
	});
});

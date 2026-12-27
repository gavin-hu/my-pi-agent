/**
 * The shared cursor and key arithmetic: keeping a selection in view, the stable
 * id a live re-sort follows, the one navigator every screen hands its keys to,
 * and the rows a cursor may hold when a list draws headings it steps over.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, type TuiMouseEvent } from "@earendil-works/pi-tui";
import {
	anchorHeld,
	clampScroll,
	type CursorScope,
	formatRange,
	focusHeld,
	heldIndices,
	heldOrdinal,
	heldWindow,
	IdCursor,
	isDismissKey,
	isShiftTab,
	keepVisible,
	ListCursor,
	navIntent,
	navigateList,
	navigateScroll,
	scrollList,
	selectionMarker,
	wheelDelta,
} from "./cursor.ts";
import { GLYPHS } from "./glyphs.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const UP = "\u001b[A";
const DOWN = "\u001b[B";
const PAGE_UP = "\u001b[5~";
const PAGE_DOWN = "\u001b[6~";
const HOME = "\u001b[H";
const END = "\u001b[F";

function wheel(delta: number | undefined, type = "wheel"): TuiMouseEvent {
	return { type, wheelDelta: delta } as unknown as TuiMouseEvent;
}

describe("keepVisible", () => {
	test("moves the window only when the selection leaves it", () => {
		expect(keepVisible(0, 2, 3)).toBe(0);
		expect(keepVisible(4, 2, 3)).toBe(2);
		expect(keepVisible(0, 5, 3)).toBe(3);
	});
});

describe("clampScroll", () => {
	test("clamps into the scrollable range, never negative", () => {
		expect(clampScroll(-3, 10, 4)).toBe(0);
		expect(clampScroll(9, 10, 4)).toBe(6);
		expect(clampScroll(3, 2, 4)).toBe(0);
		expect(clampScroll(2, 10, 4)).toBe(2);
	});
});

describe("navIntent", () => {
	test("maps the arrows, j/k, PgUp/PgDn and g/G/Home/End, and nothing else", () => {
		expect(navIntent(UP)).toBe("up");
		expect(navIntent("k")).toBe("up");
		expect(navIntent(DOWN)).toBe("down");
		expect(navIntent("j")).toBe("down");
		expect(navIntent(PAGE_UP)).toBe("pageUp");
		expect(navIntent(PAGE_DOWN)).toBe("pageDown");
		expect(navIntent(HOME)).toBe("home");
		expect(navIntent("g")).toBe("home");
		expect(navIntent(END)).toBe("end");
		expect(navIntent("G")).toBe("end");
	});

	test("leaves a screen's own letters and stray keys alone", () => {
		for (const key of ["u", "d", "l", "b", " ", "n", "x", "\r"]) {
			expect(navIntent(key), JSON.stringify(key)).toBeUndefined();
		}
	});
});

describe("wheelDelta", () => {
	test("returns the delta for a wheel event and undefined otherwise", () => {
		expect(wheelDelta(wheel(-3))).toBe(-3);
		expect(wheelDelta(wheel(0))).toBeUndefined();
		expect(wheelDelta(wheel(-3, "move"))).toBeUndefined();
	});
});

describe("ListCursor", () => {
	test("moves within the list, repaints only on a real move, and pages by the window", () => {
		let repaints = 0;
		const cursor = new ListCursor(() => repaints++);
		cursor.visible = 3;
		cursor.set(1, 5);
		expect(cursor.selected).toBe(1);
		expect(repaints).toBe(1);
		cursor.set(1, 5);
		expect(repaints).toBe(1);

		cursor.by(10, 5);
		expect(cursor.selected).toBe(4);
		cursor.page(-1, 5);
		expect(cursor.selected).toBe(1);
		cursor.page(1, 5);
		expect(cursor.selected).toBe(4);
	});

	test("keeps the window over the selection and reports a clipped window", () => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 2;
		cursor.set(4, 6);
		expect(cursor.scrollTop).toBe(3);
		expect(cursor.window(6)).toEqual({ start: 3, end: 5 });
		expect(cursor.clipped(6)).toBe(true);
		cursor.sync(0);
		expect(cursor.selected).toBe(0);
		expect(cursor.scrollTop).toBe(0);
		expect(cursor.clipped(0)).toBe(false);
	});
});

describe("IdCursor", () => {
	const key = (row: { id: string }): string => row.id;
	const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

	test("anchors to the id across a re-sort and falls back to the first row when it is gone", () => {
		const cursor = new IdCursor();
		cursor.select(rows, key, 2);
		expect(cursor.id).toBe("c");

		const sorted = [{ id: "c" }, { id: "a" }, { id: "b" }];
		cursor.clamp(sorted, key);
		expect(cursor.id).toBe("c");
		expect(cursor.indexOf(sorted, key)).toBe(0);

		cursor.clamp([{ id: "a" }, { id: "b" }], key);
		expect(cursor.id).toBe("a");
	});

	test("scrolls an index into view without moving the focus", () => {
		const cursor = new IdCursor();
		cursor.select(rows, key, 0);
		cursor.visible = 2;
		cursor.scroll = 0;
		cursor.ensureVisible(2);
		expect(cursor.scroll).toBe(1);
		expect(cursor.id).toBe("a");
	});
});

describe("CursorScope", () => {
	const rows = ["H1", "a", "H2", "b"];
	const scope: CursorScope<string> = {
		rows,
		key: (row) => row,
		holds: (row) => !row.startsWith("H"),
	};

	test("lists only the rows a key may hold, and counts the window over them", () => {
		expect(heldIndices(scope)).toEqual([1, 3]);
		expect(heldWindow(scope, { start: 0, end: 4 })).toEqual({ start: 0, end: 2, total: 2 });
		expect(heldWindow(scope, { start: 0, end: 2 })).toEqual({ start: 0, end: 1, total: 2 });
	});

	test("keeps the anchor on a held row, stepping forward off a heading", () => {
		const cursor = new IdCursor();
		cursor.id = "H1";
		anchorHeld(scope, cursor);
		expect(cursor.id).toBe("a");

		cursor.id = "H2";
		anchorHeld(scope, cursor);
		expect(cursor.id).toBe("b");

		cursor.id = "b";
		expect(heldOrdinal(scope, cursor)).toBe(1);
		focusHeld(scope, cursor, 0);
		expect(cursor.id).toBe("a");
	});
});

describe("navigateList", () => {
	test("applies the shared navigation keys and leaves other keys to the screen", () => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 2;
		expect(navigateList(DOWN, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(1);
		expect(navigateList("j", cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(2);
		expect(navigateList(PAGE_DOWN, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(4);
		expect(navigateList(HOME, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(0);
		expect(navigateList(END, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(4);
		expect(navigateList(UP, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(3);
		expect(navigateList(PAGE_UP, cursor, 5)).toBe(true);
		expect(cursor.selected).toBe(1);
		expect(navigateList("x", cursor, 5)).toBe(false);
		expect(cursor.selected).toBe(1);
	});
});

describe("navigateScroll", () => {
	test("returns the next scroll offset for a navigation key, clamped, or undefined", () => {
		expect(navigateScroll(DOWN, 0, 10, 3)).toBe(1);
		expect(navigateScroll(UP, 0, 10, 3)).toBe(0);
		expect(navigateScroll(PAGE_DOWN, 0, 10, 3)).toBe(3);
		expect(navigateScroll(PAGE_UP, 5, 10, 3)).toBe(2);
		expect(navigateScroll("g", 5, 10, 3)).toBe(0);
		expect(navigateScroll("G", 0, 10, 3)).toBe(7);
		expect(navigateScroll(END, 0, 2, 5)).toBe(0);
		expect(navigateScroll("x", 2, 10, 3)).toBeUndefined();
	});
});

describe("scrollList", () => {
	test("moves a list cursor by a wheel event and ignores every other mouse event", () => {
		const cursor = new ListCursor(() => {});
		expect(scrollList(wheel(2), cursor, 10)).toEqual({ handled: true });
		expect(cursor.selected).toBe(2);
		expect(scrollList(wheel(undefined), cursor, 10)).toBeUndefined();
		expect(scrollList(wheel(1, "move"), cursor, 10)).toBeUndefined();
	});
});

describe("screen keys", () => {
	test("treats Escape, Ctrl+C and q as dismiss, and a plain key as not", () => {
		expect(isDismissKey("\u001b")).toBe(true);
		expect(isDismissKey("\u0003")).toBe(true);
		expect(isDismissKey("q")).toBe(true);
		expect(isDismissKey("\r")).toBe(false);
	});

	test("decodes the legacy Shift+Tab sequence as well as the named key", () => {
		expect(isShiftTab("\u001b[Z")).toBe(true);
		expect(isShiftTab("x")).toBe(false);
	});
});

describe("selectionMarker", () => {
	test("keeps the marker column two columns wide either way", () => {
		const selected = selectionMarker(theme, true);
		const plain = selectionMarker(theme, false);
		expect(selected.startsWith(GLYPHS.prompt)).toBe(true);
		expect(visibleWidth(selected)).toBe(2);
		expect(plain).toBe("  ");
	});
});

describe("formatRange", () => {
	test("prints a one-based range, names the label, and clips to the width", () => {
		const row = formatRange(theme, 40, { start: 0, end: 3, total: 9 });
		expect(row).toContain("showing 1–3 of 9");
		expect(formatRange(theme, 40, { start: 2, end: 5, total: 20, label: "line" })).toContain("line 3–5 of 20");
		expect(visibleWidth(formatRange(theme, 10, { start: 0, end: 3, total: 9 }))).toBeLessThanOrEqual(10);
	});
});

/**
 * Cursor and scroll math: what a key press means, and where the window sits after it.
 *
 * One of the three suites `interaction.test.ts` became (#1248). What a line says is
 * [`place.test.ts`](./place.test.ts); the docked screen's own life is
 * [`dock-lifecycle.test.ts`](./dock-lifecycle.test.ts). Every case here is the case it was — only the
 * file changed — and the keys it drives are one owner, in `test/helpers/input.ts`.
 */

import { describe, expect, test } from "bun:test";
import {
	KEY_CTRL_C,
	KEY_DOWN,
	KEY_END,
	KEY_ESCAPE,
	KEY_HOME,
	KEY_PAGE_DOWN,
	KEY_PAGE_UP,
	KEY_Q,
	KEY_UP,
	clickEvent,
	wheelEvent,
} from "../../../../../test/helpers/input.ts";
import {
	IdCursor,
	ListCursor,
	anchorHeld,
	clampScroll,
	focusHeld,
	heldIndices,
	heldOrdinal,
	isCloseKey,
	isDismissKey,
	keepVisible,
	navIntent,
	navigateList,
	navigateScroll,
	scrollList,
	wheelDelta,
} from "./cursor.ts";

describe("keepVisible", () => {
	test("leaves an in-window focus and scroll alone", () => {
		expect(keepVisible(4, 6, 3)).toBe(4);
	});

	test("scrolls up to a focus above the window", () => {
		expect(keepVisible(10, 2, 3)).toBe(2);
	});

	test("scrolls down to a focus below the window", () => {
		expect(keepVisible(0, 5, 3)).toBe(3);
	});
});

describe("clampScroll", () => {
	test("bounds into [0, count - visible]", () => {
		expect(clampScroll(-1, 10, 3)).toBe(0);
		expect(clampScroll(5, 10, 3)).toBe(5);
		expect(clampScroll(100, 10, 3)).toBe(7);
	});

	test("pins to zero when nothing overflows", () => {
		expect(clampScroll(3, 2, 5)).toBe(0);
		expect(clampScroll(0, 0, 5)).toBe(0);
	});
});

describe("navIntent", () => {
	test("maps arrows and vi keys", () => {
		expect(navIntent(KEY_UP)).toBe("up");
		expect(navIntent("k")).toBe("up");
		expect(navIntent(KEY_DOWN)).toBe("down");
		expect(navIntent("j")).toBe("down");
	});

	test("maps paging and jumps", () => {
		expect(navIntent(KEY_PAGE_UP)).toBe("pageUp");
		expect(navIntent(KEY_PAGE_DOWN)).toBe("pageDown");
		expect(navIntent(KEY_HOME)).toBe("home");
		expect(navIntent(KEY_END)).toBe("end");
	});

	test("maps the vim spelling of the ends, so a screen binds the pair once", () => {
		// `g`/`G` reached the screens one at a time before this — five hand-rolled
		// branches plus the panel's — so a docked list answered `Home`/`End` and not
		// the letter `/worktree`'s own page promised.
		expect(navIntent("g")).toBe("home");
		expect(navIntent("G")).toBe("end");
	});

	test("returns undefined for action keys", () => {
		expect(navIntent("d")).toBeUndefined();
		expect(navIntent("x")).toBeUndefined();
		expect(navIntent("\r")).toBeUndefined();
	});
});

describe("wheelDelta", () => {
	test("returns the delta for a wheel scroll", () => {
		expect(wheelDelta(wheelEvent(2))).toBe(2);
	});

	test("ignores a zero delta and other events", () => {
		expect(wheelDelta(wheelEvent(0))).toBeUndefined();
		expect(wheelDelta(clickEvent())).toBeUndefined();
	});
});

describe("navigateList", () => {
	const listCursor = (): ListCursor => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 3;
		return cursor;
	};

	test("moves by one, by a page, and to the ends", () => {
		const cursor = listCursor();
		expect(navigateList(KEY_DOWN, cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(1);
		expect(navigateList(KEY_PAGE_DOWN, cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(4);
		expect(navigateList(KEY_END, cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(9);
		expect(navigateList(KEY_HOME, cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(0);
	});

	test("jumps to the same ends on g/G", () => {
		const cursor = listCursor();
		expect(navigateList("G", cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(9);
		expect(navigateList("g", cursor, 10)).toBe(true);
		expect(cursor.selected).toBe(0);
	});

	test("leaves a non-navigation key to the screen", () => {
		const cursor = listCursor();
		expect(navigateList("d", cursor, 10)).toBe(false);
		expect(cursor.selected).toBe(0);
	});
});

describe("scrollList", () => {
	test("moves the cursor by the wheel delta and marks the event handled", () => {
		const cursor = new ListCursor(() => {});
		expect(scrollList(wheelEvent(2), cursor, 10)).toEqual({ handled: true });
		expect(cursor.selected).toBe(2);
	});

	test("returns undefined for a non-wheel event", () => {
		const cursor = new ListCursor(() => {});
		expect(scrollList(clickEvent(), cursor, 10)).toBeUndefined();
		expect(cursor.selected).toBe(0);
	});
});

describe("navigateScroll", () => {
	test("moves by one and by a page, clamped", () => {
		expect(navigateScroll(KEY_DOWN, 0, 10, 3)).toBe(1);
		expect(navigateScroll(KEY_PAGE_DOWN, 0, 10, 3)).toBe(3);
		expect(navigateScroll(KEY_PAGE_UP, 5, 10, 3)).toBe(2);
		expect(navigateScroll(KEY_UP, 0, 10, 3)).toBe(0);
	});

	test("jumps to the ends", () => {
		expect(navigateScroll(KEY_HOME, 5, 10, 3)).toBe(0);
		expect(navigateScroll(KEY_END, 0, 10, 3)).toBe(7);
		expect(navigateScroll(KEY_END, 0, 2, 5)).toBe(0);
	});

	test("jumps to the ends on g/G", () => {
		expect(navigateScroll("g", 5, 10, 3)).toBe(0);
		expect(navigateScroll("G", 0, 10, 3)).toBe(7);
	});

	test("returns undefined for an action key", () => {
		expect(navigateScroll("d", 0, 10, 3)).toBeUndefined();
	});
});

describe("the close keys", () => {
	test("isCloseKey is Escape and Ctrl+C, and not the dock family's q", () => {
		expect(isCloseKey(KEY_ESCAPE)).toBe(true);
		expect(isCloseKey(KEY_CTRL_C)).toBe(true);
		expect(isCloseKey(KEY_Q)).toBe(false);
	});

	test("isDismissKey adds q: the key a screen whose whole state is on it closes on", () => {
		expect(isDismissKey(KEY_ESCAPE)).toBe(true);
		expect(isDismissKey(KEY_CTRL_C)).toBe(true);
		expect(isDismissKey(KEY_Q)).toBe(true);
	});

	test("a key that closes nothing is neither", () => {
		for (const key of ["x", "d", "\r", KEY_DOWN]) {
			expect(isDismissKey(key), key).toBe(false);
			expect(isCloseKey(key), key).toBe(false);
		}
	});
});

describe("IdCursor", () => {
	const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
	const rowKey = (item: { id: string }): string => item.id;

	test("indexOf follows the id, not the position", () => {
		const cursor = new IdCursor();
		cursor.id = "b";
		expect(cursor.indexOf(items, rowKey)).toBe(1);
		expect(cursor.indexOf([{ id: "c" }, { id: "b" }], rowKey)).toBe(1);
	});

	test("indexOf falls back to the first row when the id is gone or unset", () => {
		const cursor = new IdCursor();
		expect(cursor.indexOf(items, rowKey)).toBe(0);
		cursor.id = "zzz";
		expect(cursor.indexOf(items, rowKey)).toBe(0);
		expect(cursor.indexOf([], rowKey)).toBe(0);
	});

	test("clamp re-anchors the id after a re-sort and bounds the scroll", () => {
		const cursor = new IdCursor();
		cursor.visible = 2;
		cursor.id = "b";
		cursor.scroll = 99;
		cursor.clamp([{ id: "c" }, { id: "a" }, { id: "b" }], rowKey);
		expect(cursor.id).toBe("b");
		expect(cursor.scroll).toBe(1);
	});

	test("clamp clears the state for an empty list", () => {
		const cursor = new IdCursor();
		cursor.id = "a";
		cursor.scroll = 3;
		cursor.clamp([], rowKey);
		expect(cursor.id).toBeUndefined();
		expect(cursor.scroll).toBe(0);
	});

	test("select clamps the index, anchors the id, and keeps it visible", () => {
		const cursor = new IdCursor();
		cursor.visible = 2;
		cursor.select(items, rowKey, 99);
		expect(cursor.id).toBe("c");
		expect(cursor.scroll).toBe(1);
	});

	test("select ignores an empty list", () => {
		const cursor = new IdCursor();
		cursor.id = "a";
		cursor.select([], rowKey, 2);
		expect(cursor.id).toBe("a");
	});

	test("ensureVisible follows keepVisible and never goes negative", () => {
		const cursor = new IdCursor();
		cursor.visible = 3;
		cursor.ensureVisible(5);
		expect(cursor.scroll).toBe(3);
		cursor.ensureVisible(1);
		expect(cursor.scroll).toBe(1);
	});
});
describe("ListCursor", () => {
	test("sync clamps to the list and never repaints", () => {
		let renders = 0;
		const cursor = new ListCursor(() => renders++);
		cursor.visible = 3;
		cursor.selected = 5;
		cursor.sync(2);
		expect(cursor.selected).toBe(1);
		expect(renders).toBe(0);
	});

	test("sync scrolls the window to keep the focus visible", () => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 3;
		cursor.selected = 5;
		cursor.scrollTop = 0;
		cursor.sync(10);
		expect(cursor.selected).toBe(5);
		expect(cursor.scrollTop).toBe(3);
	});

	test("sync clears state for an empty list", () => {
		const cursor = new ListCursor(() => {});
		cursor.selected = 4;
		cursor.scrollTop = 4;
		cursor.sync(0);
		expect(cursor.selected).toBe(0);
		expect(cursor.scrollTop).toBe(0);
	});

	test("set repaints only when the focus moves", () => {
		let renders = 0;
		const cursor = new ListCursor(() => renders++);
		cursor.visible = 3;
		cursor.set(1, 5);
		expect(cursor.selected).toBe(1);
		expect(renders).toBe(1);
		cursor.set(1, 5);
		expect(renders).toBe(1);
		cursor.set(99, 5);
		expect(cursor.selected).toBe(4);
		expect(renders).toBe(2);
	});

	test("set ignores an empty list", () => {
		let renders = 0;
		const cursor = new ListCursor(() => renders++);
		cursor.set(2, 0);
		expect(cursor.selected).toBe(0);
		expect(renders).toBe(0);
	});

	test("by and page move by one and by a viewport", () => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 3;
		cursor.by(2, 10);
		expect(cursor.selected).toBe(2);
		cursor.page(1, 10);
		expect(cursor.selected).toBe(5);
		cursor.page(-1, 10);
		expect(cursor.selected).toBe(2);
	});

	test("window reports the visible half-open range and clipped flags it", () => {
		const cursor = new ListCursor(() => {});
		cursor.visible = 3;
		cursor.scrollTop = 2;
		expect(cursor.window(10)).toEqual({ start: 2, end: 5 });
		expect(cursor.clipped(10)).toBe(true);

		cursor.scrollTop = 0;
		cursor.visible = 10;
		expect(cursor.window(3)).toEqual({ start: 0, end: 3 });
		expect(cursor.clipped(3)).toBe(false);
	});
});

describe("where a cursor may sit", () => {
	/** Three rows of which the middle one is a heading: drawn to be read, never held. */
	const rows = [
		{ id: "a", heading: false },
		{ id: "h", heading: true },
		{ id: "b", heading: false },
	];
	const scope = { rows, key: (row: { id: string }) => row.id, holds: (row: { heading: boolean }) => !row.heading };

	test("counts only the rows it may hold, and the ordinal is among those", () => {
		expect(heldIndices(scope)).toEqual([0, 2]);
		const cursor = new IdCursor();
		cursor.id = "b";
		expect(heldOrdinal(scope, cursor)).toBe(1);
		// An anchor no row answers is the first held row, which is the same answer `IdCursor` gives.
		cursor.id = "gone";
		expect(heldOrdinal(scope, cursor)).toBe(0);
	});

	test("steps the anchor off a heading, and leaves a held row where it is", () => {
		const cursor = new IdCursor();
		cursor.id = "h";
		anchorHeld(scope, cursor);
		expect(cursor.id).toBe("b");
		anchorHeld(scope, cursor);
		expect(cursor.id).toBe("b");
	});

	test("focuses by ordinal over the held rows, clamping past the end", () => {
		const cursor = new IdCursor();
		focusHeld(scope, cursor, 0);
		expect(cursor.id).toBe("a");
		focusHeld(scope, cursor, 9);
		expect(cursor.id).toBe("b");
	});
});

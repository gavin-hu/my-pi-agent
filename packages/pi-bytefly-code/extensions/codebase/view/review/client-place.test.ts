import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode, reviewHelpers } from "../../../../fixtures/review-web.ts";
import {
	barClearance,
	clearSelection,
	cursorAnchor,
	cursorRow,
	firstRowOf,
	focusCursor,
	followCursor,
	markAnchor,
	measureHeads,
	moveCursor,
	observeHeads,
	paintSelection,
	placeCursor,
	restorePlace,
	selectionSpan,
	writePlace,
} from "./client-place.ts";
import type { PlaceDeps, ResizeHandle } from "./client-place.ts";
import type { ReviewData, ReviewNode } from "./client-state.ts";

function diffRow(fake: ReturnType<typeof createReviewFake>, oldNo: string, newNo: string, text = "code") {
	const row = fakeNode(fake.doc, "div", { className: "bf-diff-line" });
	row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: oldNo }));
	row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: newNo }));
	row.appendChild(fakeNode(fake.doc, "span", { text: "+" }));
	row.appendChild(fakeNode(fake.doc, "span", { text: text }));
	return row;
}

function fileSection(fake: ReturnType<typeof createReviewFake>, path: string, lines: Array<[string, string]>) {
	const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	const head = fakeNode(fake.doc, "div", { className: "rv-file__head" });
	head.offsetHeight = 40;
	section.appendChild(head);
	for (const [oldNo, newNo] of lines) section.appendChild(diffRow(fake, oldNo, newNo, "line " + newNo));
	fake.doc.body.appendChild(section);
	return section;
}

function placeDeps(
	fake: ReturnType<typeof createReviewFake>,
	data: ReviewData = { limits: { quote: 100, body: 1000 } },
) {
	const state = {
		cursor: null as PlaceDeps["cursor"],
		anchor: null as PlaceDeps["anchor"],
		currentFile: null as string | null,
		anchorNumber: null as ReviewNode | null,
		anchorRow: null as ReviewNode | null,
		restoring: true,
		headObserver: null as ResizeHandle | null,
		revealed: [] as Array<{ row: ReviewNode | null; keep?: boolean }>,
		synced: 0,
		tailFits: 0,
		observers: [] as Array<{ handler: () => void; observed: ReviewNode[]; disconnected: number }>,
	};
	const deps: PlaceDeps = {
		...reviewHelpers,
		doc: fake.doc,
		win: fake.win,
		data,
		get cursor() {
			return state.cursor;
		},
		set cursor(value) {
			state.cursor = value;
		},
		get anchor() {
			return state.anchor;
		},
		set anchor(value) {
			state.anchor = value;
		},
		get currentFile() {
			return state.currentFile;
		},
		set currentFile(value) {
			state.currentFile = value;
		},
		get anchorNumber() {
			return state.anchorNumber;
		},
		set anchorNumber(value) {
			state.anchorNumber = value;
		},
		get anchorRow() {
			return state.anchorRow;
		},
		set anchorRow(value) {
			state.anchorRow = value;
		},
		get restoring() {
			return state.restoring;
		},
		set restoring(value) {
			state.restoring = value;
		},
		get headObserver() {
			return state.headObserver;
		},
		set headObserver(value) {
			state.headObserver = value;
		},
		createResizeObserver: (handler) => {
			const entry = { handler, observed: [] as ReviewNode[], disconnected: 0 };
			state.observers.push(entry);
			return {
				observe: (node) => {
					entry.observed.push(node);
				},
				disconnect: () => {
					entry.disconnected += 1;
				},
			};
		},
		reveal: (row, keep) => {
			state.revealed.push({ row, keep });
		},
		syncViewFile: () => {
			state.synced += 1;
		},
		fitTail: () => {
			state.tailFits += 1;
		},
	};
	return { deps, state };
}

describe("the review place", () => {
	test("name the row and anchor under the cursor, and read a span on one side", () => {
		const fake = createReviewFake();
		const section = fileSection(fake, "a.ts", [
			["1", "2"],
			["3", "4"],
			["5", "6"],
		]);
		const data: ReviewData = { limits: { quote: 12, body: 1000 } };
		const { deps } = placeDeps(fake, data);
		deps.cursor = { path: "a.ts", row: 1 };
		expect(cursorRow(deps)).toBe(section.children[2]);
		expect(cursorAnchor(deps)).toEqual({ side: "new", line: 4 });
		expect(selectionSpan(deps).span).toEqual({ path: "a.ts", line: 4, side: "new" });
		deps.anchor = { path: "a.ts", row: 0 };
		const span = selectionSpan(deps).span;
		expect(span?.line).toBe(2);
		expect(span?.endLine).toBe(4);
		expect(span?.clipped).toBe(true);
		expect(span?.quote).toBe("line 2\nline ");
		const row2 = section.children[1] as ReviewNode;
		const oldOnly = row2.querySelectorAll(".browse-diff-no")[0];
		void oldOnly;
		// A range across a removed and an added row names two sides, so the press refuses.
		const cross = fileSection(fake, "b.ts", [
			["9", ""],
			["", "10"],
		]);
		deps.cursor = { path: "b.ts", row: 1 };
		deps.anchor = { path: "b.ts", row: 0 };
		expect(selectionSpan(deps).refusal).toBe(
			"A range stays on one side of the diff — comment on the new side or the old",
		);
		expect(cross.children.length).toBe(3);
		// No cursor and no row.
		const empty = placeDeps(fake, data);
		expect(selectionSpan(empty.deps).refusal).toBe("Select a line that is in the diff, then comment");
	});

	test("mark the gutter number the bar names, and title the other numbering only when it differs", () => {
		const fake = createReviewFake();
		const row = diffRow(fake, "4", "5");
		const numbers = row.querySelectorAll(".browse-diff-no");
		const { deps, state } = placeDeps(fake);
		markAnchor(deps, row, { side: "new", line: 5 });
		expect(numbers[1]?.getAttribute("data-anchor")).toBe("true");
		expect(numbers[0]?.title).toBe("old line 4 — this line survives, so the comment names new line 5");
		expect(state.anchorNumber).toBe(numbers[1] ?? null);
		expect(state.anchorRow).toBe(row);
		markAnchor(deps, null, null);
		expect(numbers[1]?.getAttribute("data-anchor")).toBeNull();
		expect(state.anchorNumber).toBeNull();
		expect(state.anchorRow).toBeNull();
	});

	test("find the first numbered row of a file, or the first visible file with one", () => {
		const fake = createReviewFake();
		fileSection(fake, "a.ts", [["1", "1"]]);
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } }));
		const { deps } = placeDeps(fake);
		expect(firstRowOf(deps, "a.ts")?.path).toBe("a.ts");
		expect(firstRowOf(deps, "gone.ts")?.path).toBe("a.ts");
		expect(firstRowOf(deps, "a.ts")?.rows).toHaveLength(1);
	});

	test("measure heads into the diff lever, follow resize observers, and inset the bar", () => {
		const fake = createReviewFake();
		const section = fileSection(fake, "a.ts", [["1", "1"]]);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		const bar = fakeNode(fake.doc, "div", {
			id: "rv-selbar",
			attrs: { "data-open": "true" },
			box: { top: 500, bottom: 520 },
		});
		fake.doc.body.appendChild(main);
		fake.doc.body.appendChild(bar);
		const { deps, state } = placeDeps(fake);
		measureHeads(deps);
		expect(section.style.props["--diff-head-h"]).toBe("40px");
		expect(barClearance(deps, 600)).toBe(108);
		observeHeads(deps);
		expect(state.observers).toHaveLength(1);
		expect(state.observers[0]?.observed).toHaveLength(1);
		state.observers[0]?.handler();
		expect(section.style.props["--diff-head-h"]).toBe("40px");
		observeHeads(deps);
		expect(state.observers[0]?.disconnected).toBe(1);
		expect(state.headObserver).not.toBeNull();
	});

	test("write the place into the hash, restore it, and paint the selection's range", () => {
		const fake = createReviewFake();
		const section = fileSection(fake, "a.ts", [
			["1", "2"],
			["3", "4"],
		]);
		const selbar = fakeNode(fake.doc, "div", {
			id: "rv-selbar",
			attrs: { "data-open": "false" },
			box: { top: 500, bottom: 520 },
		});
		const ref = fakeNode(fake.doc, "span", { id: "rv-selbar-ref" });
		fake.doc.body.appendChild(selbar);
		fake.doc.body.appendChild(ref);
		const { deps, state } = placeDeps(fake);
		deps.currentFile = "a.ts";
		writePlace(deps);
		expect(state.synced).toBe(1);
		expect(fake.win.replaced).toContain("#rv-file-0");
		deps.cursor = { path: "a.ts", row: 1 };
		writePlace(deps);
		expect(fake.win.replaced).toContain("#rv-file-0:4");
		paintSelection(deps, true);
		expect(ref.textContent).toBe("a.ts:4");
		expect(ref.getAttribute("data-ref")).toBe("a.ts:4");
		expect(selbar.getAttribute("data-open")).toBe("true");
		expect(section.children[2]?.getAttribute("data-picked")).toBe("true");
		expect(section.children[1]?.getAttribute("data-picked")).toBe("false");
		// Restore from a hash naming the second section and its second line.
		fake.win.location.hash = "#rv-file-0:4";
		deps.cursor = null;
		state.restoring = true;
		restorePlace(deps);
		expect(state.cursor).toEqual({ path: "a.ts", row: 1 });
		expect(state.currentFile).toBe("a.ts");
		expect(state.restoring).toBe(false);
		expect(state.revealed.at(-1)?.row).toBe(section.children[2] ?? null);
		// A query line is read only when the hash names no section.
		fake.win.location.hash = "";
		fake.win.location.search = "?line=2";
		deps.cursor = null;
		restorePlace(deps);
		expect(state.cursor).toEqual({ path: "a.ts", row: 0 });
		fake.win.location.search = "";
	});

	test("move the cursor across rows and files, extend the range, and focus or clear it", () => {
		const fake = createReviewFake();
		fileSection(fake, "a.ts", [
			["1", "1"],
			["2", "2"],
		]);
		fileSection(fake, "b.ts", [["5", "5"]]);
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } }));
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "b.ts" } }));
		const selbar = fakeNode(fake.doc, "div", { id: "rv-selbar", box: { top: 500, bottom: 520 } });
		fake.doc.body.appendChild(selbar);
		fake.doc.body.appendChild(fakeNode(fake.doc, "span", { id: "rv-selbar-ref" }));
		const { deps, state } = placeDeps(fake);
		moveCursor(deps, 1, false);
		expect(deps.cursor).toEqual({ path: "a.ts", row: 0 });
		expect(deps.currentFile).toBe("a.ts");
		moveCursor(deps, 1, false);
		expect(deps.cursor).toEqual({ path: "a.ts", row: 1 });
		moveCursor(deps, 1, false);
		expect(deps.cursor).toEqual({ path: "b.ts", row: 0 });
		placeCursor(deps, "a.ts", 0, false);
		moveCursor(deps, 1, true);
		expect(deps.cursor).toEqual({ path: "a.ts", row: 1 });
		expect(deps.anchor).toEqual({ path: "a.ts", row: 0 });
		followCursor(deps, "a.ts");
		expect(state.revealed.at(-1)?.keep).toBe(true);
		focusCursor(deps);
		expect(fake.doc.activeElement).toBe(fake.doc.querySelectorAll(".bf-diff-line")[1] ?? null);
		clearSelection(deps);
		expect(deps.cursor).toBeNull();
		expect(deps.anchor).toBeNull();
		expect(selbar.getAttribute("data-open")).toBe("false");
	});
});

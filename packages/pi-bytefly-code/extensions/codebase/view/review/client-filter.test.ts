import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode, reviewHelpers } from "../../../../fixtures/review-web.ts";
import {
	clearFilter,
	filtered,
	hunkIndex,
	hunkRow,
	hunks,
	moveHunk,
	paintProgress,
	pressView,
	visibleState,
} from "./client-filter.ts";
import type { FilterDeps } from "./client-filter.ts";
import type { ReviewData, ReviewNode } from "./client-state.ts";

function diffRow(fake: ReturnType<typeof createReviewFake>, oldNo: string, newNo: string, extraClass = "") {
	const row = fakeNode(fake.doc, "div", { className: "bf-diff-line " + extraClass });
	row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: oldNo }));
	row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: newNo }));
	row.appendChild(fakeNode(fake.doc, "span", { text: "+" }));
	row.appendChild(fakeNode(fake.doc, "span", { text: "code" }));
	return row;
}

function fileSection(fake: ReturnType<typeof createReviewFake>, path: string, heads = 1) {
	const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	for (let index = 0; index < heads; index += 1) {
		section.appendChild(fakeNode(fake.doc, "div", { className: "bf-diff-line bf-diff-line--hunk" }));
		section.appendChild(diffRow(fake, String(index + 1), String(index + 1), "bf-diff-line--add"));
	}
	fake.doc.body.appendChild(section);
	return section;
}

function filterDeps(fake: ReturnType<typeof createReviewFake>, data: ReviewData, overrides: Partial<FilterDeps> = {}) {
	const state = {
		cursor: null as FilterDeps["cursor"],
		currentFile: null as string | null,
		cursorRow: null as ReviewNode | null,
		placed: [] as Array<{ path: string; row: number; extend: boolean; place?: boolean }>,
		toasts: [] as string[],
	};
	const deps: FilterDeps = {
		...reviewHelpers,
		doc: fake.doc,
		data,
		get cursor() {
			return state.cursor;
		},
		get currentFile() {
			return state.currentFile;
		},
		cursorRow: () => state.cursorRow,
		placeCursor: (path, row, extend, place) => {
			state.placed.push({ path, row, extend, place });
		},
		toast: (message) => {
			state.toasts.push(message);
		},
		...overrides,
	};
	return { deps, state };
}

describe("the rail filter and hunks", () => {
	test("filter the rail by text and commented, and explain an empty result", () => {
		const fake = createReviewFake();
		const filter = fakeNode(fake.doc, "input", { id: "cb-filter" });
		const only = fakeNode(fake.doc, "button", { id: "cb-filter-mode-commented", attrs: { "aria-pressed": "false" } });
		const all = fakeNode(fake.doc, "button", { id: "cb-filter-mode-all", attrs: { "aria-pressed": "true" } });
		const a = fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "src/a.ts" } });
		const b = fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "README.md" } });
		const count = fakeNode(fake.doc, "span", { id: "cb-count" });
		const empty = fakeNode(fake.doc, "div", { id: "rv-rail-empty" });
		const emptyText = fakeNode(fake.doc, "span", { id: "rv-rail-empty-text" });
		const note = fakeNode(fake.doc, "div", { id: "rv-filter-note" });
		const noteText = fakeNode(fake.doc, "span", { id: "rv-filter-note-text" });
		for (const node of [filter, only, all, a, b, count, empty, emptyText, note, noteText])
			fake.doc.body.appendChild(node);
		const data: ReviewData = {
			files: 2,
			comments: [{ id: "c1", rel: "src/a.ts", line: 1, side: "new", body: "x", state: "sent" }],
			limits: { quote: 100, body: 1000 },
		};
		const { deps } = filterDeps(fake, data);
		const initial = visibleState(deps);
		expect(initial).toEqual({ text: "", only: false, shown: 2, total: 2 });
		filter.value = " A ";
		only.setAttribute("aria-pressed", "true");
		expect(visibleState(deps)).toEqual({ text: "a", only: true, shown: 1, total: 2 });
		expect(a.hidden).toBe(false);
		expect(b.hidden).toBe(true);
		pressView(fake.doc, true);
		expect(all.getAttribute("aria-pressed")).toBe("false");
		expect(only.getAttribute("aria-pressed")).toBe("true");
		filtered(deps);
		expect(count.textContent).toBe("1 of 2 files");
		expect(empty.hidden).toBe(true);
		filter.value = "zzz";
		filtered(deps);
		expect(empty.hidden).toBe(false);
		expect(emptyText.textContent).toBe('No files match "zzz"');
		expect(note.hidden).toBe(false);
		expect(noteText.textContent).toContain('Showing 0 of 2 files · filter "zzz" · only commented');
		clearFilter(deps);
		expect(filter.value).toBe("");
		expect(all.getAttribute("aria-pressed")).toBe("true");
		expect(fake.doc.activeElement).toBe(filter);
	});

	test("paint the review's progress from the whole review, not the filter", () => {
		const fake = createReviewFake();
		const progress = fakeNode(fake.doc, "span", { id: "cb-progress" });
		fake.doc.body.appendChild(progress);
		const { deps } = filterDeps(fake, { files: 4, reviewed: ["a", "b"], limits: { quote: 100, body: 1000 } });
		paintProgress(deps);
		expect(progress.textContent).toBe("2 of 4 reviewed");
	});

	test("find each visible file's hunk heads and the first changed row under one", () => {
		const fake = createReviewFake();
		const a = fileSection(fake, "a.ts", 2);
		fileSection(fake, "b.ts", 1);
		const hiddenRail = fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "b.ts" } });
		hiddenRail.hidden = true;
		fake.doc.body.appendChild(hiddenRail);
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } }));
		const { deps } = filterDeps(fake, { limits: { quote: 100, body: 1000 } });
		const found = hunks(deps);
		expect(found).toHaveLength(2);
		const head = found[0] as ReviewNode;
		expect(hunkRow(head, reviewHelpers.rowAnchor)).toBe(a.children[1]);
		// A hunk with only numbered context rows lands on its first numbered row.
		const contextHead = fakeNode(fake.doc, "div", { className: "bf-diff-line bf-diff-line--hunk" });
		contextHead.parentNode?.removeChild(contextHead);
		const wrap = fakeNode(fake.doc, "div");
		const contextRow = diffRow(fake, "9", "9");
		wrap.appendChild(contextHead);
		wrap.appendChild(contextRow);
		fake.doc.body.appendChild(wrap);
		expect(hunkRow(contextHead, reviewHelpers.rowAnchor)).toBe(contextRow);
	});

	test("pick the hunk under the cursor, or the last one above the reading line, and move with the place", () => {
		const fake = createReviewFake();
		const a = fileSection(fake, "a.ts", 2);
		const b = fileSection(fake, "b.ts", 1);
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } }));
		fake.doc.body.appendChild(fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "b.ts" } }));
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		fake.doc.body.appendChild(main);
		const { deps, state } = filterDeps(fake, { limits: { quote: 100, body: 1000 } });
		const heads = hunks(deps);
		expect(heads).toHaveLength(3);
		state.cursorRow = a.children[1] as ReviewNode;
		expect(hunkIndex(deps, heads)).toBe(0);
		state.cursorRow = null;
		state.currentFile = "a.ts";
		// Every head sits at top 0, above the reading line, so the last one above wins.
		expect(hunkIndex(deps, heads)).toBe(2);
		state.cursor = { path: "a.ts", row: 0 };
		state.cursorRow = a.children[1] as ReviewNode;
		moveHunk(deps, 1, true);
		expect(state.placed.at(-1)).toEqual({ path: "a.ts", row: 1, extend: false, place: true });
		state.cursorRow = a.children[3] as ReviewNode;
		moveHunk(deps, 1, true);
		expect(state.toasts.at(-1)).toBe("No more changes in a.ts");
		moveHunk(deps, -1, true);
		expect(state.placed.at(-1)).toEqual({ path: "a.ts", row: 0, extend: false, place: true });
		state.cursorRow = a.children[1] as ReviewNode;
		moveHunk(deps, -1, false);
		expect(state.toasts.at(-1)).toBe("No more changes");
		state.cursor = { path: "hidden.ts", row: 0 };
		moveHunk(deps, 1, true);
		expect(state.toasts.at(-1)).toBe("No changes in hidden.ts");
		void b;
	});
});

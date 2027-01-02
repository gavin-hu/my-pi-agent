import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode, reviewHelpers } from "../../../../fixtures/review-web.ts";
import {
	actsOnCursor,
	copyAll,
	followMode,
	gutterClick,
	keydown,
	pageKeyAction,
	railClick,
	reviewedClick,
	selectionCopy,
	wireKeys,
	REVIEW_KEY_ROWS,
} from "./client-keys.ts";
import type { KeysDeps, MediaQuery } from "./client-keys.ts";
import type { ReviewData, ReviewEvent, ReviewNode } from "./client-state.ts";

function keysDeps(fake: ReturnType<typeof createReviewFake>, data: ReviewData, overrides: Partial<KeysDeps> = {}) {
	const state = {
		cursor: null as KeysDeps["cursor"],
		anchor: null as KeysDeps["anchor"],
		currentFile: null as string | null,
		calls: [] as string[],
		side: [] as Array<{ panel: ReviewNode | null; query: MediaQuery | null }>,
		wrap: [] as Array<{ key: string; narrow: MediaQuery | null; button: ReviewNode | null }>,
	};
	const deps: KeysDeps = {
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
		keyRows: REVIEW_KEY_ROWS,
		browseHref: "/code/browse",
		syncSide: (panel, query) => {
			state.side.push({ panel, query });
		},
		codeWrap: (options) => {
			state.wrap.push({ key: options.key, narrow: options.narrow, button: options.button });
		},
		paintSelection: (focus) => {
			state.calls.push("paintSelection:" + String(focus));
		},
		writePlace: () => {
			state.calls.push("writePlace");
		},
		followCursor: (path) => {
			state.calls.push("followCursor:" + path);
		},
		placeCursor: (path, row) => {
			state.calls.push("placeCursor:" + path + ":" + row);
		},
		moveCursor: (step, extend) => {
			state.calls.push("moveCursor:" + step + ":" + String(extend));
		},
		moveHunk: (step, inFile) => {
			state.calls.push("moveHunk:" + step + ":" + String(inFile));
		},
		clearSelection: () => {
			state.calls.push("clearSelection");
		},
		commentOnSelection: () => {
			state.calls.push("commentOnSelection");
		},
		openSend: () => {
			state.calls.push("openSend");
		},
		closeSend: () => {
			state.calls.push("closeSend");
		},
		sendNow: () => {
			state.calls.push("sendNow");
		},
		markReviewed: (path, reviewed) => {
			state.calls.push("markReviewed:" + path + ":" + String(reviewed));
		},
		filtered: () => {
			state.calls.push("filtered");
		},
		clearFilter: () => {
			state.calls.push("clearFilter");
		},
		cancelComposer: () => {
			state.calls.push("cancelComposer");
		},
		toast: (message) => {
			state.calls.push("toast:" + message);
		},
		...overrides,
	};
	return { deps, state };
}

function key(keyName: string, extra: Partial<ReviewEvent> = {}): ReviewEvent {
	return {
		key: keyName,
		metaKey: extra.metaKey === true,
		ctrlKey: extra.ctrlKey === true,
		altKey: extra.altKey === true,
		shiftKey: extra.shiftKey === true,
		target: extra.target ?? null,
		data: extra.data,
		preventDefault: () => {},
		stopPropagation: () => {},
	};
}

describe("the review keys and wiring", () => {
	test("look a key up in the review's own map, chords first", () => {
		expect(REVIEW_KEY_ROWS.some((row) => row.key === "w" && row.action === "wrap")).toBe(true);
		expect(REVIEW_KEY_ROWS.some((row) => row.key === "r")).toBe(false);
		expect(pageKeyAction(REVIEW_KEY_ROWS, key("w"))).toBe("wrap");
		expect(pageKeyAction(REVIEW_KEY_ROWS, key("k"))).toBe("previous-line");
		expect(pageKeyAction(REVIEW_KEY_ROWS, key("k", { metaKey: true }))).toBeNull();
		expect(pageKeyAction(REVIEW_KEY_ROWS, key("z"))).toBeNull();
	});

	test("only the page or a diff row makes Enter act on the cursor", () => {
		const fake = createReviewFake();
		const row = fakeNode(fake.doc, "div", { className: "bf-diff-line" });
		const button = fakeNode(fake.doc, "button");
		expect(actsOnCursor(fake.doc, null)).toBe(true);
		expect(actsOnCursor(fake.doc, fake.doc.body)).toBe(true);
		expect(actsOnCursor(fake.doc, fakeNode(fake.doc, "main", { id: "rv-main" }))).toBe(true);
		expect(actsOnCursor(fake.doc, row)).toBe(true);
		expect(actsOnCursor(fake.doc, button)).toBe(false);
	});

	test("route a gutter click to place or extend, and a rail click to the file alone", () => {
		const fake = createReviewFake();
		const gutter = fakeNode(fake.doc, "span", { className: "browse-diff-no" });
		const row = fakeNode(fake.doc, "div", { className: "bf-diff-line" });
		row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: "1" }));
		row.appendChild(fakeNode(fake.doc, "span", { className: "browse-diff-no", text: "2" }));
		row.appendChild(gutter);
		const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		section.appendChild(row);
		fake.doc.body.appendChild(section);
		const { deps, state } = keysDeps(fake, { limits: { quote: 100, body: 1000 } });
		gutterClick(deps, key("", { target: gutter }));
		expect(state.calls).toEqual(["placeCursor:a.ts:0"]);
		state.cursor = { path: "a.ts", row: 0 };
		gutterClick(deps, key("", { target: gutter, shiftKey: true }));
		expect(state.cursor).toEqual({ path: "a.ts", row: 0 });
		expect(state.calls).toContain("followCursor:a.ts");
		const rail = fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "b.ts" } });
		railClick(deps, rail);
		expect(state.currentFile).toBe("b.ts");
		expect(state.cursor).toBeNull();
		expect(state.calls).toContain("paintSelection:false");
		expect(state.calls).toContain("writePlace");
	});

	test("mark the reviewed box's file, copy comments and references, and follow the head's mode link", async () => {
		const fake = createReviewFake();
		const box = fakeNode(fake.doc, "input", { attrs: { "data-reviewed": "a.ts" } });
		box.checked = true;
		const ref = fakeNode(fake.doc, "span", { id: "rv-selbar-ref", attrs: { "data-ref": "a.ts:2" } });
		const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		const acts = fakeNode(fake.doc, "span", { className: "rv-file__acts" });
		const link = fakeNode(fake.doc, "a", { attrs: { "data-mode": "", href: "/code/review/new?whole=1" } });
		acts.appendChild(link);
		section.appendChild(acts);
		for (const node of [box, ref, section]) fake.doc.body.appendChild(node);
		const data: ReviewData = {
			comments: [{ id: "c1", rel: "a.ts", line: 2, side: "old", body: "fix", state: "sent" }],
			limits: { quote: 100, body: 1000 },
		};
		const { deps, state } = keysDeps(fake, data);
		reviewedClick(deps, box);
		expect(state.calls).toContain("markReviewed:a.ts:true");
		copyAll(deps);
		expect(fake.win.clipboardText.at(-1)).toBe("a.ts:2 (old)\nfix");
		await Promise.resolve();
		expect(state.calls).toContain("toast:Copied every comment as Markdown");
		selectionCopy(deps);
		expect(fake.win.clipboardText.at(-1)).toBe("a.ts:2");
		await Promise.resolve();
		expect(state.calls).toContain("toast:Copied a.ts:2");
		state.currentFile = "a.ts";
		followMode(deps);
		expect(fake.win.assigned.at(-1)).toBe("/code/review/new?whole=1");
	});

	test("close the composer, clear the filter, toggle the sheet, and dispatch the page's actions", () => {
		const fake = createReviewFake();
		const filter = fakeNode(fake.doc, "input", { id: "cb-filter" });
		const wrap = fakeNode(fake.doc, "span", { className: "rv-compose" });
		const wrapButton = fakeNode(fake.doc, "button", { id: "rv-wrap" });
		const allMode = fakeNode(fake.doc, "button", { id: "cb-filter-mode-all" });
		const onlyMode = fakeNode(fake.doc, "button", { id: "cb-filter-mode-commented" });
		for (const node of [filter, wrap, wrapButton, allMode, onlyMode]) fake.doc.body.appendChild(node);
		let sendOpen = false;
		let sheetOpen = false;
		let toggled = 0;
		fake.win.rvSend = { open: () => {}, close: () => {}, isOpen: () => sendOpen };
		fake.win.bfKeys = {
			toggle: () => {
				toggled += 1;
				sheetOpen = !sheetOpen;
			},
			isOpen: () => sheetOpen,
		};
		const { deps, state } = keysDeps(fake, { limits: { quote: 100, body: 1000 } });
		deps.cursor = { path: "a.ts", row: 0 };
		deps.currentFile = "a.ts";
		fake.doc.activeElement = wrap;
		keydown(deps, key("Escape"));
		expect(state.calls).toContain("cancelComposer");
		fake.doc.activeElement = filter;
		filter.value = "a";
		keydown(deps, key("Escape"));
		expect(filter.value).toBe("");
		expect(state.calls).toContain("filtered");
		fake.doc.activeElement = null;
		keydown(deps, key("?"));
		expect(toggled).toBe(1);
		keydown(deps, key("w"));
		expect(state.calls).not.toContain("moveCursor:1:false");
		sendOpen = true;
		keydown(deps, key("j"));
		expect(state.calls).not.toContain("moveCursor:1:false");
		sendOpen = false;
		sheetOpen = true;
		keydown(deps, key("j"));
		expect(state.calls).not.toContain("moveCursor:1:false");
		sheetOpen = false;
		keydown(deps, key("j"));
		expect(state.calls).toContain("moveCursor:1:false");
		keydown(deps, key("]"));
		expect(state.calls).toContain("moveHunk:1:false");
		keydown(deps, key("c"));
		expect(state.calls).toContain("commentOnSelection");
		keydown(deps, key("m"));
		expect(state.calls).toContain("markReviewed:a.ts:true");
		keydown(deps, key("v"));
		keydown(deps, key("b"));
		expect(fake.win.assigned.at(-1)).toBe("/code/browse");
		keydown(deps, key("R"));
		expect(fake.win.reloaded).toBe(1);
		keydown(deps, key("/"));
		expect(fake.doc.activeElement === filter).toBe(true);
		keydown(deps, key("Enter"));
		expect(state.calls).toContain("commentOnSelection");
	});

	test("Escape, an outside click and an item press dismiss the compare menu", () => {
		const fake = createReviewFake();
		const menu = fakeNode(fake.doc, "details", { id: "rv-compare", attrs: { open: "" } });
		const trigger = fakeNode(fake.doc, "summary", { id: "rv-compare-trigger" });
		const list = fakeNode(fake.doc, "div", { className: "bf-menu__list" });
		const item = fakeNode(fake.doc, "a", {
			className: "bf-btn bf-menu__item",
			attrs: { href: "/code/review/new?scope=last" },
		});
		const outside = fakeNode(fake.doc, "div");
		list.appendChild(item);
		menu.appendChild(trigger);
		menu.appendChild(list);
		fake.doc.body.appendChild(menu);
		fake.doc.body.appendChild(outside);
		const { deps, state } = keysDeps(fake, { narrow: 900, limits: { quote: 100, body: 1000 } });
		// Escape closes the top layer and stops before clearing the line selection.
		keydown(deps, key("Escape"));
		expect(menu.getAttribute("open")).toBeNull();
		expect(fake.doc.activeElement).toBe(trigger);
		expect(state.calls).not.toContain("clearSelection");
		// Clicks are wired on the document.
		menu.setAttribute("open", "");
		wireKeys(deps);
		fake.doc.emit("click", { target: outside });
		expect(menu.getAttribute("open")).toBeNull();
		menu.setAttribute("open", "");
		fake.doc.emit("click", { target: item });
		expect(menu.getAttribute("open")).toBeNull();
		expect(fake.doc.activeElement).toBe(trigger);
	});

	test("wire the controls: fold the rail, wrap the diff, and connect the click handlers", async () => {
		const fake = createReviewFake();
		const sidebar = fakeNode(fake.doc, "details", { className: "bf-app__sidebar" });
		const diff = fakeNode(fake.doc, "div", { className: "rv-diff" });
		const reloadHint = fakeNode(fake.doc, "button", { id: "reload-hint" });
		const filter = fakeNode(fake.doc, "input", { id: "cb-filter" });
		const copy = fakeNode(fake.doc, "button", { id: "rv-copy" });
		const send = fakeNode(fake.doc, "button", { id: "rv-send" });
		for (const node of [sidebar, diff, reloadHint, filter, copy, send]) fake.doc.body.appendChild(node);
		const { deps, state } = keysDeps(fake, { narrow: 900, limits: { quote: 100, body: 1000 } });
		wireKeys(deps);
		expect(state.side).toHaveLength(1);
		expect(state.side[0]?.panel).toBe(sidebar);
		expect(state.side[0]?.query?.matches).toBe(false);
		expect(state.wrap[0]?.key).toBe("review-wrap");
		expect(state.wrap[0]?.button).toBeNull();
		// The page no longer owns the reload click: `liveBind` binds it once at construction.
		reloadHint.emit("click");
		expect(fake.win.reloaded).toBe(0);
		send.emit("click");
		expect(state.calls).toContain("openSend");
		copy.emit("click");
		await Promise.resolve();
		expect(state.calls).toContain("toast:No comments yet");
		// A click on a reviewed box routes through the document handler.
		const box = fakeNode(fake.doc, "input", { attrs: { "data-reviewed": "a.ts" } });
		box.checked = true;
		fake.doc.body.appendChild(box);
		fake.doc.emit("click", { target: box });
		expect(state.calls).toContain("markReviewed:a.ts:true");
		// The document's keydown reaches the page handler.
		fake.doc.body.appendChild(fakeNode(fake.doc, "button", { id: "rv-wrap" }));
		fake.doc.emit("keydown", { key: "w" });
		// The wired key handler is the document's own listener.
		expect(state.calls).not.toContain("moveCursor:1:false");
	});
});

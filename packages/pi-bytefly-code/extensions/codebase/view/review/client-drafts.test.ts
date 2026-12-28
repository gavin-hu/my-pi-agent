import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode, reviewDiffRow, reviewHelpers } from "../../../../fixtures/review-web.ts";
import {
	cancelComposer,
	closeComposer,
	composerAt,
	composerSpan,
	discardDraft,
	forgetDraft,
	keepDraft,
	keepTyping,
	migrateDrafts,
	newDraftId,
	restoreDrafts,
	storedDrafts,
	writeDrafts,
} from "./client-drafts.ts";
import type { DraftsDeps } from "./client-drafts.ts";
import type { ComposerOptions, ReviewData, ReviewEvent, ReviewNode, UnplaceableDraft } from "./client-state.ts";

function typingEvent(target: ReviewNode): ReviewEvent {
	return { target, preventDefault: () => {}, stopPropagation: () => {} };
}

function fileSection(fake: ReturnType<typeof createReviewFake>, path: string, lines: Array<[string, string]>) {
	const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	for (const [oldNo, newNo] of lines) section.appendChild(reviewDiffRow(fake.doc, oldNo, newNo));
	fake.doc.body.appendChild(section);
	return section;
}

function draftsDeps(fake: ReturnType<typeof createReviewFake>, data: ReviewData, overrides: Partial<DraftsDeps> = {}) {
	const state = {
		composed: [] as Array<{ path: string; line: number; side: string; opts: ComposerOptions }>,
		toasts: [] as string[],
		paints: { send: 0, orphans: 0 },
		flushes: 0,
		unplaceableDrafts: [] as UnplaceableDraft[],
	};
	const deps: DraftsDeps = {
		...reviewHelpers,
		doc: fake.doc,
		win: fake.win,
		data,
		rev: "rev-1",
		DRAFT_KEY: "rv-review-drafts",
		get unplaceableDrafts() {
			return state.unplaceableDrafts;
		},
		set unplaceableDrafts(value: UnplaceableDraft[]) {
			state.unplaceableDrafts = value;
		},
		composer: (path, line, side, opts) => {
			state.composed.push({ path, line, side, opts });
		},
		paintSend: () => {
			state.paints.send += 1;
		},
		paintOrphans: () => {
			state.paints.orphans += 1;
		},
		liveFlush: () => {
			state.flushes += 1;
		},
		toast: (message) => {
			state.toasts.push(message);
		},
		now: () => 1000,
		random: () => 0.25,
		...overrides,
	};
	return { deps, state };
}

describe("the draft store", () => {
	test("round-trip records through session storage, forgetting an empty store", () => {
		const fake = createReviewFake();
		const { deps } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		expect(storedDrafts(deps)).toEqual({});
		const all = {
			d1: { id: "d1", rev: "r", path: "a.ts", line: 2, side: "new", text: "hello" },
		};
		writeDrafts(deps, all);
		expect(storedDrafts(deps)).toEqual(all);
		writeDrafts(deps, {});
		expect(fake.win.sessionStorage.getItem("rv-review-drafts")).toBeNull();
		fake.win.sessionStorage.setItem("rv-review-drafts", "{bad");
		expect(storedDrafts(deps)).toEqual({});
	});

	test("mint an id against the store rather than the clock", () => {
		const fake = createReviewFake();
		const { deps } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		const first = newDraftId(deps, {});
		expect(first).toBe("d" + (1000).toString(36) + "-1-" + (0.25).toString(36).slice(2, 7));
		const second = newDraftId(deps, { [first]: { id: first, rev: "", path: "", line: 1, side: "new", text: "x" } });
		expect(second).not.toBe(first);
		expect(second.startsWith("d" + (1000).toString(36) + "-2-")).toBe(true);
	});

	test("keep a composer's record, delete it on empty text, and forget it by id", () => {
		const fake = createReviewFake();
		const { deps } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		keepDraft(deps, {
			id: "d1",
			path: "a.ts",
			line: 3,
			side: "new",
			endLine: 5,
			quote: "q",
			parent: "c1",
			text: "note",
		});
		expect(storedDrafts(deps).d1).toEqual({
			id: "d1",
			rev: "rev-1",
			path: "a.ts",
			line: 3,
			side: "new",
			endLine: 5,
			quote: "q",
			parent: "c1",
			text: "note",
		});
		keepDraft(deps, { id: "d1", path: "a.ts", line: 3, side: "new", text: "" });
		expect(storedDrafts(deps).d1).toBeUndefined();
		keepDraft(deps, { id: "d2", path: "b.ts", line: 1, side: "old", text: "x" });
		forgetDraft(deps, "d2");
		expect(storedDrafts(deps).d2).toBeUndefined();
	});

	test("read one composer's span, find it by anchor, and save the one typing lands in", () => {
		const fake = createReviewFake();
		const { deps, state } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		const wrap = fakeNode(fake.doc, "span", {
			className: "rv-compose",
			attrs: {
				"data-draft-id": "d9",
				"data-path": "a.ts",
				"data-line": "7",
				"data-side": "new",
				"data-end-line": "9",
				"data-quote": "quoted",
				"data-parent": "c2",
			},
		});
		const area = fakeNode(fake.doc, "textarea", { className: "bf-textarea" });
		area.value = "half written";
		wrap.appendChild(area);
		fake.doc.body.appendChild(wrap);
		expect(composerSpan(wrap)).toEqual({
			id: "d9",
			path: "a.ts",
			line: 7,
			side: "new",
			endLine: 9,
			quote: "quoted",
			parent: "c2",
			text: "half written",
		});
		expect(composerAt(fake.doc, "a.ts", 7, "new")).toBe(wrap);
		expect(composerAt(fake.doc, "a.ts", 7, "old")).toBeNull();
		keepTyping(deps, typingEvent(area));
		expect(storedDrafts(deps).d9?.text).toBe("half written");
		expect(state.paints.send).toBe(1);
		// A keystroke outside a composer saves nothing.
		const stray = fakeNode(fake.doc, "div");
		keepTyping(deps, typingEvent(stray));
		expect(state.paints.send).toBe(1);
	});

	test("migrate anchor-keyed records and drop non-objects", () => {
		const fake = createReviewFake();
		const { deps } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		const legacy: Record<string, unknown> = {
			"a.ts:2": { id: "", rev: "r", path: "a.ts", line: 2, side: "new", text: "old key" },
			good: { id: "good", rev: "r", path: "a.ts", line: 1, side: "new", text: "kept" },
			broken: "not a record",
		};
		migrateDrafts(deps, legacy as unknown as Parameters<typeof migrateDrafts>[1]);
		const keys = Object.keys(legacy);
		expect(keys).not.toContain("broken");
		expect(keys).toContain("good");
		expect(legacy["a.ts:2"]).toBeUndefined();
		const migrated = keys.filter((key) => key !== "good").map((key) => legacy[key] as { id: string; text: string });
		expect(migrated[0]?.text).toBe("old key");
		expect(migrated[0]?.id).toBeTruthy();
	});

	test("discard an unplaceable draft, close a composer and cancel with its record", () => {
		const fake = createReviewFake();
		const data: ReviewData = { limits: { quote: 100, body: 1000 } };
		const { deps, state } = draftsDeps(fake, data);
		keepDraft(deps, { id: "d1", path: "a.ts", line: 1, side: "new", text: "x" });
		const wrap = fakeNode(fake.doc, "span", { className: "rv-compose", attrs: { "data-draft-id": "d1" } });
		fake.doc.body.appendChild(wrap);
		keepDraft(deps, { id: "d2", path: "gone.ts", line: 4, side: "old", text: "lost" });
		deps.unplaceableDrafts = [{ id: "d2", path: "gone.ts", line: 4, side: "old", text: "lost" }];
		discardDraft(deps, "d2");
		expect(deps.unplaceableDrafts).toEqual([]);
		expect(storedDrafts(deps).d2).toBeUndefined();
		expect(state.toasts).toEqual(["Unsent comment discarded"]);
		expect(state.paints.orphans).toBe(1);
		cancelComposer(deps, wrap);
		expect(wrap.parentNode).toBeNull();
		expect(storedDrafts(deps).d1).toBeUndefined();
		expect(state.flushes).toBe(1);
		expect(state.paints.send).toBe(1);
		closeComposer(deps, null);
		expect(state.flushes).toBe(2);
	});

	test("restore a draft at its line, relocate a moved one, and list one with no line left", () => {
		const fake = createReviewFake();
		fileSection(fake, "a.ts", [
			["1", "1"],
			["2", "2"],
		]);
		fileSection(fake, "b.ts", [["10", "11"]]);
		fileSection(fake, "c.ts", [["1", ""]]);
		const data: ReviewData = {
			comments: [{ id: "c1", rel: "a.ts", line: 2, side: "new", body: "earlier note", state: "sent" }],
			limits: { quote: 100, body: 1000 },
		};
		const { deps, state } = draftsDeps(fake, data);
		writeDrafts(deps, {
			d1: { id: "d1", rev: "rev-1", path: "a.ts", line: 2, side: "new", parent: "c1", text: "at home" },
			d2: { id: "d2", rev: "rev-1", path: "b.ts", line: 3, side: "new", text: "moved" },
			d3: { id: "d3", rev: "rev-1", path: "missing.ts", line: 1, side: "new", text: "nowhere" },
			d4: { id: "d4", rev: "rev-0", path: "c.ts", line: 1, side: "old", text: "on old side" },
		});
		restoreDrafts(deps);
		expect(state.composed.map((c) => [c.path, c.line, c.side, c.opts.seed, c.opts.moved])).toEqual([
			["a.ts", 2, "new", "at home", false],
			["b.ts", 11, "new", "moved", true],
			["c.ts", 1, "old", "on old side", true],
		]);
		expect(state.composed[0]?.opts.parent).toBe("c1");
		expect(state.composed[0]?.opts.parentText).toBe("earlier note");
		expect(state.composed[1]?.opts.was).toBe("b.ts:3");
		expect(deps.unplaceableDrafts).toEqual([{ id: "d3", path: "missing.ts", line: 1, side: "new", text: "nowhere" }]);
		expect(storedDrafts(deps).d2?.line).toBe(11);
		expect(state.toasts.join("; ")).toContain("Unsent 2 comments restored");
		expect(state.toasts.join("; ")).toContain("1 comment moved to a line this diff draws");
		expect(state.paints.orphans).toBe(1);
		expect(state.paints.send).toBe(1);
	});

	test("a restored record drops when a composer already stands on its line", () => {
		const fake = createReviewFake();
		const section = fileSection(fake, "a.ts", [["1", "1"]]);
		const row = section.children[0] as ReviewNode;
		const open = fakeNode(fake.doc, "span", {
			className: "rv-compose",
			attrs: { "data-path": "a.ts", "data-line": "1", "data-side": "new" },
		});
		row.parentNode?.insertBefore(open, row.nextSibling);
		const { deps, state } = draftsDeps(fake, { limits: { quote: 100, body: 1000 } });
		writeDrafts(deps, { d1: { id: "d1", rev: "rev-1", path: "a.ts", line: 1, side: "new", text: "dup" } });
		restoreDrafts(deps);
		expect(state.composed).toEqual([]);
		expect(storedDrafts(deps).d1).toBeUndefined();
	});
});

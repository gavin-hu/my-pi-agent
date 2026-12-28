import { describe, expect, test } from "bun:test";
import {
	createReviewFake,
	fakeNode,
	reviewDiffRow,
	reviewHelpers,
	type FakeNode,
} from "../../../../fixtures/review-web.ts";
import {
	adopt,
	addComment,
	dropComment,
	markReviewed,
	paintChrome,
	paintOrphans,
	paintSend,
	paintStates,
	paintThreads,
	pendingCount,
	post,
	rowThreads,
	threadNode,
	typedComposers,
} from "./client-comments.ts";
import type { CommentsDeps } from "./client-comments.ts";
import type { PostAnswer, ReviewComment, ReviewData, ReviewNode, UnplaceableDraft } from "./client-state.ts";

function comment(id: string, overrides: Partial<ReviewComment> = {}): ReviewComment {
	return { id, rel: "a.ts", line: 1, side: "new", body: "note " + id, state: "sent", ...overrides };
}

function section(
	fake: ReturnType<typeof createReviewFake>,
	path: string,
	lines: Array<[string, string]> = [["1", "1"]],
) {
	const node = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	for (const [oldNo, newNo] of lines) node.appendChild(reviewDiffRow(fake.doc, oldNo, newNo));
	fake.doc.body.appendChild(node);
	return node;
}

function commentsDeps(
	fake: ReturnType<typeof createReviewFake>,
	data: ReviewData,
	overrides: Partial<CommentsDeps> = {},
) {
	const state = {
		urls: [] as string[],
		payloads: [] as Array<Record<string, unknown>>,
		answers: [] as PostAnswer[],
		toasts: [] as string[],
		calls: [] as string[],
		unplaceableComments: [] as ReviewComment[],
		unplaceableDrafts: [] as UnplaceableDraft[],
		forgotten: [] as string[],
		discarded: [] as string[],
		closed: [] as ReviewNode[],
		replyPressed: [] as Array<{ path: string; line: number; side: string; parent?: string }>,
	};
	const deps: CommentsDeps = {
		...reviewHelpers,
		doc: fake.doc,
		win: fake.win,
		data,
		token: "tok",
		rev: "rev-1",
		base: "/code/review/1",
		get unplaceableComments() {
			return state.unplaceableComments;
		},
		set unplaceableComments(value: ReviewComment[]) {
			state.unplaceableComments = value;
		},
		get unplaceableDrafts() {
			return state.unplaceableDrafts;
		},
		el: (tag, className, text) => fakeNode(fake.doc, tag, { className, text }),
		postJson: (url, payload) => {
			state.urls.push(url);
			state.payloads.push(payload as Record<string, unknown>);
			return Promise.resolve(state.answers.shift() ?? { ok: true, status: 200, body: null });
		},
		focusCursor: () => {
			state.calls.push("focusCursor");
		},
		filtered: () => {
			state.calls.push("filtered");
		},
		measureHeads: () => {
			state.calls.push("measureHeads");
		},
		paintProgress: () => {
			state.calls.push("paintProgress");
		},
		pressComposer: (path, line, side, opts) => {
			state.replyPressed.push({ path, line, side, parent: opts.parent });
		},
		discardDraft: (id) => {
			state.discarded.push(id);
		},
		forgetDraft: (id) => {
			state.forgotten.push(id);
		},
		closeComposer: (wrap) => {
			state.closed.push(wrap);
		},
		revealReload: () => {
			state.calls.push("revealReload");
		},
		toast: (message) => {
			state.toasts.push(message);
		},
		...overrides,
	};
	return { deps, state };
}

describe("the review threads and writes", () => {
	test("order a row's roots and replies by arrival, and keep a reply with no parent as a root", () => {
		const rows = rowThreads([
			comment("root", { line: 1 }),
			comment("reply1", { line: 1, parent: "root" }),
			comment("orphan", { line: 1, parent: "gone" }),
			comment("root2", { line: 1 }),
			comment("reply2", { line: 1, parent: "root" }),
		]);
		expect(rows.map((entry) => [entry.comment.id, entry.reply])).toEqual([
			["root", false],
			["reply1", true],
			["reply2", true],
			["orphan", false],
			["root2", false],
		]);
	});

	test("build a thread with reply and delete actions that call their owner", () => {
		const fake = createReviewFake();
		const { deps, state } = commentsDeps(fake, { limits: { quote: 100, body: 1000 } });
		const node = threadNode(deps, comment("c1", { parent: "p1", quote: "q" }), true);
		expect(node.getAttribute("data-thread")).toBe("c1");
		expect(node.getAttribute("data-parent")).toBe("p1");
		expect(node.querySelectorAll(".bf-btn")).toHaveLength(1);
		const root = threadNode(deps, comment("c2", { state: "draft" }), false);
		const buttons = root.querySelectorAll(".bf-btn");
		expect(buttons).toHaveLength(2);
		(buttons[0] as FakeNode | undefined)?.emit("click");
		expect(state.replyPressed).toEqual([{ path: "a.ts", line: 1, side: "new", parent: "c2" }]);
		state.answers.push({ ok: true, status: 200, body: null });
		(buttons[1] as FakeNode | undefined)?.emit("click");
		expect(state.urls[0]).toBe("/code/review/1/api/drop");
	});

	test("paint threads after their rows and list the ones with no line left", () => {
		const fake = createReviewFake();
		const a = section(fake, "a.ts", [
			["1", "1"],
			["2", "2"],
		]);
		const box = fakeNode(fake.doc, "div", { id: "rv-orphans" });
		const list = fakeNode(fake.doc, "div", { id: "rv-orphans-list" });
		const head = fakeNode(fake.doc, "div", { id: "rv-orphans-head" });
		box.appendChild(head);
		box.appendChild(list);
		fake.doc.body.appendChild(box);
		const data: ReviewData = {
			comments: [
				comment("c1"),
				comment("c2", { line: 1, parent: "c1" }),
				comment("c3", { line: 9 }),
				comment("c4", { rel: "hidden.ts", line: 1 }),
			],
			limits: { quote: 100, body: 1000 },
		};
		const { deps, state } = commentsDeps(fake, data);
		state.unplaceableDrafts = [{ id: "d1", path: "a.ts", line: 8, side: "new", text: "lost" }];
		paintThreads(deps);
		const row = a.children[0];
		expect(row?.nextSibling?.getAttribute("data-thread")).toBe("c1");
		expect(row?.nextSibling?.nextSibling?.getAttribute("data-thread")).toBe("c2");
		expect(state.unplaceableComments.map((c) => c.id)).toEqual(["c3"]);
		expect(box.hidden).toBe(false);
		expect(head.textContent).toContain("they were written");
		expect(list.children.length).toBe(2);
		const buttons = list.querySelectorAll(".bf-btn");
		(buttons[1] as FakeNode | undefined)?.emit("click");
		expect(state.discarded).toEqual(["d1"]);
		// A second paint removes the first paint's threads and re-places them.
		paintThreads(deps);
		expect(fake.doc.querySelectorAll(".rv-thread")).toHaveLength(2);
	});

	test("count pending drafts and typing, paint the send button, states and chrome", () => {
		const fake = createReviewFake();
		const sectionNode = section(fake, "a.ts");
		const notes = fakeNode(fake.doc, "span", { className: "cb-rail-row__notes" });
		const mark = fakeNode(fake.doc, "span", { className: "cb-rail-row__mark" });
		const rail = fakeNode(fake.doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } });
		rail.appendChild(notes);
		rail.appendChild(mark);
		fake.doc.body.appendChild(rail);
		const count = fakeNode(fake.doc, "span", { attrs: { "data-count": "" } });
		const reviewed = fakeNode(fake.doc, "input", { attrs: { "data-reviewed": "a.ts" } });
		sectionNode.appendChild(count);
		sectionNode.appendChild(reviewed);
		const send = fakeNode(fake.doc, "button", { id: "rv-send" });
		fake.doc.body.appendChild(send);
		const wrap = fakeNode(fake.doc, "span", {
			className: "rv-compose",
			attrs: { "data-path": "a.ts", "data-line": "1", "data-side": "new" },
		});
		const area = fakeNode(fake.doc, "textarea", { className: "bf-textarea" });
		area.value = "draft text";
		wrap.appendChild(area);
		fake.doc.body.appendChild(wrap);
		const data: ReviewData = {
			files: 2,
			comments: [comment("c1", { state: "draft" })],
			reviewed: ["a.ts"],
			limits: { quote: 100, body: 1000 },
		};
		const { deps, state } = commentsDeps(fake, data);
		expect(typedComposers(deps)).toHaveLength(1);
		expect(pendingCount(deps)).toBe(2);
		paintChrome(deps);
		expect(send.disabled).toBe(false);
		expect(send.getAttribute("data-count")).toBe("2");
		expect(send.textContent).toBe("Send feedback 2");
		expect(sectionNode.getAttribute("data-state")).toBe("reviewed");
		expect(rail.getAttribute("title")).toBe("a.ts — 1 comment, marked reviewed");
		expect(notes.textContent).toBe("1 comment");
		expect(count.textContent).toBe("1 comment");
		expect(reviewed.checked).toBe(true);
		expect(state.calls).toEqual(["paintProgress", "filtered", "measureHeads"]);
		wrap.parentNode?.removeChild(wrap);
		data.comments = [];
		paintSend(deps);
		expect(send.disabled).toBe(true);
		expect(send.textContent).toBe("Send feedback 0");
	});

	test("adopt a write's review and its first id, and report a refusal through toast and repaint", async () => {
		const fake = createReviewFake();
		const data: ReviewData = { limits: { quote: 100, body: 1000 } };
		const { deps, state } = commentsDeps(fake, data);
		state.answers.push({
			ok: true,
			status: 200,
			body: { review: { comments: [comment("c1")], reviewed: ["a.ts"] }, id: "r9" },
		});
		const answer = await post(deps, "/api/comment", { comment: { body: "x" } });
		expect(answer.ok).toBe(true);
		expect(state.payloads[0]?.token).toBe("tok");
		expect(state.payloads[0]?.rev).toBe("rev-1");
		expect(data.comments?.map((c) => c.id)).toEqual(["c1"]);
		expect(data.reviewed).toEqual(["a.ts"]);
		expect(fake.win.replaced).toEqual(["http://localhost/code/review/1/r9?token=tok"]);
		adopt(deps, { ok: true, status: 200, body: { id: "r10" } });
		expect(data.id).toBe("r9");
		state.answers.push({ ok: false, status: 409, body: { error: "moved" } });
		await post(deps, "/api/drop", { id: "c1" });
		expect(state.toasts).toContain("moved");
		expect(state.calls).toContain("revealReload");
		expect(state.calls).toContain("measureHeads");
		state.answers.push({ ok: true, status: 200, body: null });
		await markReviewed(deps, "a.ts", false);
		expect(state.toasts).toContain("Back to commented — a.ts");
	});

	test("save a composer, delete a comment, mark reviewed, and toast the state left", async () => {
		const fake = createReviewFake();
		const data: ReviewData = { comments: [comment("c1")], limits: { quote: 100, body: 1000 } };
		const { deps, state } = commentsDeps(fake, data);
		const wrap = fakeNode(fake.doc, "span", {
			className: "rv-compose",
			attrs: { "data-draft-id": "d1", "data-path": "a.ts", "data-line": "1", "data-side": "new" },
		});
		const area = fakeNode(fake.doc, "textarea", { className: "bf-textarea" });
		area.value = "new note";
		wrap.appendChild(area);
		fake.doc.body.appendChild(wrap);
		state.answers.push({
			ok: true,
			status: 200,
			body: { review: { comments: [comment("c1"), comment("c2")], reviewed: [] } },
		});
		await addComment(deps, wrap, "new note");
		expect(state.forgotten).toEqual(["d1"]);
		expect(state.closed).toEqual([wrap]);
		expect(state.calls).toContain("focusCursor");
		expect(state.toasts).toContain("Comment saved — a draft until you send it");
		state.answers.push({ ok: true, status: 200, body: null });
		await dropComment(deps, "c1");
		expect(state.urls).toContain("/code/review/1/api/drop");
		expect(state.toasts).toContain("Comment deleted");
		state.answers.push({ ok: true, status: 200, body: null });
		await markReviewed(deps, "b.ts", true);
		expect(state.toasts).toContain("Marked reviewed — b.ts");
		state.answers.push({ ok: true, status: 200, body: null });
		await markReviewed(deps, "a.ts", false);
		expect(state.toasts).toContain("Back to commented — a.ts");
		// A send wait queue exhausted: paintOrphans/paintSend are harmless no-ops without their boxes.
		paintOrphans(deps);
		paintStates(deps);
	});
});

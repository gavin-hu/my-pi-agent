import { describe, expect, test } from "bun:test";
import {
	createReviewFake,
	fakeNode,
	reviewDiffRow,
	reviewHelpers,
	type FakeNode,
} from "../../../../fixtures/review-web.ts";
import {
	closeSend,
	commentOnSelection,
	composer,
	flushComposers,
	openSend,
	paintSendList,
	pressComposer,
	sendNow,
} from "./client-composer.ts";
import type { ComposerDeps } from "./client-composer.ts";
import type { DraftAll } from "./client-drafts.ts";
import type { ComposerSpan, PostAnswer, ReviewData, SelectionResult } from "./client-state.ts";

function composerDeps(
	fake: ReturnType<typeof createReviewFake>,
	data: ReviewData,
	overrides: Partial<ComposerDeps> = {},
) {
	const state = {
		selection: { span: { path: "a.ts", line: 1, side: "new" } } as SelectionResult,
		stale: false,
		added: [] as Array<{ wrap: unknown; text: string }>,
		toasts: [] as string[],
		kept: [] as ComposerSpan[],
		forgotten: [] as string[],
		closed: [] as unknown[],
		cancelled: [] as unknown[],
		typed: [] as ComposerSpan[],
		posts: [] as Array<{ path: string; payload: Record<string, unknown> }>,
		answers: [] as PostAnswer[],
		drafts: {} as DraftAll,
		calls: [] as string[],
		stored: 0,
	};
	const deps: ComposerDeps = {
		...reviewHelpers,
		doc: fake.doc,
		win: fake.win,
		data,
		el: (tag, className, text) => fakeNode(fake.doc, tag, { className, text }),
		addComment: (wrap, text) => {
			state.added.push({ wrap, text });
		},
		post: (path, payload, done) => {
			state.posts.push({ path, payload });
			const answer = state.answers.shift() ?? { ok: true, status: 200, body: null };
			if (answer.ok && done) done();
			return Promise.resolve(answer);
		},
		staleCheck: (done) => {
			done(state.stale);
		},
		revealReload: () => {
			state.calls.push("revealReload");
		},
		toast: (message) => {
			state.toasts.push(message);
		},
		focusCursor: () => {
			state.calls.push("focusCursor");
		},
		paintThreads: () => {
			state.calls.push("paintThreads");
		},
		paintChrome: () => {
			state.calls.push("paintChrome");
		},
		paintSend: () => {
			state.calls.push("paintSend");
		},
		selectionSpan: () => state.selection,
		typedComposers: () => state.typed,
		storedDrafts: () => {
			state.stored += 1;
			return state.drafts;
		},
		newDraftId: () => "d-new",
		keepDraft: (span) => {
			state.kept.push(span);
		},
		forgetDraft: (id) => {
			state.forgotten.push(id);
		},
		closeComposer: (wrap) => {
			state.closed.push(wrap);
			wrap.remove();
		},
		cancelComposer: (wrap) => {
			state.cancelled.push(wrap);
		},
		keepTyping: (event) => {
			state.calls.push("keepTyping:" + String(event.target?.value ?? ""));
		},
		...overrides,
	};
	return { deps, state };
}

describe("the composer and send dialog", () => {
	test("comment on the selection: refusal says why, a span opens a composer through the stale check", () => {
		const fake = createReviewFake();
		const { deps, state } = composerDeps(fake, { limits: { quote: 100, body: 1000 } });
		state.selection = { refusal: "one side only" };
		commentOnSelection(deps);
		expect(state.toasts).toEqual(["one side only"]);
		state.selection = { span: { path: "a.ts", line: 2, side: "new", endLine: 3, quote: "text" } };
		const calls: string[] = [];
		deps.staleCheck = (done) => {
			calls.push("stale");
			done(true);
		};
		commentOnSelection(deps);
		expect(calls).toEqual(["stale"]);
		expect(state.calls).toContain("revealReload");
		expect(state.toasts).toContain(
			"the diff moved since this page rendered — reload the page, then comment on the line again",
		);
	});

	test("open a composer on a drawn line with its span, parent note, quote hint and draft id", () => {
		const fake = createReviewFake();
		const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		const row = reviewDiffRow(fake.doc, "1", "2");
		section.appendChild(row);
		fake.doc.body.appendChild(section);
		const data: ReviewData = { limits: { quote: 10, body: 20 } };
		const { deps, state } = composerDeps(fake, data);
		pressComposer(deps, "a.ts", 2, "new", {
			parent: "c1",
			parentText: "earlier",
			endLine: 4,
			quote: "quote",
			clipped: true,
			moved: true,
		});
		expect(state.stored).toBe(1);
		const wrap = fake.doc.querySelector(".rv-compose");
		expect(wrap?.getAttribute("data-draft-id")).toBe("d-new");
		expect(wrap?.getAttribute("data-line")).toBe("2");
		expect(wrap?.getAttribute("data-end-line")).toBe("4");
		expect(wrap?.getAttribute("data-quote")).toBe("quote");
		expect(wrap?.getAttribute("data-parent")).toBe("c1");
		expect(wrap?.querySelector(".bf-composer__head")?.textContent).toBe("reply on a.ts:2-4");
		const notes = wrap?.querySelectorAll(".bf-composer__note") ?? [];
		expect(notes[0]?.textContent).toBe("“earlier”");
		expect(notes[1]?.textContent).toBe("the quote stops at 10 characters");
		expect(notes[2]?.textContent).toBe("typed on the earlier diff — check the line");
		expect(wrap?.querySelector(".bf-btn--primary")?.textContent).toBe("Save comment");
		expect(wrap?.querySelector("textarea")?.getAttribute("aria-label")).toBe("Reply on a.ts:2");
		// Pressing again on the same line keeps one composer and updates its head.
		const again = composerDeps(fake, data, { newDraftId: () => "unused" });
		composer(again.deps, "a.ts", 2, "new", { parent: "c2", parentText: "new parent" });
		expect(fake.doc.querySelectorAll(".rv-compose")).toHaveLength(1);
		expect(again.state.kept).toHaveLength(1);
		expect(wrap?.getAttribute("data-parent")).toBe("c2");
		composer(again.deps, "a.ts", 2, "new", {});
		expect(wrap?.getAttribute("data-end-line")).toBeNull();
		expect(wrap?.getAttribute("data-quote")).toBeNull();
	});

	test("a composer outside the diff says so, and submitting checks empty and body limits", () => {
		const fake = createReviewFake();
		const data: ReviewData = { limits: { quote: 100, body: 5 } };
		const { deps, state } = composerDeps(fake, data);
		composer(deps, "gone.ts", 1, "new", {});
		expect(state.toasts).toContain("Select a line that is in the diff, then comment");
		const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		section.appendChild(reviewDiffRow(fake.doc, "1", "1"));
		fake.doc.body.appendChild(section);
		composer(deps, "a.ts", 1, "new", {});
		const wrap = fake.doc.querySelector(".rv-compose") as FakeNode | null;
		const area = wrap?.querySelector("textarea") as FakeNode | null;
		const save = wrap?.querySelector(".bf-btn--primary") as FakeNode | null;
		if (!area || !save) throw new Error("composer did not draw");
		save.emit("click");
		expect(state.toasts).not.toContain("A comment holds at most 5 characters");
		area.value = "too long";
		save.emit("click");
		expect(state.toasts).toContain("A comment holds at most 5 characters");
		area.value = " short ";
		area.emit("keydown", { key: "Enter", ctrlKey: true });
		expect(state.added).toHaveLength(1);
		expect(state.added[0]?.text).toBe("short");
		area.value = "short";
		area.emit("input", { target: area });
		expect(state.calls).toContain("keepTyping:short");
		const cancel = wrap?.querySelectorAll(".bf-btn--ghost")[0] as FakeNode | undefined;
		cancel?.emit("click");
		expect(state.cancelled).toHaveLength(1);
	});

	test("flush saves typed composers in order and stops at the first refusal", async () => {
		const fake = createReviewFake();
		const { deps, state } = composerDeps(fake, { limits: { quote: 100, body: 1000 } });
		state.typed = [
			{ id: "d1", path: "a.ts", line: 1, side: "new", text: "one", wrap: fakeNode(fake.doc, "span") },
			{
				id: "d2",
				path: "a.ts",
				line: 2,
				side: "new",
				endLine: 3,
				quote: "q",
				parent: "c1",
				text: "two",
				wrap: fakeNode(fake.doc, "span"),
			},
		];
		state.answers = [
			{ ok: true, status: 200, body: null },
			{ ok: false, status: 400, body: { error: "no" } },
		];
		const ok = await flushComposers(deps);
		expect(ok).toBe(false);
		expect(state.posts.map((p) => p.path)).toEqual(["/api/comment", "/api/comment"]);
		expect((state.posts[1]?.payload.comment as Record<string, unknown>).endLine).toBe(3);
		expect(state.forgotten).toEqual(["d1"]);
		expect(state.closed).toHaveLength(1);
		expect(state.calls).toContain("paintThreads");
		expect(state.calls).toContain("paintSend");
	});

	test("paint the send list, open only when there is something to send, and send now", async () => {
		const fake = createReviewFake();
		const title = fakeNode(fake.doc, "div", { id: "rv-send-title" });
		const list = fakeNode(fake.doc, "div", { id: "rv-send-list" });
		const confirm = fakeNode(fake.doc, "button", { id: "rv-send-confirm" });
		const main = fakeNode(fake.doc, "main", { id: "rv-main" });
		for (const node of [title, list, confirm, main]) fake.doc.body.appendChild(node);
		let opened = 0;
		let closed = 0;
		fake.win.rvSend = {
			open: () => {
				opened += 1;
			},
			close: () => {
				closed += 1;
			},
			isOpen: () => true,
		};
		const data: ReviewData = {
			comments: [{ id: "c1", rel: "a.ts", line: 2, side: "old", body: "note", state: "draft" }],
			limits: { quote: 100, body: 1000 },
		};
		const { deps, state } = composerDeps(fake, data);
		expect(paintSendList(deps)).toBe(1);
		expect(title.textContent).toBe("Send 1 comment to the session");
		expect(list.children).toHaveLength(1);
		expect(list.querySelector(".bf-option__ref")?.textContent).toBe("a.ts:2 (old)");
		expect(confirm.disabled).toBe(false);
		await openSend(deps);
		expect(opened).toBe(1);
		expect(fake.doc.activeElement).toBe(confirm);
		state.typed = [];
		const empty: ReviewData = { limits: { quote: 100, body: 1000 } };
		const emptyDeps = composerDeps(fake, empty).deps;
		await openSend(emptyDeps);
		expect(opened).toBe(1);
		state.answers.push({ ok: true, status: 200, body: null });
		await sendNow(deps);
		expect(closed).toBe(1);
		expect(state.calls).toContain("paintThreads");
		expect(state.calls).toContain("paintChrome");
		expect(fake.doc.activeElement).toBe(main);
		closeSend(deps);
		expect(closed).toBe(2);
	});
});

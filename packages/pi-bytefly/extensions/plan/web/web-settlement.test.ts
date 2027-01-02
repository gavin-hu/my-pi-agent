/** The settlements the page can post and the keys that reach them: one submit path, one keymap. */

import { describe, expect, test } from "bun:test";
import { keyRoute, peelEscape } from "@gavin-hu/pi-bytefly/lib/surface/page/note/keys.ts";
import {
	approveReview,
	busy,
	cancelReview,
	refineReview,
	sameNotes,
	saveReview,
	submitNotes,
	WEB_SETTLE_JS,
} from "./web-settle.ts";
import { handleKey, rememberSelection, WEB_KEYS_JS } from "./web-keys.ts";

describe("review settlement", () => {
	const harness = (answer: { ok: boolean; status: number; body: unknown }, over: Record<string, unknown> = {}) => {
		const painted: Array<{ text: string; kind?: string }> = [];
		const calls = {
			clean: 0,
			draft: 0,
			state: 0,
			reload: [] as string[],
			parked: 0,
			settled: [] as string[],
			sent: [] as string[],
			asked: [] as string[],
			handed: [] as string[],
			confirmed: [] as Array<{ door: string; sentence: string }>,
		};
		const deps = {
			token: () => "s3cret",
			// The fixture's review answers at the origin's root.
			base: () => "",
			role: () => "owner",
			notes: () => [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more" }],
			// The revision this page rendered: every write posts it back.
			rev: () => "7cfd09448eea",
			settled: () => false,
			setStatus: (text: string, kind?: string) => painted.push({ text, kind }),
			// A parking door's proof: which control says it, and the sentence it was handed.
			confirm: (door: string, sentence: string) => calls.confirmed.push({ door, sentence }),
			reload: (say: string) => calls.reload.push(say),
			clearDraft: () => (calls.draft += 1),
			markClean: () => (calls.clean += 1),
			markParked: () => (calls.parked += 1),
			markSettled: (kind: string) => calls.settled.push(kind),
			// The page paints the ask in `ask`; here it is the record of what was asked, and of every
			// handback — one per outcome, a success included.
			asking: () => false,
			parked: () => false,
			ask: (text: string) => calls.asked.push(text),
			handBack: (say?: string) => calls.handed.push(say ?? ""),
			settleStream: () => calls.settled.push("stream"),
			updateState: () => (calls.state += 1),
			confirmNoDraft: () => false,
			post: async (url: string) => {
				calls.sent.push(url);
				return answer;
			},
			send: async (url: string) => {
				calls.sent.push(url);
				return answer;
			},
			planMoved: "The plan changed on disk \u2014 reload to review again.",
			...over,
		} as Parameters<typeof submitNotes>[0];
		return { deps, painted, calls };
	};

	test("carries the source, safe to splice into the client bundle", () => {
		for (const fn of [busy, sameNotes, submitNotes, saveReview, approveReview, cancelReview]) {
			expect(WEB_SETTLE_JS.split(String(fn)).length, String(fn).slice(0, 40)).toBe(2);
		}
	});

	test("sameNotes compares the fields a save can change, not field order", () => {
		const one = { at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more", resolved: false };
		const two = { text: "say more", resolved: false, section: "outcome", at: "2026-12-09T10:00:00.000Z" };
		expect(sameNotes([one], [two])).toBe(true);
		expect(sameNotes([one], [])).toBe(false);
		expect(sameNotes([one], [{ ...one, text: "say less" }])).toBe(false);
	});

	test("a save with an unchanged note list asks for nothing", () => {
		const list = [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more" }];
		const { deps, painted, calls } = harness(
			{ ok: true, status: 200, body: { ok: true } },
			{ notes: () => list, islandNotes: () => [...list] },
		);
		expect(saveReview(deps)).toBeNull();
		expect(calls.sent).toEqual([]);
		expect(calls.parked).toBe(0);
		expect(calls.asked).toEqual([]);
		expect(painted).toEqual([{ text: "Nothing to save.", kind: "info" }]);
	});

	test("a save with a stored draft posts the list without the draft flag", async () => {
		const draft = [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more", draft: true }];
		let posted: { notes?: Array<Record<string, unknown>> } | undefined;
		const { deps, calls } = harness(
			{ ok: true, status: 200, body: { ok: true, rev: "rev-2" } },
			{
				notes: () => draft,
				islandNotes: () => draft,
				post: async (url: string, body: unknown) => {
					calls.sent.push(url);
					posted = body as { notes?: Array<Record<string, unknown>> };
					return { ok: true, status: 200, body: { ok: true, rev: "rev-2" } };
				},
			},
		);
		const result = await saveReview(deps);
		expect(result?.outcome).toBe("ok");
		expect(calls.parked).toBe(1);
		expect(posted?.notes).toEqual([{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more" }]);
	});

	test("deleting the last note still saves, so the deletion lands and parks", async () => {
		const before = [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more" }];
		const deleted = harness(
			{ ok: true, status: 200, body: { ok: true } },
			{ notes: () => [], islandNotes: () => before },
		);
		await saveReview(deleted.deps);
		expect(deleted.calls.sent.length).toBe(1);
		expect(deleted.calls.parked).toBe(1);
	});

	test("a success clears the draft, paints the sentence, and reports it once", async () => {
		const { deps, painted, calls } = harness({ ok: true, status: 200, body: { author: "mei" } });
		let onOk = 0;
		const result = await submitNotes(deps, "/api/feedback", "Saved.", "Could not save: ", () => (onOk += 1));
		expect(result.outcome).toBe("ok");
		expect(calls.clean).toBe(1);
		expect(calls.draft).toBe(1);
		expect(onOk).toBe(1);
		expect(painted).toEqual([{ text: "Saved.", kind: "saved" }]);
		// The ask answered, so the success path hands the verbs back too — the latch that never did.
		expect(calls.handed).toEqual([""]);
	});

	test("a save states the revision it was filed into, from the reply the route sends", async () => {
		// The revision is what makes "did my note land" a fact: a reply that names none leaves the sentence
		// as it was rather than printing a gap.
		const bare = harness({ ok: true, status: 200, body: { ok: true } });
		await submitNotes(bare.deps, "/api/feedback", "Filed into rev {rev}.", "Could not save: ", null);
		expect(bare.painted).toEqual([{ text: "Filed into rev {rev}.", kind: "saved" }]);
	});

	test("a conflict re-reads the revision that landed, carrying the draft, and says the server's reason", async () => {
		const { deps, calls } = harness({
			ok: false,
			status: 409,
			body: { error: "a link is bound to @mei" },
		});
		const result = await submitNotes(deps, "/api/comment", "posted", "failed: ", null);
		expect(result.outcome).toBe("conflict");
		// The press is not the draft's end: the page re-reads and carries it, so the reader presses
		// once more against text they can now see.
		expect(calls.reload).toEqual(["The plan changed; your comments are kept \u2014 check them, then save again."]);
		// The refusal hands the verbs back with its sentence, so the press it asks for can land.
		expect(calls.handed).toEqual(["a link is bound to @mei"]);
	});

	test("a conflict with no sentence of its own falls back to the plan-moved line", async () => {
		const { deps, calls } = harness({ ok: false, status: 409, body: null });
		await submitNotes(deps, "/api/comment", "posted", "failed: ", null);
		expect(calls.handed).toEqual(["The plan changed on disk \u2014 reload to review again."]);
	});

	test("a refusal surfaces the server's reason under the caller's prefix", async () => {
		const { deps, painted, calls } = harness({ ok: false, status: 422, body: { error: "comment is empty" } });
		const result = await submitNotes(deps, "/api/feedback", "saved", "Could not save: ", null);
		expect(result.outcome).toBe("failed");
		// The failure is the page's verbs coming back with the reason, not a line the settlement paints
		// itself: one call, so the sentence cannot be said twice (#1700).
		expect(painted).toEqual([]);
		expect(calls.handed).toEqual(["Could not save: comment is empty"]);
	});

	test("a settled review writes nothing at all", () => {
		const { deps, calls } = harness({ ok: true, status: 200, body: null }, { settled: () => true });
		expect(saveReview(deps)).toBeNull();
		expect(approveReview(deps)).toBeNull();
		expect(cancelReview(deps)).toBeNull();
		expect(calls.sent).toEqual([]);
	});

	/** A parked page: three dispositions are Pi's, and Back is the reader's way out (891858). */
	test("a parked page takes no disposition, and keeps its one door out", () => {
		const { deps, calls } = harness({ ok: true, status: 200, body: null }, { parked: () => true });
		for (const door of [() => saveReview(deps), () => refineReview(deps, "tighter"), () => approveReview(deps)])
			expect(door()).toBeNull();
		expect(calls.sent).toEqual([]);
		expect(cancelReview(deps)).not.toBeNull();
		expect(calls.sent).toEqual(["/api/cancel?token=s3cret"]);
	});

	test("a save parks the page and leaves its stream open; approving and cancelling end it", async () => {
		const save = harness({ ok: true, status: 200, body: { ok: true, rev: "9f8e" } });
		await saveReview(save.deps);
		// A save is a round: the comments are the model's, the page waits for the revision, and the
		// stream is the thing that will carry it — so nothing is marked settled and nothing closes.
		expect(save.calls.parked).toBe(1);
		expect(save.calls.settled).toEqual([]);
		// The press asked and then answered, so the verbs came back on both sides of the parking: the
		// ask is the status line's, the handback is what keeps a returned turn actionable (#1738).
		expect(save.calls.asked).toEqual(["Saving\u2026"]);
		expect(save.calls.handed).toEqual([""]);
		// The door that was pressed says the outcome, and the line stays empty: a success is not a state.
		expect(save.painted).toEqual([]);
		expect(save.calls.confirmed).toEqual([
			{ door: "save", sentence: "Filed into rev 9f8e \u2014 Pi is revising; this page follows it." },
		]);

		const approve = harness({ ok: true, status: 200, body: null });
		await approveReview(approve.deps);
		expect(approve.calls.settled).toEqual(["approved", "stream"]);
		expect(approve.calls.confirmed).toEqual([]);

		const close = harness({ ok: true, status: 200, body: null });
		await cancelReview(close.deps);
		expect(close.calls.settled).toEqual(["closed", "stream"]);
		expect(close.calls.sent).toEqual(["/api/cancel?token=s3cret"]);
		expect(close.painted.at(-1)).toEqual({ text: "Closed \u2014 return to Pi.", kind: undefined });

		const viewer = harness({ ok: true, status: 200, body: null }, { role: () => "viewer" });
		expect(cancelReview(viewer.deps)).toBeNull();
		expect(viewer.calls.sent).toEqual([]);
	});

	test("a refine parks like a save, and says so while the page waits", async () => {
		const refine = harness({ ok: true, status: 200, body: null });
		await refineReview(refine.deps, "tighten the steps");
		// The direction is answered like a save: the page keeps its stream and waits for the revision,
		// so nothing is settled and nothing closes (891858).
		expect(refine.calls.parked).toBe(1);
		expect(refine.calls.settled).toEqual([]);
		expect(refine.calls.handed).toEqual([""]);
		// Its own door answers, in the same two facts: the line empty, the confirmation on "refine".
		expect(refine.painted).toEqual([]);
		expect(refine.calls.confirmed.map((one) => one.door)).toEqual(["refine"]);
	});

	test("a half-written comment refuses the way out before anything is sent", async () => {
		const { deps, calls } = harness({ ok: true, status: 200, body: null }, { confirmNoDraft: () => true });
		expect(saveReview(deps)).toBeNull();
		expect(cancelReview(deps)).toBeNull();
		expect(calls.sent).toEqual([]);
	});

	test("a dropped close leaves a review, with its draft and its stream", async () => {
		// The copy promised a discarded draft, so the draft goes when the server says the review
		// closed — never when the reader asks. A server that never answers keeps the page, its
		// notes and the stream that will notice the tab closing (#1700).
		const { deps, calls } = harness({ ok: false, status: 500, body: null });
		await cancelReview(deps);
		expect(calls.sent).toEqual(["/api/cancel?token=s3cret"]);
		expect(calls.asked).toEqual(["Closing\u2026"]);
		expect(calls.settled).toEqual([]);
		expect(calls.draft).toBe(0);
		expect(calls.handed).toEqual(["Could not close: server returned 500"]);
	});

	test("a door pressed twice asks the server once", () => {
		// A keyboard is not a disabled button: every door asks whether its request is still out.
		const { deps, calls } = harness({ ok: true, status: 200, body: null }, { asking: () => true });
		expect(saveReview(deps)).toBeNull();
		expect(approveReview(deps)).toBeNull();
		expect(cancelReview(deps)).toBeNull();
		expect(calls.sent).toEqual([]);
	});
});

describe("review keyboard", () => {
	const harness = (over: Record<string, unknown> = {}) => {
		const calls: string[] = [];
		const deps = {
			// The role is the island's, not the controls': a page whose role says `viewer`
			// offers the reading keys whatever buttons happen to be on it.
			role: "owner",
			composerOpen: () => false,
			closeComposer: () => calls.push("closeComposer"),
			editOpen: () => false,
			closeEdit: () => calls.push("closeEdit"),
			modalOpen: () => false,
			shortcutsOn: () => true,
			cancel: () => calls.push("cancel"),
			sheetOpen: () => false,
			toggleSheet: () => calls.push("toggleSheet"),
			moveActive: (delta: number) => calls.push("move" + delta),
			commentOnActive: () => calls.push("comment"),
			askRefine: () => calls.push("refine"),
			askApprove: () => calls.push("approve"),
			save: () => calls.push("save"),
			hasSaveControl: () => true,
			hasApproveControl: () => true,
			typing: () => false,
			route: keyRoute,
			peelEscape: peelEscape,
			...over,
		} as Parameters<typeof handleKey>[1];
		const event = (key: string, more: Record<string, unknown> = {}) => {
			let prevented = 0;
			return {
				sent: { key, preventDefault: () => (prevented += 1), ...more } as Parameters<typeof handleKey>[0],
				get prevented() {
					return prevented;
				},
			};
		};
		return { deps, calls, event };
	};

	test("carries the source, safe to splice into the client bundle", () => {
		expect(WEB_KEYS_JS.split(String(handleKey)).length).toBe(2);
		expect(WEB_KEYS_JS.split(String(rememberSelection)).length).toBe(2);
	});

	test("r refines the whole plan, beside the key that comments on one block", () => {
		const owner = harness();
		handleKey(owner.event("r").sent, owner.deps);
		expect(owner.calls).toEqual(["refine"]);

		// A viewer is offered neither: the row is absent from the sheet and the key lands on nothing.
		const viewer = harness({ role: "viewer" });
		handleKey(viewer.event("r").sent, viewer.deps);
		expect(viewer.calls).toEqual([]);
	});

	test("Esc peels the editor, then the composer, then closes the review", () => {
		// The editor is the innermost layer: it is a change to a note already in the plan, so
		// Escape must put that note back, not close the review over it.
		const withEdit = harness({ editOpen: () => true, composerOpen: () => true });
		handleKey(withEdit.event("Escape").sent, withEdit.deps);
		expect(withEdit.calls).toEqual(["closeEdit"]);

		const withComposer = harness({ composerOpen: () => true });
		handleKey(withComposer.event("Escape").sent, withComposer.deps);
		expect(withComposer.calls).toEqual(["closeComposer"]);

		const bare = harness();
		handleKey(bare.event("Escape").sent, bare.deps);
		expect(bare.calls).toEqual(["cancel"]);
	});

	test("a dialog owns the keyboard, and the single keys can be turned off", () => {
		// A modal covers the page: `?` must not open the sheet behind it, and no content key
		// acts. Off is the reader's own switch; `?` still reaches the sheet that turns it on,
		// and Escape and the buttons keep working.
		const modal = harness({ modalOpen: () => true });
		for (const key of ["s", "a", "j", "c", "?"]) handleKey(modal.event(key).sent, modal.deps);
		expect(modal.calls).toEqual([]);

		const off = harness({ shortcutsOn: () => false });
		for (const key of ["s", "a", "j", "c", "v", "n"]) handleKey(off.event(key).sent, off.deps);
		expect(off.calls).toEqual([]);
		const question = off.event("?");
		handleKey(question.sent, off.deps);
		expect(off.calls).toEqual(["toggleSheet"]);
		expect(question.prevented).toBe(1);

		const peeling = harness({ shortcutsOn: () => false, composerOpen: () => true });
		handleKey(peeling.event("Escape").sent, peeling.deps);
		expect(peeling.calls).toEqual(["closeComposer"]);
	});

	test("a field owns the keyboard, and a modified key is never a shortcut", () => {
		const typing = harness({ typing: () => true });
		handleKey(typing.event("j").sent, typing.deps);
		handleKey(typing.event("?").sent, typing.deps);
		expect(typing.calls).toEqual([]);

		const modified = harness();
		handleKey(modified.event("s", { ctrlKey: true }).sent, modified.deps);
		handleKey(modified.event("k", { metaKey: true }).sent, modified.deps);
		expect(modified.calls).toEqual([]);
	});

	test("the sheet owns the keyboard while it is open, and ? is what opens it", () => {
		const closed = harness();
		const question = closed.event("?");
		handleKey(question.sent, closed.deps);
		expect(closed.calls).toEqual(["toggleSheet"]);
		expect(question.prevented).toBe(1);

		const open = harness({ sheetOpen: () => true });
		for (const key of ["j", "k", "c", "a", "s"]) handleKey(open.event(key).sent, open.deps);
		expect(open.calls).toEqual([]);
	});

	test("n and N walk the comments, v cycles the view", () => {
		const { deps, calls } = harness({
			moveComment: (delta: number) => calls.push("comment" + delta),
			cycleView: () => calls.push("view"),
		});
		handleKey({ key: "n", preventDefault() {} }, deps);
		handleKey({ key: "N", preventDefault() {} }, deps);
		handleKey({ key: "v", preventDefault() {} }, deps);
		expect(calls).toEqual(["comment1", "comment-1", "view"]);
	});

	test("does not answer a key the page never wired", () => {
		// The surface decides what is documented, and the same surface decides what acts:
		// a page without the walk leaves `n` to the browser rather than swallowing it.
		const { deps, calls } = harness();
		handleKey({ key: "n", preventDefault() {} }, deps);
		handleKey({ key: "v", preventDefault() {} }, deps);
		expect(calls).toEqual([]);
	});

	test("j and k walk, c comments, a approves", () => {
		const { deps, calls } = harness();
		handleKey({ key: "j", preventDefault() {} }, deps);
		handleKey({ key: "k", preventDefault() {} }, deps);
		handleKey({ key: "c", preventDefault() {} }, deps);
		handleKey({ key: "a", preventDefault() {} }, deps);
		expect(calls).toEqual(["move1", "move-1", "comment", "approve"]);
	});

	test("s saves for an owner and does nothing for a viewer", () => {
		// The key means "write my work down": an owner's save ends the review, and a viewer
		// has no save control for the key to stand for.
		const owner = harness();
		handleKey({ key: "s", preventDefault() {} }, owner.deps);
		expect(owner.calls).toEqual(["save"]);

		const viewer = harness({ role: "viewer", hasSaveControl: () => false });
		handleKey({ key: "s", preventDefault() {} }, viewer.deps);
		expect(viewer.calls).toEqual([]);
	});

	test("a release remembers the selection, and forgets it outside a block", () => {
		const remembered: Array<{ wrap: unknown; quote: string } | null> = [];
		const block = { querySelector: () => null } as never;
		const deps = {
			planEl: {} as never,
			settled: () => false,
			selectionIn: () => "the plan",
			setPending: (quote: { wrap: unknown; quote: string } | null) => remembered.push(quote),
		} as Parameters<typeof rememberSelection>[1];

		rememberSelection({ closest: () => block }, deps);
		expect(remembered).toEqual([{ wrap: block, quote: "the plan" }]);

		// A release outside any block clears what was there: the next click must not quote it.
		rememberSelection({ closest: () => null }, deps);
		expect(remembered).toEqual([{ wrap: block, quote: "the plan" }, null]);

		// A settled review remembers nothing at all.
		const settled = { ...deps, settled: () => true } as Parameters<typeof rememberSelection>[1];
		rememberSelection({ closest: () => block }, settled);
		expect(remembered).toHaveLength(2);
	});
});

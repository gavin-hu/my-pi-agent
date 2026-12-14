import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode } from "../../../../../../test/helpers/fixtures/review-web.ts";
import { liveApply, liveFlush, liveFrame, liveTyping, revealReload, staleCheck, startLive } from "./client-live.ts";
import type { LiveDeps, LiveStreamOptions } from "./client-live.ts";
import type { ReviewComment, ReviewEvent } from "./client-state.ts";

function frameEvent(data?: string): ReviewEvent {
	return { data, preventDefault: () => {}, stopPropagation: () => {} };
}

function liveDeps(fake: ReturnType<typeof createReviewFake>, overrides: Partial<LiveDeps> = {}) {
	const state = {
		calls: [] as string[],
		jsonUrls: [] as string[],
		jsonAnswer: { rev: "rev-2" } as unknown,
		stream: null as LiveStreamOptions | null,
		paintLive: [] as Array<{ tone: string; label: string; title?: string }>,
		liveStates: [] as string[],
		sendOpen: false,
	};
	const deps: LiveDeps = {
		doc: fake.doc,
		base: "/code/review/1",
		token: "tok",
		rev: "rev-1",
		liveChip: null as LiveDeps["liveChip"],
		livePending: null,
		liveSettled: false,
		adoptReview: () => {
			state.calls.push("adopt");
		},
		paintThreads: () => {
			state.calls.push("paintThreads");
		},
		paintChrome: () => {
			state.calls.push("paintChrome");
		},
		paintSendList: () => {
			state.calls.push("paintSendList");
		},
		isSendOpen: () => state.sendOpen,
		getJson: (url) => {
			state.jsonUrls.push(url);
			return Promise.resolve(state.jsonAnswer);
		},
		liveStream: (options) => {
			state.stream = options;
		},
		paintLive: (node, tone, label, title) => {
			state.paintLive.push({ tone, label, title });
			node.title = title ?? "";
		},
		paintLiveState: (_node, liveState) => {
			state.liveStates.push(liveState);
		},
		...overrides,
	};
	return { deps, state };
}

describe("the review live frame", () => {
	test("reveal the reload chip, and treat a moved revision on the press as stale", async () => {
		const fake = createReviewFake();
		const hint = fakeNode(fake.doc, "button", { id: "reload-hint" });
		hint.hidden = true;
		fake.doc.body.appendChild(hint);
		revealReload({ doc: fake.doc });
		expect(hint.hidden).toBe(false);
		const { deps, state } = liveDeps(fake);
		const seen: boolean[] = [];
		staleCheck(deps, (stale) => seen.push(stale));
		await Promise.resolve();
		expect(state.jsonUrls).toEqual(["/code/review/1/rev?token=tok"]);
		expect(seen).toEqual([true]);
		state.jsonAnswer = { rev: "rev-1" };
		staleCheck(deps, (stale) => seen.push(stale));
		await Promise.resolve();
		expect(seen).toEqual([true, false]);
		state.jsonAnswer = null;
		staleCheck(deps, (stale) => seen.push(stale));
		await Promise.resolve();
		expect(seen).toEqual([true, false, false]);
	});

	test("apply a frame through adopt and both repaints, listing the send dialog when open", () => {
		const fake = createReviewFake();
		const { deps, state } = liveDeps(fake);
		const review = { comments: [] as ReviewComment[], reviewed: ["a.ts"] };
		liveApply(deps, review);
		expect(state.calls).toEqual(["adopt", "paintThreads", "paintChrome"]);
		state.calls.length = 0;
		state.sendOpen = true;
		liveApply(deps, review);
		expect(state.calls).toEqual(["adopt", "paintThreads", "paintChrome", "paintSendList"]);
	});

	test("hold a frame while a composer is open and land it when the box closes", () => {
		const fake = createReviewFake();
		const { deps, state } = liveDeps(fake);
		expect(liveTyping(deps)).toBe(false);
		const wrap = fakeNode(fake.doc, "span", { className: "rv-compose" });
		fake.doc.body.appendChild(wrap);
		expect(liveTyping(deps)).toBe(true);
		liveFrame(deps, frameEvent(JSON.stringify({ review: { comments: [], reviewed: ["a.ts"] } })));
		expect(deps.livePending).not.toBeNull();
		expect(state.calls).toEqual([]);
		liveFlush(deps);
		expect(deps.livePending).toBeNull();
		expect(state.calls).toEqual(["adopt", "paintThreads", "paintChrome"]);
		// Nothing pending is a no-op.
		liveFlush(deps);
		expect(state.calls).toHaveLength(3);
	});

	test("a moved frame reveals the chip, a closed frame keeps its word, and a broken frame is ignored", () => {
		const fake = createReviewFake();
		const hint = fakeNode(fake.doc, "button", { id: "reload-hint" });
		hint.hidden = true;
		const chip = fakeNode(fake.doc, "span", { id: "rv-live" });
		fake.doc.body.appendChild(hint);
		fake.doc.body.appendChild(chip);
		const { deps, state } = liveDeps(fake, { liveChip: chip });
		liveFrame(deps, frameEvent(JSON.stringify({ moved: true })));
		expect(hint.hidden).toBe(false);
		expect(state.calls).toEqual([]);
		liveFrame(deps, frameEvent("not json"));
		expect(state.calls).toEqual([]);
		liveFrame(deps, frameEvent(JSON.stringify({ review: { comments: [], reviewed: [] } })));
		expect(state.calls).toEqual(["adopt", "paintThreads", "paintChrome"]);
		liveFrame(deps, frameEvent("closed"));
		expect(deps.liveSettled).toBe(true);
		expect(state.paintLive.at(-1)?.label).toBe("review closed");
		expect(state.paintLive.at(-1)?.tone).toBe("muted");
	});

	test("start the stream only with a chip, name both events, and let closed outrank stream words", () => {
		const fake = createReviewFake();
		const { deps, state } = liveDeps(fake);
		startLive(deps);
		expect(state.stream).toBeNull();
		const chip = fakeNode(fake.doc, "span", { id: "rv-live" });
		fake.doc.body.appendChild(chip);
		deps.liveChip = chip;
		startLive(deps);
		expect(state.stream?.url).toBe("/code/review/1/events");
		expect(state.stream?.token).toBe("tok");
		expect(state.stream?.events).toEqual(["review", "moved"]);
		state.stream?.words("live");
		expect(state.liveStates).toEqual(["live"]);
		deps.liveSettled = true;
		state.stream?.words("dead");
		expect(state.liveStates).toEqual(["live"]);
		deps.liveSettled = false;
		state.stream?.frame(frameEvent(JSON.stringify({ review: { comments: [], reviewed: [] } })));
		expect(state.calls).toContain("adopt");
	});
});

/**
 * The session's live-child pool: admission, abort mirroring, and the two lifetimes that meet here.
 */

import { describe, expect, test } from "bun:test";
import { createLiveChildren } from "./live.ts";

describe("the live-child pool", () => {
	test("reserves planned slots, refuses past the limit, and releases them on settle", () => {
		const live = createLiveChildren(4);
		expect(live.plan(2)).toBeUndefined();
		expect(live.plan(2)).toBeUndefined();
		const refusal = live.plan(1);
		expect(refusal).toContain("4 in flight");
		expect(refusal).toContain("plans 1");
		expect(refusal).toContain("at most 4");
		live.settle(2);
		expect(live.plan(2)).toBeUndefined();
	});

	test("a child mirrors its caller's abort, whether the caller aborts before or after open", () => {
		const live = createLiveChildren(4);
		const caller = new AbortController();
		const child = live.open(caller.signal);
		expect(child.signal.aborted).toBe(false);
		caller.abort();
		expect(child.signal.aborted).toBe(true);
		child.close();

		const already = new AbortController();
		already.abort();
		const mirrored = live.open(already.signal);
		expect(mirrored.signal.aborted).toBe(true);
		mirrored.close();
	});

	test("closing a child detaches the caller listener and drops it from abortAll", () => {
		const live = createLiveChildren(4);
		const caller = new AbortController();
		const closed = live.open(caller.signal);
		closed.close();
		caller.abort();
		expect(closed.signal.aborted).toBe(false);

		const openCaller = new AbortController();
		const open = live.open(openCaller.signal);
		live.abortAll();
		expect(open.signal.aborted).toBe(true);
		expect(closed.signal.aborted).toBe(false);
		open.close();
	});
});

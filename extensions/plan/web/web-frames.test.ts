/**
 * The review's frames: the bytes the server writes and the page reads back.
 *
 * A frame is the only thing between two processes that no compiler checks, so the codec is
 * driven on both sides here — the text `frameText` writes, the shape `parseFrame` accepts, the
 * bare kind an older server sent, and the one rule that decides whether a frame is news.
 */

import { describe, expect, test } from "bun:test";
import type { ReviewFrame } from "../types.ts";
import { frameIsNews, frameText, parseFrame } from "./web-frames.ts";

describe("the frame codec", () => {
	test("writes one line, whatever the frame carries", () => {
		// An event payload is one `data:` line, so a payload that wrapped would be read as two
		// events. Every field here is a kind, a hex revision or a number, and none of them wraps.
		const frames: ReviewFrame[] = [
			{ kind: "plan", rev: "a1b2c3d4e5f6" },
			{ kind: "comment", count: 3 },
			{ kind: "closed" },
		];
		for (const frame of frames) {
			const text = frameText(frame);
			expect(text.includes("\n"), text).toBe(false);
			expect(parseFrame(text)).toEqual(frame);
		}
	});

	test("reads the bare kind an older server sent, so a stale page still refetches", () => {
		// A page outlives its server in a cached response: the old payload must mean what it
		// meant, because a page that cannot read its stream simply stops updating.
		expect(parseFrame("plan")).toEqual({ kind: "plan" });
		expect(parseFrame(" comment\n")).toEqual({ kind: "comment" });
		expect(parseFrame("closed")).toEqual({ kind: "closed" });
	});

	test("answers nothing for a payload this build cannot act on", () => {
		for (const payload of ["   ", "{\"kind\":\"other\"}", "not a frame", "{}", "[\"plan\"]"]) {
			expect(parseFrame(payload), payload).toBeUndefined();
		}
		// The event's own data, which is not a string on every stream.
		expect(parseFrame(undefined)).toBeUndefined();
		expect(parseFrame({ kind: "plan" })).toBeUndefined();
	});

	test("drops a field it cannot trust rather than passing it on", () => {
		// The page compares these values, so a revision that is not a string or a count that is
		// not a number is dropped: the frame then says "something changed" without a claim.
		expect(parseFrame("{\"kind\":\"plan\",\"rev\":\"\"}")).toEqual({ kind: "plan" });
		expect(parseFrame("{\"kind\":\"plan\",\"rev\":5}")).toEqual({ kind: "plan" });
		expect(parseFrame("{\"kind\":\"comment\",\"count\":-1}")).toEqual({ kind: "comment" });
		expect(parseFrame("{\"kind\":\"comment\",\"count\":2.5,\"rev\":\"ab\"}")).toEqual({
			kind: "comment",
			count: 2.5,
			rev: "ab",
		});
	});

	test("a malformed payload whose first byte looks like JSON is nothing, not a throw", () => {
		expect(parseFrame("{\"kind\":\"plan\"")).toBeUndefined();
	});
});

describe("what a frame tells a page that already holds something", () => {
	const held = { rev: "a1b2c3d4e5f6", count: 2 };

	test("a plan frame is news unless the page renders that revision", () => {
		expect(frameIsNews({ kind: "plan", rev: held.rev }, held)).toBe(false);
		expect(frameIsNews({ kind: "plan", rev: "ffffffffffff" }, held)).toBe(true);
		// A frame with no revision cannot say the page is current, so it is news.
		expect(frameIsNews({ kind: "plan" }, held)).toBe(true);
	});

	test("a comment frame is news unless the page already lists that many", () => {
		expect(frameIsNews({ kind: "comment", count: held.count }, held)).toBe(false);
		expect(frameIsNews({ kind: "comment", count: 3 }, held)).toBe(true);
		expect(frameIsNews({ kind: "comment" }, held)).toBe(true);
	});

	test("a close is always news, because it is the page's last frame", () => {
		expect(frameIsNews({ kind: "closed" }, held)).toBe(true);
		expect(frameIsNews({ kind: "closed" }, { rev: "", count: 0 })).toBe(true);
	});
});

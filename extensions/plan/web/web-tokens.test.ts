/**
 * The token table: who a review's bearer token names.
 *
 * `createTokens` is what every review route asks "who is this" of — the router's `caller` is
 * its `get` — and it had no suite. The cases are the module header's rules, one token per role,
 * a removed token forgotten, plus the refusal every request starts with.
 */

import { describe, expect, test } from "bun:test";
import { createTokens } from "./web-tokens.ts";

describe("the token table", () => {
	test("mints one token per role, and each names its own caller", () => {
		const tokens = createTokens();
		const owner = tokens.mint("owner");
		const viewer = tokens.mint("viewer");
		// Two roles may never share one token: a viewer token would otherwise displace the
		// owner's and hand a viewer the approval route.
		expect(owner).not.toBe(viewer);
		expect(tokens.get(owner)).toEqual({ role: "owner" });
		expect(tokens.get(viewer)).toEqual({ role: "viewer" });
	});

	test("answers no caller for a token it did not mint", () => {
		const tokens = createTokens();
		const owner = tokens.mint("owner");
		const viewer = tokens.mint("viewer");
		// One character off, and the same length as the real thing: the comparison is the
		// value's, so a guess resolves to nobody rather than to the nearest entry.
		const wrong = `${owner[0] === "a" ? "b" : "a"}${owner.slice(1)}`;
		expect(wrong).toHaveLength(owner.length);
		expect(tokens.get(wrong)).toBeUndefined();
		expect(tokens.get(owner.slice(1))).toBeUndefined();
		expect(tokens.get("")).toBeUndefined();
		// A refusal is one token's answer: the table has not gone dark for the real links.
		expect(tokens.get(owner)).toEqual({ role: "owner" });
		expect(tokens.get(viewer)).toEqual({ role: "viewer" });
	});

	test("stops answering a revoked token, and keeps the one beside it", () => {
		const tokens = createTokens();
		const owner = tokens.mint("owner");
		const viewer = tokens.mint("viewer");
		tokens.revoke(viewer);
		expect(tokens.get(viewer)).toBeUndefined();
		expect(tokens.get(owner)).toEqual({ role: "owner" });
	});

	test("retries past a colliding generator, and never lets two roles share a token", () => {
		const answers = ["dup", "dup", "fresh"];
		const tokens = createTokens(() => answers.shift() ?? "fresh");
		expect(tokens.mint("owner")).toBe("dup");
		// The generator answered the taken token once more, and the table asked again.
		expect(tokens.mint("viewer")).toBe("fresh");
		expect(tokens.get("dup")).toEqual({ role: "owner" });
		expect(tokens.get("fresh")).toEqual({ role: "viewer" });

		// A generator that never stops repeating cannot leave two roles on one token either:
		// the table suffixes what it was given rather than handing out a taken token.
		const stuck = createTokens(() => "same");
		expect(stuck.mint("owner")).toBe("same");
		expect(stuck.mint("viewer")).not.toBe("same");
		expect(stuck.get("same")).toEqual({ role: "owner" });
	});
});

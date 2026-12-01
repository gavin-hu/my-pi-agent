/**
 * What a document may be, and the one projection a claim gets: a record's shape is the guard every
 * read is held to, and a claim's owner is named by the record its id resolves to.
 */

import { describe, expect, test } from "bun:test";
import { claimsWithLiveLabels } from "./record.ts";

describe("claimsWithLiveLabels", () => {
	/** A claim as the bus stores it: the label captured at the write, before any reader resolves it. */
	const claim = (owner: string, ownerLabel: string) => ({ path: "src/api", owner, ownerLabel, at: 100 });

	test("names a claim by its owner's current label, keeping the rest of the record", () => {
		expect(claimsWithLiveLabels([claim("s-1", "billing-core")], [{ id: "s-1", label: "renamed-core" }])).toEqual([
			{ path: "src/api", owner: "s-1", ownerLabel: "renamed-core", at: 100 },
		]);
	});

	test("keeps the captured label for an owner no record names", () => {
		expect(claimsWithLiveLabels([claim("s-1", "billing-core")], [{ id: "s-2", label: "peer" }])).toEqual([
			claim("s-1", "billing-core"),
		]);
	});

	test("returns the claim itself where the names already agree", () => {
		const kept = claim("s-1", "billing-core");
		expect(claimsWithLiveLabels([kept], [{ id: "s-1", label: "billing-core" }])[0]).toBe(kept);
	});
});

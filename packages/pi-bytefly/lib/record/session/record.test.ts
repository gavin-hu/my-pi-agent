/**
 * What a document may be, and the one projection a claim gets: a record's shape is the guard every
 * read is held to, a claim's owner is named by the record its id resolves to, and the pane a record
 * names is what tells a start whether the row it found is its own.
 */

import { describe, expect, test } from "bun:test";
import { claimsWithLiveLabels, paneOf, samePane } from "./record.ts";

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

describe("the pane a record names", () => {
	test("is the three facts a process is, and only the ones the writer could answer", () => {
		expect(paneOf({ pid: 7, host: "machine-a", startToken: "started-here" })).toEqual({
			pid: 7,
			host: "machine-a",
			startToken: "started-here",
		});
		// A platform with no `ps`, and a record written before this build had either field.
		expect(paneOf({ pid: 7 })).toEqual({ pid: 7 });
	});

	test("is the same pane when every fact a caller can name agrees", () => {
		const pane = { pid: 7, host: "machine-a", startToken: "started-here" };
		expect(samePane(pane, { ...pane })).toBe(true);
	});

	test("is another pane when the pid, the host or the start token differs", () => {
		const pane = { pid: 7, host: "machine-a", startToken: "started-here" };
		// A pid the machine reused: the token is the one fact that cannot be faked.
		expect(samePane(pane, { ...pane, pid: 8 })).toBe(false);
		expect(samePane(pane, { ...pane, startToken: "started-there" })).toBe(false);
		// A stranger's pid names a local process by coincidence, so the machine settles it first.
		expect(samePane(pane, { ...pane, host: "machine-b" })).toBe(false);
	});

	test("is the same pane when one side has no evidence to offer", () => {
		const named = { pid: 7, host: "machine-a", startToken: "started-here" };
		// A record an older build wrote, and a platform that cannot read a start time: "cannot tell"
		// is not a difference, so the pid carries the answer on its own.
		expect(samePane({ pid: 7 }, named)).toBe(true);
		expect(samePane(named, { pid: 7 })).toBe(true);
	});
});

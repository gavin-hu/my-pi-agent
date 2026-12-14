import { afterAll, describe, expect, test } from "bun:test";
import { utimesSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { busStoreFixture } from "../../../../../test/helpers/bus.ts";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { type ClaimsStore, createClaimsStore } from "./claims-store.ts";
import { recordTypes } from "./store.ts";
import type { ClaimConflict } from "./types.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/**
 * One claim store over a fresh bus directory, and a rival beside it over the same files.
 *
 * The two are the batch's window: a claim batch checks, publishes and settles, and the rival is what
 * a suite puts in one of those moments. Both are the module this file covers, constructed the way the
 * store constructs it, so a case proves the claim family rather than a shim over it.
 */
function claimsFixture(): { dir: string; store: ClaimsStore; rival: ClaimsStore } {
	const { dir } = busStoreFixture(temps);
	const store = createClaimsStore(dir, undefined, recordTypes);
	const rival = createClaimsStore(dir, undefined, recordTypes);
	return { dir, store, rival };
}

describe("claims", () => {
	test("is idempotent for the owner and conflicts for another", async () => {
		const { store } = claimsFixture();
		expect((await store.claimAll(["src/a.ts"], "s1", "one", 100)).claimed).toEqual(["src/a.ts"]);
		expect((await store.claimAll(["src/a.ts"], "s1", "one", 101)).claimed).toEqual(["src/a.ts"]);
		const other = await store.claimAll(["src/a.ts"], "s2", "two", 102);
		expect(other.claimed).toEqual([]);
		expect(other.conflicts[0]?.owner).toBe("s1");
		expect(await store.release("src/a.ts", "s2")).toBe(false);
		expect(await store.release("src/a.ts", "s1")).toBe(true);
		expect((await store.claimAll(["src/a.ts"], "s2", "two", 103)).claimed).toEqual(["src/a.ts"]);
	});

	test("claims a batch all or nothing, reporting every blocker", async () => {
		const { store } = claimsFixture();
		expect((await store.claimAll(["src/api"], "s1", "one", 100)).claimed).toEqual(["src/api"]);
		const blocked = await store.claimAll(["src/ui", "src/api"], "s2", "two", 101);
		expect(blocked.claimed).toEqual([]);
		expect(blocked.conflicts).toEqual([{ path: "src/api", owner: "s1", ownerLabel: "one" }]);
		expect((await store.claims()).map((claim) => claim.path)).toEqual(["src/api"]);
	});

	test("names a blocker once per path, however many files it holds under it", async () => {
		const { store } = claimsFixture();
		await store.claimAll(["src/a.ts", "src/b.ts"], "s1", "one", 100);
		const blocked = await store.claimAll(["src"], "s2", "two", 101);
		expect(blocked.claimed).toEqual([]);
		// One owner on one requested path is one fact: the caller prints a sentence per conflict,
		// and a second copy of the same sentence is noise rather than a second blocker.
		expect(blocked.conflicts).toEqual([{ path: "src", owner: "s1", ownerLabel: "one" }]);
	});

	test("gives a batch that loses the create race nothing to hold", async () => {
		const { store } = claimsFixture();
		const results = await Promise.all([
			store.claimAll(["src/a.ts", "src/b.ts"], "s1", "one", 100),
			store.claimAll(["src/a.ts", "src/b.ts"], "s2", "two", 100),
		]);
		expect(results.filter((result) => result.claimed.length > 0)).toHaveLength(1);
		const held = await store.claims();
		expect(held).toHaveLength(2);
		expect(new Set(held.map((claim) => claim.owner)).size).toBe(1);
	});

	test("a batch that loses a race gives back only what it created", async () => {
		const { store, rival } = claimsFixture();
		// One path held before the call, one this batch would create, and one a rival takes
		// in the window between the pre-check and that batch's own create.
		expect((await store.claimAll(["src/api"], "s1", "one", 100)).claimed).toEqual(["src/api"]);
		const lost = await store.claimAll(["src/api", "src/ui", "src/web"], "s1", "one", 101, {
			afterClaim: async (path) => {
				if (path === "src/ui") await rival.claimAll(["src/web"], "s2", "two", 101);
			},
		});
		expect(lost.claimed).toEqual([]);
		expect(lost.conflicts).toEqual([{ path: "src/web", owner: "s2", ownerLabel: "two" }]);
		// The rollback took back the path this batch published, and left alone the one the
		// same session already held — releasing that would hand a live path to nobody.
		expect((await store.claims()).map((claim) => [claim.path, claim.owner])).toEqual([
			["src/api", "s1"],
			["src/web", "s2"],
		]);
	});

	test("settles a race on overlapping paths to one owner", async () => {
		const { store, rival } = claimsFixture();
		// The pre-check reads the claims once, so a rival claims below `src` inside that window: both
		// publish, and the settle step leaves one owner holding.
		let rivalResult: { claimed: string[]; conflicts: ClaimConflict[] } | undefined;
		const mine = await store.claimAll(["src"], "s-b", "bee", 100, {
			afterCheck: async () => {
				rivalResult = await rival.claimAll(["src/api"], "s-a", "ay", 100);
			},
		});
		// One keeper, whichever half of the rule decides it — the earlier file, or the smaller owner
		// when both land in one tick — and the loser names the winner.
		const held = (await store.claims()).map((claim) => claim.path);
		expect(held).toHaveLength(1);
		const loser = [{ claimed: mine.claimed, conflicts: mine.conflicts }, rivalResult].filter(
			(result) => result !== undefined && result.claimed.length === 0,
		);
		expect(loser).toHaveLength(1);
		expect(loser[0]?.conflicts[0]?.owner).toBe(held.includes("src") ? "s-b" : "s-a");
	});

	test("a settle loss gives back only what the batch created, not what the session already held", async () => {
		const { dir, store, rival } = claimsFixture();
		// A path this session already holds, before any race — `reclaimHeld` on a resume is the
		// production call that looks like this.
		expect((await store.claimAll(["src/a.ts"], "s1", "one", 100)).claimed).toEqual(["src/a.ts"]);
		const lost = await store.claimAll(["src/a.ts", "lib/x"], "s1", "one", 101, {
			afterCheck: async () => {
				// The rival publishes `lib` after this batch's pre-check and before its first create, so
				// both pass: the settle decides that `lib/x` loses. `src/a.ts` was not this batch's, and a
				// session that gave it back would have lost a claim it legitimately held. State the rival's
				// write time: a filesystem tick coarser than the two writes would tie the mtimes and hand the
				// race to the smaller owner instead.
				await rival.claimAll(["lib"], "s2", "two", 101);
				utimesSync(busPaths(dir).claimOf("lib"), 0, 0);
			},
		});
		expect(lost.claimed).toEqual([]);
		expect(lost.conflicts).toEqual([{ path: "lib/x", owner: "s2", ownerLabel: "two" }]);
		expect((await store.claims()).map((claim) => [claim.path, claim.owner])).toEqual([
			["lib", "s2"],
			["src/a.ts", "s1"],
		]);
	});

	test("releases all claims owned by a session", async () => {
		const { store } = claimsFixture();
		await store.claimAll(["src/a.ts"], "s1", "one", 100);
		await store.claimAll(["src/b.ts"], "s2", "two", 100);
		expect(await store.releaseAll("s1")).toEqual(["src/a.ts"]);
		expect((await store.claims()).map((claim) => claim.path)).toEqual(["src/b.ts"]);
	});

	test("publishes a claim whole, so the loser of a race leaves no temp file", async () => {
		const { dir, store } = claimsFixture();
		expect((await store.claimAll(["src/a.ts"], "s1", "one", 100)).claimed).toEqual(["src/a.ts"]);
		expect((await store.claimAll(["src/a.ts"], "s2", "two", 101)).conflicts[0]?.owner).toBe("s1");
		expect(await store.claims()).toHaveLength(1);
		const names = await readdir(join(dir, "claims"));
		expect(names.filter((name) => name.endsWith(".tmp"))).toEqual([]);
	});

	test("republishes a claim whose file does not parse", async () => {
		const { dir, store } = claimsFixture();
		await store.claimAll(["src/a.ts"], "s1", "one", 100);
		const [file] = await readdir(join(dir, "claims"));
		if (!file) throw new Error("the claim file was not written");
		await writeFile(join(dir, "claims", file), "{");
		expect((await store.claimAll(["src/a.ts"], "s2", "two", 101)).claimed).toEqual(["src/a.ts"]);
		expect((await store.claims()).map((claim) => claim.owner)).toEqual(["s2"]);
	});
});

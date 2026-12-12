/**
 * The re-claim after a restart: a resumed pane takes back the paths of the cards it holds.
 *
 * The bus forgets a session's claims when its process ends, and a session resumed in a new process
 * is holding the same card — so the first turn makes one write the crossing rule does not, and that
 * write is this. Its own suite because the crossing's cases are the lane's and these are a restart's:
 * a case that mixed them would have to say which of the two it was about.
 */

import { describe, expect, test } from "bun:test";
import { claimsBus, claimsCard, CLAIMS_CTX as CTX } from "../../../../../test/helpers/claims.ts";
import { reclaimHeld, reconcileClaims, releaseFinished } from "./claims.ts";

describe("reclaimHeld", () => {
	test("claims only the paths of the cards held in execute, and says nothing on success", async () => {
		const claims = claimsBus();
		expect(
			await reclaimHeld(claims, CTX, [
				claimsCard("execute"),
				claimsCard("plan", ["src/plan"]),
				claimsCard("execute", []),
				claimsCard("done", ["src/done"]),
			]),
		).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api", "src/web"] }]);
	});

	test("names the path a peer holds, and the one it took beside it", async () => {
		// The answer was discarded before this case existed, which is how a re-claim that could not
		// happen at all stayed invisible. Now the path a peer holds no longer voids the batch, so the
		// line carries both halves: what the resumed pane holds again, and what it could not.
		const claims = claimsBus({
			claim: (paths) =>
				paths.includes("src/api")
					? { ok: true, claimed: [], conflicts: [{ path: "src/api", owner: "s-2", ownerLabel: "billing-core" }] }
					: { ok: true, claimed: [...paths], conflicts: [] },
		});
		expect(await reclaimHeld(claims, CTX, [claimsCard("execute")])).toBe(
			"#4: claimed 1 path, 1 path already held by billing-core",
		);
		expect(claims.sent).toEqual([
			{ call: "claim", paths: ["src/api", "src/web"] },
			{ call: "claim", paths: ["src/web"] },
		]);
	});

	test("is silent when the peer's path was the only one", async () => {
		// Nothing was taken and a peer holds one path: the refusal is the whole answer, worded as the
		// crossing words it so a resumed pane and a crossing read the same way.
		const claims = claimsBus({
			claim: { ok: true, claimed: [], conflicts: [{ path: "src/api", owner: "s-2", ownerLabel: "billing-core" }] },
		});
		expect(await reclaimHeld(claims, CTX, [claimsCard("execute", ["src/api"])])).toBe(
			"#4: nothing claimed — 1 path already held by billing-core",
		);
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
	});

	test("asks nothing without a bus, and turns a throw into its sentence", async () => {
		const quiet = claimsBus({ loaded: false });
		expect(await reclaimHeld(quiet, CTX, [claimsCard("execute")])).toBeUndefined();
		expect(quiet.sent).toEqual([]);
		const broken = claimsBus({ throws: true });
		expect(await reclaimHeld(broken, CTX, [claimsCard("execute")])).toBe("#4: not claimed (the bus went away)");
		expect(broken.sent).toHaveLength(1);
	});
});

describe("releaseFinished", () => {
	test("frees a finished card's paths and leaves an executing card's alone", async () => {
		// The hole this closes: `holdPaths` frees the *writer's* claims, so a seat that lands a peer's card
		// cannot free the peer's. This is the session that holds the card, letting go of its own.
		const claims = claimsBus();
		expect(
			await releaseFinished(claims, CTX, [claimsCard("execute", ["src/api"]), claimsCard("done", ["src/web"])]),
		).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["src/web"] }]);
	});

	test("keeps a path an executing card of the same session still names", async () => {
		// Two cards may name one area: a batch that freed it would take away what the other is working in.
		const claims = claimsBus();
		expect(
			await releaseFinished(claims, CTX, [
				claimsCard("execute", ["lib/workflow"]),
				claimsCard("done", ["lib/workflow", "docs"]),
			]),
		).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["docs"] }]);
	});

	test("asks nothing when every card is executing, or names no path", async () => {
		const claims = claimsBus();
		expect(await releaseFinished(claims, CTX, [claimsCard("execute"), claimsCard("done", [])])).toBeUndefined();
		expect(claims.sent).toEqual([]);
	});

	test("frees a path this session holds whose card left its set", async () => {
		// The leak: a claim whose card was dropped, archived, handed, reclaimed or landed by another
		// pane is in no card at all, and nothing revisited it until the process ended. The held list is
		// what the turn start reads from the bus, so the path is offered even though no card names it.
		const claims = claimsBus();
		expect(
			await releaseFinished(claims, CTX, [claimsCard("execute", ["src/web"])], ["src/web", "src/api"]),
		).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["src/api"] }]);
	});

	test("keeps a held path an executing card still names, and frees the rest", async () => {
		const claims = claimsBus();
		expect(
			await releaseFinished(
				claims,
				CTX,
				[claimsCard("execute", ["lib/workflow"])],
				["lib/workflow", "docs", "src/api"],
			),
		).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["docs", "src/api"] }]);
	});

	test("a held list with nothing to free asks the bus nothing", async () => {
		const claims = claimsBus();
		expect(await releaseFinished(claims, CTX, [claimsCard("execute", ["src/api"])], ["src/api"])).toBeUndefined();
		expect(claims.sent).toEqual([]);
	});

	test("is silent for a path that was never this session's, and says a bus that refused", async () => {
		// `notOwned` is the ordinary answer here — the crossing that entered `execute` may have been
		// another session's — and only a refusal is news to the pane reading its own line.
		const notOurs = claimsBus({ release: { ok: true, released: [], notOwned: ["src/web"] } });
		expect(await releaseFinished(notOurs, CTX, [claimsCard("done", ["src/web"])])).toBeUndefined();
		const broken = claimsBus({ throws: true });
		expect(await releaseFinished(broken, CTX, [claimsCard("done")])).toBe("paths not released (the bus went away)");
		const quiet = claimsBus({ loaded: false });
		expect(await releaseFinished(quiet, CTX, [claimsCard("done")])).toBeUndefined();
		expect(quiet.sent).toEqual([]);
	});
});

describe("reconcileClaims", () => {
	test("claims what it is executing and frees what it finished, in one turn", async () => {
		// The turn start's two writes are one rule read both ways, and a case that asked for one half
		// would pass with the other missing.
		const claims = claimsBus();
		expect(
			await reconcileClaims(claims, CTX, [claimsCard("execute", ["src/api"]), claimsCard("done", ["src/web"])]),
		).toBeUndefined();
		expect(claims.sent).toEqual([
			{ call: "claim", paths: ["src/api"] },
			{ call: "release", paths: ["src/web"] },
		]);
	});

	test("carries both failures on one line, the re-claim's and the release's", async () => {
		const claims = claimsBus({
			claim: {
				ok: true,
				claimed: [],
				conflicts: [{ path: "src/api", owner: "s-2", ownerLabel: "billing-core" }],
			},
			release: { ok: false, error: "the bus went away" },
		});
		expect(await reconcileClaims(claims, CTX, [claimsCard("execute", ["src/api"]), claimsCard("done")])).toBe(
			"#4: nothing claimed — 1 path already held by billing-core; paths not released (the bus went away)",
		);
	});
});

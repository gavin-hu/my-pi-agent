/**
 * The modules a landing takes out of the tree, and the one line that repairs the panes older than it.
 *
 * A landing is how a module moves under a running process (#1728): the pane keeps the specifier it
 * imported, so the file it names is gone and the merge cannot put it back. What the door owes that
 * pane is the list — read from the landing's own numstat, which it already prints as the proof — and
 * the word that re-reads what the process holds. The two rows that are a removal are a path deleted
 * without an addition and the old side of git's `old => new` spelling; a suite is nobody's import.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { LandRow } from "./card/git-call.ts";
import type { LandSeat, LandStore } from "./card/land-door.ts";
import { landCardDoor, movedModules, reloadLine } from "./card/land-door.ts";
import { SEAT_VERSION, type SeatNamer, type SeatRead } from "./card/seat-text.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { type Answer, CARD, cleanLanding, fakeGit, REVIEWED, SUBJECT } from "../../../../test/helpers/land-git.ts";

/** One numstat row, as the proof prints it. */
function row(path: string, added: number, deleted: number): LandRow {
	return { path, added, deleted };
}

const TEMPS = "packages/pi-bytefly/lib/record/session/temps.ts";

describe("the modules a merge took out of the tree", () => {
	test("names a path the merge deleted without adding to it", () => {
		expect(movedModules([row(TEMPS, 0, 12)])).toEqual([TEMPS]);
	});

	test("names the old side of a rename git factored around the part that changed", () => {
		// #1696's own shape: the move that broke every pane older than it.
		const spelled =
			"{packages/pi-bytefly/lib/record/session => packages/pi-bytefly-team/extensions/team/session}/temps.ts";
		expect(movedModules([row(spelled, 1, 1)])).toEqual([TEMPS]);
	});

	test("names the old side of a rename with no prefix to factor", () => {
		const spelled = "packages/pi-bytefly/lib/a/core.ts => packages/pi-bytefly/lib/b/core.ts";
		expect(movedModules([row(spelled, 2, 2)])).toEqual(["packages/pi-bytefly/lib/a/core.ts"]);
	});

	test("leaves a suite, a path outside the packs and a row git cannot count out", () => {
		// No product module imports a suite, no session imports `docs/`, and `-`/`-` is git declining
		// to count a binary — which no module is, so a zero on both sides names nothing.
		const rows = [row("packages/pi-bytefly/lib/a/old.test.ts", 0, 20), row("docs/x.ts", 0, 4), row(TEMPS, 0, 0)];
		expect(movedModules(rows)).toEqual([]);
	});

	test("says nothing about a module the merge only changed", () => {
		expect(movedModules([row(TEMPS, 3, 2)])).toEqual([]);
	});
});

describe("the reload clause", () => {
	test("is absent when the landing moved nothing", () => {
		expect(reloadLine([row("packages/pi-bytefly/lib/a/kept.ts", 4, 1)])).toBeUndefined();
	});

	test("reads one module in the singular and names the pane's own path", () => {
		const line = reloadLine([row(TEMPS, 0, 12)]) ?? "";
		expect(line).toContain("this merge took 1 module out of the tree");
		expect(line).toContain("every pane opened before it");
		expect(line).toContain("/reload");
		expect(line).toContain(TEMPS);
		expect(line).not.toContain("more");
	});

	test("names five and counts the rest, so a moved directory still fits a line", () => {
		const rows = [1, 2, 3, 4, 5, 6].map((n) => row(`packages/pi-bytefly/lib/a/m${n}.ts`, 0, 3));
		const line = reloadLine(rows) ?? "";
		expect(line).toContain("this merge took 6 modules out of the tree");
		expect(line).toContain("m5.ts");
		expect(line).not.toContain("m6.ts");
		expect(line).toContain("and 1 more");
	});
});

/** The card the door lands: in `execute`, with the spot-check the fixture card's own subject signs. */
const EXECUTED: Card = {
	...CARD,
	lane: "execute",
	owner: { label: "jack" },
	review: {
		by: "gavin",
		at: 10,
		verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: "worktree-one", sha: REVIEWED, subject: SUBJECT },
		evidence: promiseEvidence({}),
	},
} as Card;

const namer: SeatNamer = shortId;

const LEASED: SeatRead = {
	kind: "lease",
	lease: { v: SEAT_VERSION, holder: { id: "gavin" }, acquiredAt: 0, renewedAt: 0, leaseUntil: 10_000 },
};

/** The board the landing reads: one card, and the one write it makes, answered as the store does. */
function board(card: Card): { store: () => Promise<LandStore>; cross: () => Promise<undefined> } {
	return {
		cross: async () => undefined,
		store: async () => ({
			read: async () => card,
			mutate: async () => ({ ok: true, card, changed: true, dropped: false, archived: false }),
		}),
	};
}

/** Land the fixture card through the door, with every git command scripted. */
async function land(script: Record<string, Answer | Answer[]>) {
	const git = fakeGit(script);
	const pi = createFakePi({
		exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
			const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
			return { stdout: result.stdout, stderr: result.stderr, code: result.code };
		},
	}).pi;
	const seat = async (): Promise<LandSeat> => ({ read: LEASED, now: 0, namer, renew: async () => undefined });
	const answer = await landCardDoor({
		pi,
		runtime: board(EXECUTED),
		seat,
		ctx: { cwd: "/checkout" },
		me: { id: "gavin", label: "gavin" },
		card: CARD.id,
	});
	return { answer, git };
}

describe("the landed answer a pane older than the merge reads", () => {
	test("carries the clause between the proof and the publish, and still lands", async () => {
		const { answer, git } = await land(cleanLanding({ "diff --numstat": { stdout: `0\t12\t${TEMPS}\n` } }));
		expect(answer.kind).toBe("landed");
		const text = answer.kind === "landed" ? answer.text : "";
		expect(text).toContain("reload: this merge took 1 module out of the tree");
		expect(text).toContain(TEMPS);
		// The order a reader acts on: what merged, what it costs a pane, then where it published.
		expect(text.indexOf("reload:")).toBeGreaterThan(text.indexOf("proof:"));
		expect(text.indexOf("reload:")).toBeLessThan(text.indexOf("published:"));
		expect(git.argv("push")).toHaveLength(1);
	});

	test("says nothing when the merge moved no module", async () => {
		const { answer } = await land(cleanLanding());
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").not.toContain("reload:");
	});
});

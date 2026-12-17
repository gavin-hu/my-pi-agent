/**
 * The ask's one decision: reuse a run this board recorded, or make it.
 *
 * The suite is pure — cards and tree facts in, a plan out — so the rule that makes a review cheap is
 * provable without a process, and the cases that must *never* reuse (a moved tree, an unknown tree, a
 * dirty record, another command) are as direct as the case that must.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { type RecordedRun, planEvidence, recordedRuns, reusedEvidence } from "./evidence.ts";

/** A green run of `cmd` on `sha`'s tree, recorded at `at`. */
function run(cmd: string, sha: string, tree: string, at = 900, extra: Partial<Verification> = {}): Verification {
	return { cmd, exit: 0, at, sha, tree, ...extra };
}

/** One card carrying a recorded run, in the shape the board writes: a sign, or a presented ask. */
function cardWith(id: string, verified: Verification, where: "sign" | "request" = "sign"): Card {
	const card = { id, title: `card ${id}`, lane: "execute" } as unknown as Card;
	return where === "sign"
		? { ...card, review: { by: "ann", at: 900, verified } }
		: {
				...card,
				contract: {
					goal: "",
					acceptance: "",
					scopeOut: "",
					verify: verified.cmd,
					request: { by: "ann", at: 900, verified },
				},
			};
}

const TREE = { sha: "38eaf6c7e", tree: "b0a1c2" };

describe("recordedRuns", () => {
	test("reads both places a run is written, and names the card that made it", () => {
		const cards = [
			cardWith("1", run("bun run check", "a", "t1")),
			cardWith("2", run("bun test x", "b", "t2"), "request"),
		];
		expect(recordedRuns(cards)).toEqual([
			{ card: "1", run: run("bun run check", "a", "t1") },
			{ card: "2", run: run("bun test x", "b", "t2") },
		]);
	});

	test("keeps only a green, clean run: a red one and a dirty one prove nothing", () => {
		const cards = [
			cardWith("1", { ...run("bun run check", "a", "t1"), exit: 1 }),
			cardWith("2", { ...run("bun run check", "a", "t1"), dirty: ["src/x.ts"] }),
			cardWith("3", run("bun run check", "a", "t1")),
		];
		expect(recordedRuns(cards).map((entry) => entry.card)).toEqual(["3"]);
	});

	test("a card with no record, or a record with no run, contributes nothing", () => {
		const bare = { id: "9", title: "t", lane: "backlog" } as unknown as Card;
		const legacy = {
			id: "8",
			title: "t",
			lane: "done",
			review: { by: "ann", at: 5, byInstruction: "reason" },
		} as unknown as Card;
		expect(recordedRuns([bare, legacy])).toEqual([]);
	});
});

describe("planEvidence", () => {
	const recorded: RecordedRun[] = [{ card: "7", run: run("bun run check", TREE.sha, TREE.tree) }];

	test("reuses a green record of the same command on the same tree, and cites the card", () => {
		expect(planEvidence({ cmd: "bun run check", target: TREE, recorded })).toEqual({ kind: "reuse", run: recorded[0] });
	});

	test("runs when the tree moved, even with the command and the branch unchanged", () => {
		const moved = { sha: "9f9f9f9", tree: "d4d4d4" };
		expect(planEvidence({ cmd: "bun run check", target: moved, recorded })).toEqual({
			kind: "run",
			cmd: "bun run check",
		});
	});

	test("runs when the command differs, so a narrower check cannot ride a wider one", () => {
		expect(planEvidence({ cmd: "bun test test/", target: TREE, recorded })).toEqual({
			kind: "run",
			cmd: "bun test test/",
		});
	});

	test("never reuses against a tree git could not place", () => {
		// No sha, no tree, and only one of the two: each is an unplaceable tree rather than a match.
		for (const target of [{}, { sha: TREE.sha }, { tree: TREE.tree }, undefined]) {
			expect(planEvidence({ cmd: "bun run check", target, recorded })).toEqual({
				kind: "run",
				cmd: "bun run check",
			});
		}
	});

	test("a card whose contract names no command asks for no run at all", () => {
		expect(planEvidence({ cmd: undefined, target: TREE, recorded })).toBeUndefined();
	});

	test("one dirty candidate is not evidence, but a clean record of the same tree still is", () => {
		const mixed: RecordedRun[] = [
			{ card: "1", run: { ...run("bun run check", TREE.sha, TREE.tree), dirty: ["src/x.ts"] } },
			{ card: "2", run: run("bun run check", TREE.sha, TREE.tree) },
		];
		expect(planEvidence({ cmd: "bun run check", target: TREE, recorded: mixed })).toEqual({
			kind: "reuse",
			run: mixed[1],
		});
	});
});

describe("reusedEvidence", () => {
	test("keeps the run's own moment and names the card it came from", () => {
		const record: RecordedRun = { card: "7", run: run("bun run check", TREE.sha, TREE.tree, 1_234) };
		expect(reusedEvidence(record)).toEqual({
			cmd: "bun run check",
			exit: 0,
			at: 1_234,
			sha: TREE.sha,
			tree: TREE.tree,
			reused: { card: "7" },
		});
	});
});

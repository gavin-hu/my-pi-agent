/**
 * The board's half of the plan store: a path is a plan only if it is this repository's
 * plan store and the file is there. Nothing here reads a plan.
 */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { canCreateSymlinks } from "../../test/helpers/platform.ts";
import { shortenPath } from "../core/format.ts";
import type { Card } from "../board/card.ts";
import { gonePlans, planForContract, planForExecute, planIsGone, proved } from "./artifact.ts";
import { contractRoute } from "./transitions.ts";

const ROOT = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-board-artifact-")));
const STORE = join(ROOT, "plans", "abc123");
const OTHER_STORE = join(ROOT, "plans", "def456");
const OUTSIDE = join(ROOT, "elsewhere");
mkdirSync(STORE, { recursive: true });
mkdirSync(OTHER_STORE, { recursive: true });
mkdirSync(OUTSIDE, { recursive: true });
afterAll(() => {
	rmSync(ROOT, { recursive: true, force: true });
});

const symlinkTest = (canCreateSymlinks() ? test : test.skip) as typeof test;

/** A written plan in the store. */
function plan(name = "2026-10-29-1005-board-flow.md"): string {
	const path = join(STORE, name);
	writeFileSync(path, "# Board flow\n");
	return path;
}
/** A card as the gate reads it: an id, a lane, and the plan path it recorded. */
function card(lane: Card["lane"], planPath: string | undefined, id = "92"): Pick<Card, "id" | "lane" | "planPath"> {
	return { id, lane, planPath };
}

describe("planForContract", () => {
	test("records the plan's name inside the store, not this host's path", () => {
		const path = plan();
		expect(planForContract(STORE, path)).toEqual({ record: "2026-10-29-1005-board-flow.md" });
	});

	test("accepts a bare name, and records the same one", () => {
		plan();
		expect(planForContract(STORE, "2026-10-29-1005-board-flow.md")).toEqual({
			record: "2026-10-29-1005-board-flow.md",
		});
	});

	test("keeps the subdirectory a recorded plan sits in", () => {
		// The store writes one file directly in it, but a path it already holds stays where it is a
		// name rather than flattening to its file name.
		mkdirSync(join(STORE, "rounds"), { recursive: true });
		const nested = join(STORE, "rounds", "2026-10-29-1005-second.md");
		writeFileSync(nested, "# Second\n");
		expect(planForContract(STORE, nested)).toEqual({ record: join("rounds", "2026-10-29-1005-second.md") });
	});

	test("refuses a path outside the store, naming the store", () => {
		const outside = join(OUTSIDE, "one.md");
		writeFileSync(outside, "# elsewhere\n");
		expect(planForContract(STORE, outside)).toEqual({
			error: `${shortenPath(outside)} is not in this repository's plan store; \`plan\` action \`write\` saves into ${shortenPath(STORE)}.`,
		});
	});

	test("refuses a file the store holds but the name rule does not", () => {
		// Not "outside the store": the reader's next step is a different name, not another place.
		const notes = join(STORE, "notes.txt");
		writeFileSync(notes, "notes\n");
		expect(planForContract(STORE, notes)).toEqual({
			error: `${shortenPath(notes)} is not a markdown plan; \`plan\` action \`write\` saves into ${shortenPath(STORE)}.`,
		});
	});

	test("expands the `~/…` form, and refuses it when it is not in the store", () => {
		// The form `plan` action `write` displays; a home path is outside a store under a temp dir.
		const checked = planForContract(STORE, "~/nowhere/one.md");
		expect("error" in checked && checked.error).toContain("is not in this repository's plan store");
		expect("error" in checked && checked.error).toContain(shortenPath(STORE));
	});

	test("refuses a plan that was never written", () => {
		const future = join(STORE, "future.md");
		expect(planForContract(STORE, future)).toEqual({
			error: `${shortenPath(future)} does not exist; \`plan\` action \`write\` saves the plan, and \`contract\` records the path it returns.`,
		});
	});

	test("refuses a directory named like a plan", () => {
		const path = join(STORE, "dir.md");
		mkdirSync(path, { recursive: true });
		expect(planForContract(STORE, path)).toEqual({
			error: `${shortenPath(path)} is not a file; record the markdown file \`plan\` action \`write\` saves.`,
		});
	});

	test("refuses a dotfile", () => {
		const path = join(STORE, ".hidden.md");
		writeFileSync(path, "# hidden\n");
		expect(planForContract(STORE, path)).toEqual({
			error: `${shortenPath(path)} is not a markdown plan; \`plan\` action \`write\` saves into ${shortenPath(STORE)}.`,
		});
	});

	test("keeps a path to one line, so a refusal cannot forge one", () => {
		const checked = planForContract(STORE, `${join(STORE, "a.md")}\n# done`);
		expect("error" in checked && checked.error.includes("\n")).toBe(false);
	});

	symlinkTest("refuses a link to a plan outside the store", () => {
		const outside = join(OUTSIDE, "linked.md");
		writeFileSync(outside, "# elsewhere\n");
		symlinkSync(outside, join(STORE, "link.md"));
		const checked = planForContract(STORE, join(STORE, "link.md"));
		expect("error" in checked && checked.error).toContain("is not in this repository's plan store");
	});
});

describe("planForExecute", () => {
	test("accepts the plan an older card recorded by absolute path, and binds the fact to that record", () => {
		// A card written before names were kept holds this host's path, and is read as one.
		const path = plan("recorded.md");
		expect(planForExecute(STORE, card("execute", path))).toEqual({ record: path });
	});

	test("resolves a recorded name on a host whose store holds the file, where a recorded path would not", () => {
		// The record is the plan's name, so it is about the plan rather than about the machine that
		// wrote it: the file is in another host's store, and this one's copy is gone.
		const name = "2026-10-29-1005-shared.md";
		const contract = planForContract(STORE, plan(name));
		if ("error" in contract) throw new Error(contract.error);
		writeFileSync(join(OTHER_STORE, name), "# Shared\n");
		rmSync(join(STORE, name), { force: true });
		expect(contract.record).toBe(name);
		expect(planForExecute(OTHER_STORE, card("execute", contract.record))).toEqual({ record: name });
		// The host that contracted it no longer holds a plan at that name: the fact is about the
		// plan, and a store without one refuses it the way it refuses a deleted plan.
		expect(planForExecute(STORE, card("execute", contract.record))).toEqual({
			error: `the plan recorded for #92 is gone (${shortenPath(join(STORE, name))}); move it back to plan, then record it with \`contract\`.`,
		});
	});

	test("admits a plan refined after it was recorded, because the check is presence, not bytes", () => {
		// The sign covers the three lines and the path, and `plan` action `steps` rewrites the
		// file after approval: an edit must not close the gate the approval opened.
		const path = plan("refined.md");
		expect(planForExecute(STORE, card("execute", path))).toEqual({ record: path });
		writeFileSync(path, "# Refined\n\n- [x] one\n");
		expect(planForExecute(STORE, card("execute", path))).toEqual({ record: path });
	});

	test("refuses a plan deleted while the card is still in plan, where contract works", () => {
		const path = join(STORE, "deleted.md");
		expect(planForExecute(STORE, card("plan", path))).toEqual({
			error: `the plan recorded for #92 is gone (${shortenPath(path)}); record it with \`contract\`.`,
		});
	});

	test("names the route back through plan when the card is already executing", () => {
		// `contract` is written in plan and nowhere else, so the way out has to say so.
		const path = join(STORE, "deleted.md");
		expect(planForExecute(STORE, card("execute", path))).toEqual({
			error: `the plan recorded for #92 is gone (${shortenPath(path)}); move it back to plan, then record it with \`contract\`.`,
		});
	});

	test("refuses a legacy path outside the store, with the same route", () => {
		const outside = join(OUTSIDE, "legacy.md");
		writeFileSync(outside, "# legacy\n");
		const checked = planForExecute(STORE, card("blocked", outside));
		expect("error" in checked && checked.error).toContain("outside this repository's plan store");
		expect("error" in checked && checked.error).toContain("move it back to plan");
	});
});

describe("contractRoute", () => {
	test("names a route that is legal in the lane the card is in", () => {
		expect(contractRoute({ lane: "plan" })).toBe("record it with `contract`.");
		// `contract` is written in plan, so a card elsewhere has to get back there first.
		expect(contractRoute({ lane: "execute" })).toBe("move it back to plan, then record it with `contract`.");
		expect(contractRoute({ lane: "blocked" })).toBe("move it back to plan, then record it with `contract`.");
		// From the pool the missing step is the claim, not the move.
		expect(contractRoute({ lane: "backlog" })).toBe("claim it, then record it with `contract`.");
		expect(contractRoute({ lane: "done" })).toBe("a finished card's plan cannot change.");
	});
});

describe("proved", () => {
	test("takes a fact and a question alike", () => {
		const fact = planForExecute(STORE, card("execute", plan()));
		expect(proved(fact)).toEqual(fact);
		expect(proved(() => fact)).toEqual(fact);
	});

	test("a question taken after the file went answers for the moment it was taken", () => {
		// The whole point of the thunk: a door proves before the store's lock, so the answer has to be
		// read where the write happens rather than where the door was.
		const path = plan("vanishes.md");
		const deferred = () => planForExecute(STORE, card("execute", path));
		expect(proved(deferred)).toMatchObject({ record: path });
		rmSync(path, { force: true });
		expect(proved(deferred)).toMatchObject({ error: expect.stringContaining("is gone") });
	});
});

describe("planIsGone", () => {
	test("names a recorded plan that is no longer there, in the lanes a gate is asked from", () => {
		const path = plan("lost.md");
		rmSync(path, { force: true });
		expect(planIsGone(STORE, card("execute", path))).toBe(true);
		expect(planIsGone(STORE, card("plan", path))).toBe(true);
		// A finished card on a dead plan is history, and a pool card re-plans on its next claim.
		expect(planIsGone(STORE, card("done", path))).toBe(false);
		expect(planIsGone(STORE, card("backlog", path))).toBe(false);
		expect(planIsGone(STORE, card("execute", undefined))).toBe(false);
	});

	test("resolves a recorded name through the store, so a named plan is not called gone", () => {
		// The badge is drawn from this answer, and a name stat'ed against the working directory would
		// report every plan this build recorded as gone.
		const kept = plan("named.md");
		expect(planIsGone(STORE, card("execute", "named.md"))).toBe(false);
		expect(planIsGone(STORE, card("execute", "never-written.md"))).toBe(true);
		rmSync(kept, { force: true });
		expect(planIsGone(STORE, card("execute", "named.md"))).toBe(true);
	});

	test("a surviving plan is not gone, and a set names only the cards that lost one", () => {
		const kept = plan("kept.md");
		const lost = plan("lost-again.md");
		rmSync(lost, { force: true });
		expect(planIsGone(STORE, card("execute", kept))).toBe(false);
		expect(
			gonePlans(STORE, [
				{ id: "1", lane: "execute", planPath: kept },
				{ id: "2", lane: "execute", planPath: "lost-again.md" },
				{ id: "3", lane: "done", planPath: "lost-again.md" },
			]),
		).toEqual(new Set(["2"]));
	});
});

describe("a plan recorded before the store moved", () => {
	// #771 filed the store under `repos/<id>/plans`, and a card written before it records a path in
	// the flat `<agent-dir>/plans/<key>` tree. That tree is read for one release, and only where a
	// record names it: nothing new is written there.
	const AGENT = join(ROOT, "legacy-agent");
	const REPOS_STORE = join(AGENT, "repos", "bc5568fd39b6", "plans");
	const FLAT_STORE = join(AGENT, "plans", "8872d3adda0e");

	test("is executable while the flat store still holds it, and gone once it does not", () => {
		mkdirSync(REPOS_STORE, { recursive: true });
		mkdirSync(FLAT_STORE, { recursive: true });
		const recorded = join(FLAT_STORE, "2026-11-23-0023-one-type-on-the-facts-line.md");
		writeFileSync(recorded, "# Facts line\n");
		// The store moved, not the plan: a record that names the readable flat tree still executes,
		// and it is not drawn as gone on the card's face.
		expect(planForExecute(REPOS_STORE, card("execute", recorded))).toEqual({ record: recorded });
		expect(planIsGone(REPOS_STORE, card("execute", recorded))).toBe(false);
		rmSync(recorded, { force: true });
		expect(proved(planForExecute(REPOS_STORE, card("execute", recorded)))).toMatchObject({
			error: expect.stringContaining("is gone"),
		});
		expect(planIsGone(REPOS_STORE, card("execute", recorded))).toBe(true);
	});

	test("is still refused as a contract, which names the store plans live in", () => {
		mkdirSync(FLAT_STORE, { recursive: true });
		const recorded = join(FLAT_STORE, "2026-11-23-0023-an-old-one.md");
		writeFileSync(recorded, "# Old\n");
		expect(proved(planForContract(REPOS_STORE, recorded))).toMatchObject({
			error: expect.stringContaining("is not in this repository's plan store"),
		});
		rmSync(recorded, { force: true });
	});

	test("is not reached by a bare name, because a name belongs to this store", () => {
		// A bare name is the half a card keeps for another host to join to its own store, so it can
		// only mean a plan of the current one — the flat tree holds what the move left, not a home.
		mkdirSync(FLAT_STORE, { recursive: true });
		writeFileSync(join(FLAT_STORE, "2026-11-23-0023-flat-only.md"), "# Flat\n");
		expect(planIsGone(REPOS_STORE, card("execute", "2026-11-23-0023-flat-only.md"))).toBe(true);
	});
});

/**
 * The rollup as text: the headline a lead reads first, then one line per group.
 *
 * These sentences are shown twice — in the `board` tool's result and in `team`'s
 * `/team` — so the cases here are about the facts they carry and the order they carry
 * them in, not about spacing.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { buildRound } from "../board/round.ts";
import { minuteOldCards } from "../../../../../test/helpers/fixtures/board-cards.ts";
import {
	formatRound,
	HOLDING_OF_JS,
	holdingLine,
	holdingOf,
	liveLabelOf,
	RAN_CLAUSE_JS,
	ranClause,
	type RosterLabel,
	roundTally,
	withLiveOwner,
} from "../round/round-text.ts";
import { buildView } from "@gavin-hu/pi-bytefly-team/extensions/team/card/view.ts";

const NOW = 1_760_000_000_000;
const UNTOUCHED_MS = 30 * 60 * 1_000;

/** A complete contract a session has presented a run against: what makes a spot-check owed (#1274). */
const PRESENTED = {
	goal: "g",
	acceptance: "a",
	scopeOut: "s",
	verify: "bun run check",
	request: { by: "billing-core", at: NOW },
};

// A card a minute old, as the store would have written it.
const card = minuteOldCards(NOW);

describe("formatRound", () => {
	test("counts what a lead decides on, then names each group's cards", () => {
		const cards = [
			card("1"),
			card("2", { lane: "execute", owner: { label: "billing-core" }, contract: PRESENTED }),
			card("3", {
				lane: "blocked",
				owner: { label: "billing-core" },
				waiting: { why: "gateway", by: "gavin", at: NOW, person: true },
				notes: [{ by: "x", at: NOW, text: "gateway" }],
			}),
			card("4", { lane: "done", owner: { label: "billing-other" } }),
		];
		// The groups overlap on purpose: #2 is live for its owner, awaiting the spot-check its presentation
		// asked for, and requested because that signature is one a keyboard can give now — one line each
		// says all three (#1274).
		expect(formatRound(cards, buildRound(cards, NOW)).split("\n")).toEqual([
			"2 owners · 4 features · 0 ready · 1 unassigned · 0 shelved · 0 unplanned · 0 awaiting approval · 1 awaiting review · 0 untold · 1 requested · 1 blocked · 0 untouched · 1 done, 1 archivable",
			"billing-core (2 cards): #2 execute, #3 blocked",
			"billing-other (0 cards, 1 done)",
			"unassigned (1): #1",
			"unreviewed (1): #2",
			"requested (1): #2",
			"blocked (1): #3 — held by gavin (a person): gateway",
			"1 done, 1 archivable",
		]);
	});

	test("counts the closes made by instruction on the count they qualify", () => {
		const cards = [
			card("4", {
				lane: "done",
				owner: { label: "billing-other" },
				review: { by: "you", at: NOW, byInstruction: "closed on my instruction" },
			}),
			card("5", { lane: "done", owner: { label: "billing-other" }, review: { by: "lead", at: NOW } }),
		];
		// The card keeps its own sentence either way: this is the one line a lead scans before
		// opening anything, so it says how many of the history were not signed at the gate.
		expect(formatRound(cards, buildRound(cards, NOW)).split("\n")[0]).toContain(
			"2 done, 1 by instruction, 2 archivable",
		);
	});

	test("an owner who finished everything keeps its line and its count", () => {
		const cards = [card("4", { lane: "done", owner: { label: "billing-other" } })];
		const lines = formatRound(cards, buildRound(cards, NOW)).split("\n");
		expect(lines).toContain("billing-other (0 cards, 1 done)");
	});

	test("names a contract that is still missing a line, which is the one a lead looks at", () => {
		const cards = [card("2", { lane: "plan", owner: { label: "billing-core" } })];
		expect(formatRound(cards, buildRound(cards, NOW))).toContain("unplanned (1): #2");
	});

	test("names a complete contract nobody has read, as its own queue", () => {
		const cards = [
			card("2", {
				lane: "plan",
				owner: { label: "billing-core" },
				planPath: "plans/demo.md",
				contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" },
			}),
		];
		expect(formatRound(cards, buildRound(cards, NOW))).toContain("unapproved (1): #2");
	});

	test("an untouched card in flight is not unplanned-by-accident", () => {
		const stale = card("2", { lane: "execute", owner: { label: "billing-core" }, planPath: "p.md" });
		const aged = { ...stale, updatedAt: NOW - UNTOUCHED_MS - 1 };
		expect(formatRound([aged], buildRound([aged], NOW))).toContain("untouched (1): #2");
	});

	test("names an executing card whose run was presented, before the card is untouched", () => {
		// The lead's half of the flow is two signatures, so the text states both queues. This one is owed
		// from the presentation (#1274): a card that has not started has no run to spot-check.
		const fresh = card("2", {
			lane: "execute",
			owner: { label: "billing-core" },
			planPath: "p.md",
			contract: PRESENTED,
		});
		const lines = formatRound([fresh], buildRound([fresh], NOW)).split("\n");
		expect(lines).toContain("unreviewed (1): #2");
		expect(lines[0]).toContain("1 awaiting review");
		expect(lines).not.toContain("untouched (1): #2");
	});

	test("leaves an executing card nothing was presented for out of the review queue", () => {
		// The other half of #1274: the lane alone does not owe a signature, and a card that never started
		// must not read as one a person can sign.
		const unstarted = card("2", { lane: "execute", owner: { label: "billing-core" }, planPath: "p.md" });
		const lines = formatRound([unstarted], buildRound([unstarted], NOW)).split("\n");
		expect(lines.join("\n")).not.toContain("unreviewed");
		expect(lines[0]).toContain("0 awaiting review");
	});

	test("an empty board is a headline of zeroes, not a refusal", () => {
		expect(formatRound([], buildRound([], NOW))).toBe(
			"0 owners · 0 features · 0 ready · 0 unassigned · 0 shelved · 0 unplanned · 0 awaiting approval · 0 awaiting review · 0 untold · 0 requested · 0 blocked · 0 untouched · 0 done",
		);
	});

	test("marks the counts a reader acts on, and nothing the board is merely made of", () => {
		const cards = [card("2", { lane: "execute", owner: { label: "billing-core" } })];
		const tally = roundTally(cards, buildRound(cards, NOW));
		// The six a card waits on somebody for, in the order the headline prints them. A surface that
		// shows a decision keeps these and drops the rest, which is why the mark exists rather than a
		// second list of group names beside this one.
		expect(tally.filter((entry) => entry.kind !== undefined).map((entry) => entry.kind)).toEqual([
			"unplanned",
			"approval",
			"review",
			"untold",
			"requested",
			"blocked",
			"untouched",
		]);
		// The headline is these words joined: one count, one sentence, whichever surface prints it.
		expect(tally.map((entry) => entry.word).join(" · ")).toBe(
			formatRound(cards, buildRound(cards, NOW)).split("\n")[0],
		);
	});
});

describe("the owners the bus has no record of", () => {
	/** A bus that has recorded `labels`. */
	const bus = (...labels: string[]): RosterLabel[] => labels.map((label) => ({ label }));
	const finished = [
		card("1", { lane: "done", owner: { label: "billing-old" } }),
		card("2", { lane: "done", owner: { label: "billing-older" } }),
		card("3", { lane: "done", owner: { label: "billing-older" } }),
	];
	const working = card("4", { lane: "execute", owner: { label: "billing-core" }, planPath: "p.md" });

	test("are left out of the rollup, and of the count that opens it", () => {
		const cards = [...finished, working];
		const lines = formatRound(cards, buildRound(cards, NOW), bus("billing-core")).split("\n");
		expect(lines.some((line) => line.includes("with no record"))).toBe(false);
		expect(lines.some((line) => line.startsWith("billing-old"))).toBe(false);
		// The headline counts what a reader can find a line for, so the block and the count agree.
		expect(lines[0]?.startsWith("1 owner ")).toBe(true);
		expect(lines).toContain("3 done, 3 archivable");
	});

	test("are named one at a time when the bus has no record of nobody", () => {
		// No roster is "we cannot say", not "there is no record": a board with the bus unloaded
		// prints what it printed before the rule existed.
		const cards = [...finished, working];
		const lines = formatRound(cards, buildRound(cards, NOW)).split("\n");
		expect(lines.some((line) => line.startsWith("billing-old (0 cards, 1 done)"))).toBe(true);
	});

	test("keep a row when the bus knows them, even holding nothing", () => {
		const lines = formatRound(finished, buildRound(finished, NOW), bus("billing-old", "billing-older")).split("\n");
		expect(lines).toContain("billing-old (0 cards, 1 done)");
		expect(lines).toContain("billing-older (0 cards, 2 done)");
	});

	test("keep a row when they hold a card, because the queue is reporting its work", () => {
		const lines = formatRound([working], buildRound([working], NOW), bus()).split("\n");
		expect(lines).toContain("billing-core (1 card): #4 execute");
	});
});

describe("the run clause three surfaces print", () => {
	const VERIFY = "bun run check";

	test("names the command, the tree it ran in, and the commit and branch there", () => {
		// One sentence for the transcript's card, the person's line, and the page's dialog. The tree is
		// the half a commit cannot say: the same commit backs a branch and the checkout it was cut from.
		expect(
			ranClause({ cmd: VERIFY, exit: 0, at: NOW, root: "/repo", sha: "1d3a8ce3", branch: "main", checkout: true }),
		).toBe(" · ran `bun run check` in the checkout (exit 0, main @ 1d3a8ce3)");
		// A worktree keeps its path: it is the tree a reviewer has to enter to reproduce a red.
		expect(ranClause({ cmd: VERIFY, exit: 0, at: NOW, root: "/repo/.pi/worktrees/x", branch: "worktree-x" })).toBe(
			" · ran `bun run check` in /repo/.pi/worktrees/x (exit 0, worktree-x)",
		);
	});

	test("reads a record written before the tree had a name exactly as it did", () => {
		// The compatibility the field must not spend: an old sign prints its path and its commit, with no
		// new word in it, and a record with nothing at all prints the command and the exit.
		expect(ranClause({ cmd: VERIFY, exit: 0, at: NOW, root: "/repo", sha: "1d3a8ce3" })).toBe(
			" · ran `bun run check` in /repo (exit 0, 1d3a8ce3)",
		);
		expect(ranClause({ cmd: VERIFY, exit: 1, at: NOW })).toBe(" · ran `bun run check` (exit 1)");
		expect(ranClause(undefined)).toBe("");
	});

	test("names a size gate that did not run, and stays quiet about one that did", () => {
		// Only the skip is news: a repository that keeps the gates answers `ran` on every sign, and a
		// constant segment would train the reader to skip the sentence that carries the difference (#481).
		expect(ranClause({ cmd: VERIFY, exit: 0, at: NOW, sizeGates: { ran: true } })).toBe(
			" · ran `bun run check` (exit 0)",
		);
		expect(
			ranClause({ cmd: VERIFY, exit: 0, at: NOW, sizeGates: { skipped: "no test/module-sizes.test.ts in this repo" } }),
		).toBe(" · ran `bun run check` (exit 0) · size gates: skipped (no test/module-sizes.test.ts in this repo)");
	});

	test("is the same body the browser receives, safe to splice into a script", () => {
		expect(RAN_CLAUSE_JS).toBe(String(ranClause));
		const browserClause = new Function(`return (${RAN_CLAUSE_JS});`)() as typeof ranClause;
		const run = {
			cmd: VERIFY,
			exit: 0,
			at: NOW,
			root: "/repo",
			branch: "main",
			checkout: true,
			behind: { base: "origin/main", sha: "20fdf9c7" },
		} as const;
		expect(browserClause(run)).toBe(ranClause(run));
	});

	test("names the base that moved, and says nothing when it has not", () => {
		// The fact is the landing's, not the run's: a tree behind its base signs a tree the merge will not
		// reproduce, and the holder pays for it with a sync merge and a second sign. Which sync is owed
		// is the trial merge's answer (card #1073): a clean one forbids the sync after the sign, and a
		// conflict is the one sync worth taking first.
		expect(ranClause({ cmd: VERIFY, exit: 0, at: NOW, behind: { base: "origin/main", sha: "20fdf9c7" } })).toBe(
			" · ran `bun run check` (exit 0) · origin/main moved to 20fdf9c7: sync before the merge, or the sign names a tree the landing will not reproduce",
		);
		expect(
			ranClause({ cmd: VERIFY, exit: 0, at: NOW, behind: { base: "origin/main", sha: "20fdf9c7" }, clean: true }),
		).toBe(
			" · ran `bun run check` (exit 0) · origin/main moved to 20fdf9c7, and merges clean: merge `origin/main` into the branch, run `bun run check` on that merge, then `card resign` and `card present` to sign it",
		);
		expect(
			ranClause({ cmd: VERIFY, exit: 0, at: NOW, behind: { base: "origin/main", sha: "20fdf9c7" }, clean: false }),
		).toBe(
			" · ran `bun run check` (exit 0) · origin/main moved to 20fdf9c7, and does not merge clean: sync before the sign, then present again",
		);
		expect(ranClause({ cmd: VERIFY, exit: 0, at: NOW })).toBe(" · ran `bun run check` (exit 0)");
	});
});

describe("what a session is holding", () => {
	test("names the one card, counts the rest, and says idle for none", () => {
		// One row says what the next verb takes and how much else there is, rather than a list
		// that would push the other teammates off a one-line row.
		expect(holdingOf([])).toBe("idle");
		expect(holdingOf([card("162", { lane: "plan" })])).toBe("#162 plan");
		expect(holdingOf([card("162", { lane: "plan" }), card("163"), card("164", { lane: "blocked" })])).toBe(
			"#162 plan +2",
		);
	});

	test("pairs the label with it, so a name and a count are one sentence", () => {
		expect(holdingLine("helen", [card("162", { lane: "plan" })])).toBe("helen — #162 plan");
		expect(holdingLine("helen", [])).toBe("helen — idle");
	});

	test("crosses to the page as the same body, safe to splice into a script", () => {
		expect(HOLDING_OF_JS).toBe(String(holdingOf));
		const browserHolding = new Function(`return (${HOLDING_OF_JS});`)() as (cards: readonly Card[]) => string;
		expect(browserHolding([card("162", { lane: "plan" })])).toBe(holdingOf([card("162", { lane: "plan" })]));
	});
});

describe("the name a card's owner shows", () => {
	/** A card claimed by one session, which the card remembers as the name it wrote under. */
	const claimed = (id = "4") => card(id, { lane: "execute", owner: { id: "s-core", label: "agent-score" } });

	test("answers the record the bus holds for the owner's id", () => {
		// `/team join bob` moves the record and no card: the id is still the one `holds` decided, so
		// it is still the one the reader resolves the name through.
		const roster = [{ id: "s-core", label: "bob" }];
		expect(liveLabelOf({ id: "s-core", label: "agent-score" }, roster)).toBe("bob");
	});

	test("answers the team's word when the caller read a slot", () => {
		// Since #1077 a record's label is the session's title or its id verbatim, so it names the session
		// the way a machine does. A caller that read `standings/` hands the slot, and that is what a
		// reader is owed: `kate`, not `my-pi-agent-51d173` (#1083). A caller with no slot leaves `name`
		// out and keeps the word it always printed.
		const roster = [
			{ id: "s-core", label: "my-pi-agent-51d173", name: "kate" },
			{ id: "s-plain", label: "my-pi-agent-1d173" },
		];
		expect(liveLabelOf({ id: "s-core", label: "my-pi-agent-51d173" }, roster)).toBe("kate");
		expect(liveLabelOf({ id: "s-plain", label: "my-pi-agent-1d173" }, roster)).toBe("my-pi-agent-1d173");
	});

	test("names the card's owner by the team's word", () => {
		const named = withLiveOwner(claimed(), [{ id: "s-core", label: "my-pi-agent-51d173", name: "kate" }]);
		expect(named.owner).toEqual({ id: "s-core", label: "kate" });
	});

	test("keeps the card's label when no record names the id", () => {
		const roster = [{ id: "s-other", label: "bob" }];
		// A pruned record, or a session that never joined: the bus has no word, so the card's stands.
		expect(liveLabelOf({ id: "s-core", label: "agent-score" }, roster)).toBe("agent-score");
		// A handoff the bus could not name records no id, and nothing may invent one for it.
		expect(liveLabelOf({ label: "agent-score" }, roster)).toBe("agent-score");
		expect(liveLabelOf({ id: "s-core", label: "agent-score" }, undefined)).toBe("agent-score");
	});

	test("does not let another session wearing the label answer for the id", () => {
		// A label is reusable the moment its holder stops, which is why `holds` compares ids: a new
		// session called `agent-score` is not the one this card belongs to.
		expect(liveLabelOf({ id: "s-core", label: "agent-score" }, [{ id: "s-new", label: "agent-score" }])).toBe(
			"agent-score",
		);
	});

	test("names the card's owner by the roster, and changes nothing else", () => {
		const owner = claimed();
		const named = withLiveOwner(owner, [{ id: "s-core", label: "bob" }]);
		expect(named.owner).toEqual({ id: "s-core", label: "bob" });
		// A display copy, not a new record: the revision, the lane, and the notes travel as they were.
		expect({ ...named, owner: undefined }).toEqual({ ...owner, owner: undefined });
		// The card itself is untouched, so a rename never reaches a file.
		expect(owner.owner?.label).toBe("agent-score");
	});

	test("hands back the same card when the name already agrees, or nobody owns it", () => {
		const owner = claimed();
		expect(withLiveOwner(owner, [{ id: "s-core", label: "agent-score" }])).toBe(owner);
		expect(withLiveOwner(owner, undefined)).toBe(owner);
		const loose = card("5");
		expect(withLiveOwner(loose, [{ id: "s-core", label: "bob" }])).toBe(loose);
		const unresolved = card("6", {
			lane: "execute",
			owner: { label: "agent-score", handoff: { at: NOW, unresolved: true } },
		});
		expect(withLiveOwner(unresolved, [{ id: "s-core", label: "bob" }])).toBe(unresolved);
	});

	test("reaches the page's snapshot, which is where the roster and the cards meet", () => {
		const view = buildView({
			cards: [claimed("1")],
			now: NOW,
			bytes: 0,
			where: "~/.pi/agent/board/8872d3adda0e",
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			roster: [{ id: "s-core", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 }],
		});
		// The lane carries the resolved name, and the rollup groups under it — which is the join the
		// Agents column makes, so one session draws one row.
		expect(view.lanes.find((lane) => lane.key === "execute")?.cards[0]?.owner).toEqual({
			id: "s-core",
			label: "billing-core",
		});
		expect(view.round.owners.map((group) => group.label)).toEqual(["billing-core"]);
	});
});

/**
 * The `landed` argument `move` carries (#828): a sha, on a close, and nothing else.
 *
 * Split from `tools.test.ts` rather than grown inside it — that suite is already at its height
 * (1237 lines), which may only fall — and the argument's own boundary is one capability: the tool
 * reads it, refuses a word that is not a sha, refuses it on a move that is not a close, and no
 * other action takes the field at all. The chain's three checks are the rule's
 * (`lib/workflow/landing-declared.test.ts`), and what a close writes is proved there too.
 *
 * A card whose merge the chain declares but which records no spot-check closes by `override` (#1070),
 * and that door is real git: the last two cases build a repository and read it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "../../lib/board/card.ts";
import { bench, claimedWithContract, seal, type Session } from "../../test/helpers/board-signs.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { makeClock } from "../../test/helpers/clock.ts";
import type { FakeCtxOptions } from "../../test/helpers/context.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";
import { execP, gitOk as git, makeRepo, makeTempTracker } from "../../test/helpers/git.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "../../lib/workflow/answer.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A fixed origin past any real commit, so a card's `execute` can be newer than its merge. */
const AFTER_THE_MERGE = 4_000_000_000_000;

const NOW = 100_000;

/** The registered tool and the call it answers, over a board this case owns. */
function harness(options: FakeCtxOptions = {}) {
	const board = boardHarness({ lead: "reviewer", now: NOW, track: temps.track, ...options });
	// A contract names a command, so a spot-check would run one: this answers without a process.
	registerTools(board.fake.pi, board.runtime, {
		verify: async () => ({ exit: 0, output: "", killed: false }),
	});
	const tool = board.fake.pi.tools.get("board");
	if (!tool) throw new Error("the board tool was not registered");
	return {
		/** Run one action. */
		async call(args: Record<string, unknown>) {
			return (await tool.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
			};
		},
	};
}

/** A card in `blocked`, which is where a move that is not a close can land. */
async function blocked(call: ReturnType<typeof harness>["call"]): Promise<void> {
	await call({ action: "add", title: "One" });
	await call({ action: "claim", card: "1" });
}

describe("the landed argument", () => {
	test("is a sha, not a word", async () => {
		const { call } = harness();
		await blocked(call);
		const refused = await call({ action: "move", card: "1", lane: "blocked", blocker: "decision", landed: "main" });
		expect(resultText(refused)).toContain("seven to forty hexadecimal characters");
	});

	test("answers a close, and has nothing to say about a move to another lane", async () => {
		const { call } = harness();
		await blocked(call);
		const refused = await call({ action: "move", card: "1", lane: "blocked", blocker: "decision", landed: "86cb16e" });
		expect(resultText(refused)).toContain("a landing closes a card; it has nothing to say about a move to blocked.");
	});

	test("is a field only `move` reads, so another action carrying it is refused by name", async () => {
		const { call } = harness();
		await blocked(call);
		const refused = await call({ action: "release", card: "1", landed: "86cb16e" });
		expect(resultText(refused)).toContain("release does not act on landed");
	});
});

/** Write and commit one file, so the card has work of its own on its branch. */
async function commitFile(repo: string, rel: string, body: string, message: string): Promise<void> {
	writeFileSync(join(repo, rel), body);
	await git(["add", rel], repo);
	await git(["commit", "-qm", message], repo);
}

/**
 * A card in `execute` with no spot-check at all, over a repository whose `main` carries one merge.
 *
 * The merge's subject is the one `land` writes — the card's id at the end — which is the whole of what
 * a hand-merged card leaves behind for a close to read.
 */
async function unspotted(subject: string, options: { past?: true } = {}): Promise<{ session: Session; merge: string }> {
	const repo = temps.track(await makeRepo("pi-landed-close-"));
	await git(["checkout", "-q", "-b", "work"], repo);
	await commitFile(repo, "own.ts", "export const own = 1;\n", "the card's own work");
	await git(["checkout", "-q", "main"], repo);
	await git(["merge", "--no-ff", "-q", "-m", subject, "work"], repo);
	const merge = await git(["rev-parse", "main"], repo);
	// `past` puts the card's clock after the merge, which is the order #1067 was left in: its work was
	// hand-merged hours before it reached `execute`, so the window refuses a landing that is really there.
	const clock = makeClock(AFTER_THE_MERGE);
	const board = bench(
		{},
		{
			cwd: repo,
			exec: (command, args, opts) => execP(command, args, opts),
			...(options.past === true ? { clock: clock.now } : {}),
		},
	);
	await claimedWithContract(board);
	await board.lead.callCard({ action: "present", id: "1" });
	await seal(board.peer);
	await board.peer.callCard({ action: "move", id: "1", lane: "execute" });
	return { session: board.peer, merge };
}

describe("a card landed with no spot-check", () => {
	test("is refused by a sentence naming the merge and the instruction door", async () => {
		const { session } = await unspotted("merge(board): one lands by hand (#1)");
		const refused = await session.callCard({ action: "move", id: "1", lane: "done" });
		expect(resultText(refused)).toContain("records no spot-check");
		expect(resultText(refused)).toContain("declares its merge");
		expect(resultText(refused)).toContain("`override`");
		// Nothing moved: a refusal carries the card it left alone.
		expect(refused.details.card?.lane).toBe("execute");
	});

	test("closes by instruction, recording the merge the chain declared", async () => {
		const { session } = await unspotted("merge(board): one lands by hand (#1)");
		const closed = await session.callCard({ action: "move", id: "1", lane: "done", override: "merged by hand" });
		const card: Card | undefined = closed.details.card;
		expect(card?.lane).toBe("done");
		expect(card?.landed?.sha).toMatch(/^[0-9a-f]{40}$/);
		expect(card?.notes.at(-1)?.text).toContain("closed by instruction: merged by hand");
	});

	test("keeps today's refusal when no commit on the branch declares the card", async () => {
		const { session } = await unspotted("merge(board): another card's work (#2)");
		const refused = await session.callCard({ action: "move", id: "1", lane: "done", override: "merged by hand" });
		expect(resultText(refused)).toContain("no landing to stand in for");
		expect(resultText(refused)).toContain("nothing on the chain declares it");
		expect(refused.details.card?.lane).toBe("execute");
	});

	test("closes a merge older than the card's own execute by instruction (#1067's shape)", async () => {
		const { session, merge } = await unspotted("merge(board): one landed by hand (#1)", { past: true });
		// The window refuses it first, in words that name the order rather than an absence.
		const refused = await session.callCard({ action: "move", id: "1", lane: "done" });
		expect(resultText(refused)).toContain("was committed before this card entered `execute`");
		const closed = await session.callCard({
			action: "move",
			id: "1",
			lane: "done",
			override: "merged by hand at once",
		});
		expect(closed.details.card?.lane).toBe("done");
		expect(closed.details.card?.landed?.sha).toBe(merge);
	});

	test("takes a merge the card names, when one commit on the chain carries it", async () => {
		const { session, merge } = await unspotted("merge(board): one landed by hand (#1)", { past: true });
		const closed = await session.call({
			action: "move",
			card: "1",
			lane: "done",
			landed: merge.slice(0, 7),
			override: "merged by hand at once",
		});
		expect(closed.details.card?.landed?.sha).toBe(merge);
	});

	test("refuses a named sha the chain does not hold, in its own words", async () => {
		const { session } = await unspotted("merge(board): one landed by hand (#1)", { past: true });
		const refused = await session.call({
			action: "move",
			card: "1",
			lane: "done",
			landed: "00ff00ff",
			override: "why not",
		});
		expect(resultText(refused)).toContain("no commit on `main` has that sha");
		expect(refused.details.card?.lane).toBe("execute");
	});
});

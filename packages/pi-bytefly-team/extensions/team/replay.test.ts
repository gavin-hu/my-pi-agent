/**
 * A released card's re-claim, walked through the store rather than composed from a step call.
 *
 * #1332 set the rule: a release clears the present and keeps the approval, because the plan did
 * not change and only the signer withdraws a sign. `domain/present.test.ts` proves the release on
 * a hand-built step and `domain/round.test.ts` the tally — neither walks a store, so neither can
 * show what a second session actually finds on the card. Two kernel sessions over one branch do
 * (`test/kernel/session.ts`), and the card is only ever read through the tool's own details.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CARD_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { signAsPerson, stubDeferred } from "../../../../test/helpers/board.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { type Session, openSession } from "../../../../test/kernel/session.ts";
import type { BoardDetails } from "./card/answer.ts";
import { type BoardSession, openBoardSession } from "./card/session.ts";
import { registerRound as board } from "./round.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** The clock every call in this case reads, so a stamp is comparable across the two sessions. */
const NOW = 60_000;
/** The name this session's actor derives from the kernel's one session id. */
const ME = shortId("s1");
/** What the pen writes as: the person, never the session holding the card. */
const SIGNED = "the person";

/** A repository whose project document names this session's actor on its team, and its agent dir. */
function project(): { cwd: string; agentDir: string } {
	const cwd = temps.track(tempDir("pi-repo-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify({ team: { teammates: [ME] } }));
	return { cwd, agentDir };
}

/** One card call, as the tool answers it: the text a model reads and the details a case reads. */
type Called = { content: Array<{ text: string }>; details: BoardDetails };

/**
 * The board as one session serves it: the host that registered the tools, the card call made
 * through it, and the runtime the store is reached with — A's for the pen, B's for nothing.
 */
function sessionOf(live: Session): {
	live: Session;
	call: (args: Record<string, unknown>) => Promise<Called>;
	callBoard: (args: Record<string, unknown>) => Promise<Called>;
} {
	// The kernel's own call is the one door: it schema-checks the arguments before the tool sees
	// them, and every registered suite reads a call's details through it (`session.ts:126-148`).
	const invoke = async (name: string, args: Record<string, unknown>): Promise<Called> => {
		if (!live.tools.has(name)) throw new Error(`the ${name} tool was not registered`);
		return (await live.call(name, args)) as unknown as Called;
	};
	return { live, call: (args) => invoke(CARD_TOOL, args), callBoard: (args) => invoke(CARD_TOOL, args) };
}

describe("a released card's re-claim", () => {
	test("keeps the approval, drops the present, and asks again on the re-claimed card's own present", async () => {
		const { cwd, agentDir } = project();
		const runtimes: BoardSession[] = [];
		const factory = (pi: Parameters<Parameters<typeof openSession>[0]>[0]): void => {
			// The session is built over the kernel's own host, so the store a call writes is the one
			// the next session reads: the double hands a case one branch, not one store.
			const runtime = openBoardSession(pi, { now: () => NOW, agentDir, defer: stubDeferred(), pid: 1 });
			runtimes.push(runtime);
			board(pi, { session: runtime });
		};

		// A: the pool's one door, then the three calls a contracted card owes.
		const a = sessionOf(await openSession(factory, { cwd }));
		await a.callBoard({ action: "add", title: "One" });
		expect((await a.call({ action: "take", id: "1" })).details.card?.lane).toBe("plan");

		const planDir = await runtimes[0].planDir(cwd);
		mkdirSync(planDir, { recursive: true });
		const plan = join(planDir, "one.md");
		writeFileSync(plan, "# One\n");
		await a.call({
			action: "contract",
			id: "1",
			path: plan,
			goal: "A release keeps the approval",
			acceptance: "The re-claim asks for its own run",
			scopeOut: "No rule change",
			// The run a spot-check makes, and the one command this case lets reach a process: the
			// product's factory carries no verify seam, so a command that exists in every working
			// directory is the honest way to let B's own present get past its gate.
			verify: "true",
		});
		await a.call({ action: "present", id: "1" });

		const asked = (await a.call({ action: "show", id: "1" })).details.card;
		expect(asked?.contract?.request?.by).toBe(ME);
		expect(asked?.contract?.approved).toBeUndefined();

		// The person signs, not the holder: a session's own approval is refused, which is why the
		// store's pen is what this case reaches for.
		await signAsPerson(await runtimes[0].store(cwd), "1", "approve", NOW);
		expect((await a.call({ action: "show", id: "1" })).details.card?.contract?.approved?.by).toBe(SIGNED);

		// A hands it back. The plan did not change, so the approval stands; the lane did, so its
		// present does not.
		const released = (await a.call({ action: "release", id: "1" })).details.card;
		expect(released?.lane).toBe("backlog");
		expect(released?.owner).toBeUndefined();
		expect(released?.contract?.approved?.by).toBe(SIGNED);
		expect(released?.contract?.request).toBeUndefined();

		// B: a second session over the same branch, so nothing but the store crossed.
		const b = sessionOf(await a.live.restart({ cwd }));
		expect(b.live.branch()).toEqual(a.live.branch());

		const reclaimed = (await b.call({ action: "take", id: "1" })).details.card;
		expect(reclaimed?.lane).toBe("execute");
		expect(reclaimed?.contract?.approved?.by).toBe(SIGNED);
		expect(reclaimed?.contract?.request).toBeUndefined();
		expect(reclaimed?.review).toBeUndefined();

		// B's own present asks, because the spot-check it wants is of the run B has not made yet.
		const askedAgain = (await b.call({ action: "present", id: "1" })).details.card;
		expect(askedAgain?.contract?.request?.by).toBe(ME);
	});
});

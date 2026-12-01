/**
 * `/board approve` and `/board review` — the lead's door to the board's two gates.
 *
 * The sign is the same `mutate` the tool makes, written as the session that typed the line, so a card
 * held by the lead is refused like any other. What this suite pins is the line the door prints: the
 * state machine's own refusal, the failure a throwing store becomes, and the half that says who was
 * or was not told — a command context cannot make a nested `session send`, so `announce` asks the
 * bus and this harness answers for it.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { cardFile } from "../../test/helpers/board.ts";
import { writeBusRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import {
	executableWith,
	fakeBoardSession,
	pageWithNoRecording,
	SIGNING_LEAD,
	signingBoard,
} from "../../test/helpers/board-command.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { noSizeGatesSentence, SIZE_GATE_FILES } from "../../lib/workflow/verify.ts";
import type { Deliver } from "../../lib/session/client.ts";
import { BOARD_COMMAND, registerCommands } from "./commands.ts";

/**
 * The clause a sign carries when nobody could be told: this harness registers no
 * `session-bus`, so nothing answers the request and the line says so instead of claiming a
 * message that was never written.
 */
const NOT_TOLD = " · agent-slead was not told (the session bus is not loaded)";

/** The name a sign records: the lead this board names, which its own session signs under. */
const LEAD = SIGNING_LEAD;

/** A `notify` that answers with `answer`, recording what it was asked to send. */
function toldBy(answer: { ok: true } | { ok: false; error: string }) {
	const sent: Array<{ kind: string; to: string; text: string }> = [];
	const notify: Deliver = {
		send: async (_ctx, input) => {
			sent.push(input);
			return answer.ok ? { ok: true, delivered: ["agent-slead"], failed: [] } : answer;
		},
		peers: async () => undefined,
	};
	return { notify, sent };
}

/** The command a card's contract names in the cases about the lead's run. */
const VERIFY = "bun run check";

/** The skip these benches record: their temp roots keep no `test/` directory (#481). */
const NO_SIZE_GATES = noSizeGatesSentence([...SIZE_GATE_FILES]);

/** The four lines a case writes, and no more: the plan is what the call varies. */
const LINES = { goal: "g", acceptance: "a", scopeOut: "s", verify: VERIFY };

/** The run a session presents: the contract's own command, taken in the board's tree. */
function runIn(root: string, extra: Record<string, unknown> = {}) {
	return { cmd: VERIFY, exit: 0, at: 1_000, root, sizeGates: { skipped: NO_SIZE_GATES }, ...extra };
}

/**
 * The ask a person's word answers: the holder presents the card, and the sign names no plan of its own.
 *
 * A sign is no longer a report — the run and the plan are the presentation's — so every case that means
 * to sign says what it presented first, exactly as the tool's call would.
 */
async function present(board: Awaited<ReturnType<typeof signingBoard>>, id = "1", verified?: unknown) {
	// A run means a review's ask; no run means the approval's, which carries the plan it covers.
	const ask =
		verified === undefined
			? { kind: "present" as const, sign: "approve" as const, artifact: { record: board.plan } }
			: { kind: "present" as const, sign: "review" as const, verified };
	await board.store.mutate(id, ask, board.me, 1_000);
}

/** The contract op a case writes for the plan `plan`. */
function contractOp(plan: string) {
	return { kind: "contract" as const, artifact: { record: plan }, ...LINES };
}

describe("/board sign", () => {
	test("signs the contract the session presented, and records the person's mark", async () => {
		const board = await signingBoard();
		const store = board.store;
		await store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		expect(await board.say("sign 1")).toBe(`board: #1 contract signed by team-lead${NOT_TOLD}`);
		// The line names the lead the record keeps, and the mark says the key wrote it: a session could
		// not have, because the ask is the most it can do.
		expect((await store.read(board.id))?.contract?.approved).toEqual({ by: LEAD, at: 1_000, person: true });
		board.temps.flush();
	});

	test("says nothing about a close when the word is an approval", async () => {
		const board = await signingBoard();
		await board.store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		reviewedInPlan(board);
		// An approval has no instruction to record, so the clause is the review's alone: the line
		// prints the sign the lead made and nothing about a gate it never used.
		expect(await board.say("sign 1")).toBe(`board: #1 contract signed by team-lead${NOT_TOLD}`);
		board.temps.flush();
	});

	test("signs the run a session presented, and says what ran", async () => {
		const board = await signingBoard();
		await executableWith(board);
		// The tree rides the line too: a person signing from a worktree needs to see which tree ran.
		const root = board.store.root();
		await present(board, board.id, runIn(root));
		// The tree keeps no `test/`, so the gate is skipped and the line says so (#481).
		expect(await board.say("sign 1")).toBe(
			`board: #1 work signed by team-lead · ran \`${VERIFY}\` in ${root} (exit 0) · size gates: skipped (${NO_SIZE_GATES})${NOT_TOLD}`,
		);
		// The record is the run's — the one the session presented — and it names the tree and the skip.
		expect((await board.store.read(board.id))?.review?.verified).toEqual(runIn(root));
		board.temps.flush();
	});

	test("refuses a review nobody presented, naming the call that asks", async () => {
		const board = await signingBoard();
		await executableWith(board);
		expect(await board.say("sign 1")).toBe(
			"board: #1 has nothing presented: `board` action `review` presents it, and this word signs it.",
		);
		board.temps.flush();
	});

	test("refuses a sign in the lane the gate does not live in", async () => {
		const board = await signingBoard();
		const store = board.store;
		const pool = await store.create({ title: "Two", paths: [] }, board.me, 1_000);
		expect(await board.say(`sign ${pool.id}`)).toBe(
			`board: #${pool.id} is in backlog; finished work is spot-checked in execute.`,
		);
		board.temps.flush();
	});

	test("says that the word needs a card id", async () => {
		const board = await signingBoard();
		expect(await board.say("sign")).toBe("board: sign needs a card id — e.g. /board sign 4");
		board.temps.flush();
	});

	test("says a card the board does not hold is not on it", async () => {
		// The gate is read off the card, so the read comes first and its absence is the answer.
		const board = await signingBoard();
		expect(await board.say("sign 99")).toBe("board: #99 is not on this board");
		board.temps.flush();
	});

	test("gives the state machine's refusal, so a sign reads like the tool's", async () => {
		const board = await signingBoard();
		// Still in `plan` with no contract: the gate the lane names is the contract's, and its own rule
		// answers — one word, so the person never chose the gate that was refused.
		expect(await board.say("sign 1")).toContain("#1 has no contract to approve yet");
		board.temps.flush();
	});

	test("tells the card's owner when the bus answers, in the clause the tool prints", async () => {
		const { notify, sent } = toldBy({ ok: true });
		const board = await signingBoard({ notify });
		await board.store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		expect(await board.say("sign 1")).toBe("board: #1 contract signed by team-lead · told agent-slead");
		// The owner is addressed by id, which survives a rename, and the message is the tool's.
		expect(sent.map((input) => [input.kind, input.to])).toEqual([["event", "s-holder"]]);
		expect(sent[0]?.text).toContain(`"One" — its contract is approved by ${LEAD}`);
		board.temps.flush();
	});

	test("says the owner's watch is off, in the clause the tool prints too", async () => {
		const { notify } = toldBy({ ok: true });
		const board = await signingBoard({ notify });
		// The card is held by this very session, so a record on the bus is the only word on its watch:
		// mail that waits for its next turn rather than raising one.
		writeBusRecord(await board.runtime.busDir(board.cwd), {
			id: "s-lead",
			label: "agent-slead",
			lastSeen: 1_000,
			watching: { armed: false, wake: false },
		});
		await board.store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		expect(await board.say("sign 1")).toBe(
			"board: #1 contract signed by team-lead · told agent-slead (not listening: it reads this at its next turn)",
		);
		board.temps.flush();
	});

	test("a message that cannot be written costs the clause, never the sign", async () => {
		const board = await signingBoard({ notify: toldBy({ ok: false, error: "the bus refused the write" }).notify });
		await board.store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		expect(await board.say("sign 1")).toBe(
			"board: #1 contract signed by team-lead · agent-slead was not told (the bus refused the write)",
		);
		// The signature is on the card either way: a refusal here would report an unrecorded sign.
		expect((await board.store.read(board.id))?.contract?.approved).toMatchObject({ by: LEAD });
		board.temps.flush();
	});

	test("a sign the owner never heard is sent again by the same word", async () => {
		// The first word reached the card and not the bus; the second is the retry, and it stamps
		// nothing — this is the door the card says was silent.
		const sent: Array<{ kind: string; to: string; text: string }> = [];
		let failed = false;
		const notify: Deliver = {
			send: async (_ctx, input) => {
				if (!failed) {
					failed = true;
					return { ok: false, error: "the session bus is not loaded" };
				}
				sent.push(input);
				return { ok: true, delivered: ["agent-slead"], failed: [] };
			},
			peers: async () => undefined,
		};
		const board = await signingBoard({ notify });
		await board.store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		expect(await board.say("sign 1")).toContain("was not told");
		expect((await board.store.read(board.id))?.contract?.approved?.told).toBeUndefined();

		expect(await board.say("sign 1")).toBe("board: #1's contract is already signed by team-lead · told agent-slead");
		expect(sent).toHaveLength(1);
		expect((await board.store.read(board.id))?.contract?.approved?.told).toEqual({ at: 1_000 });
		// Told once is told: the third word writes nothing and says nothing.
		expect(await board.say("sign 1")).toBe("board: #1's contract is already signed by team-lead");
		expect(sent).toHaveLength(1);
		board.temps.flush();
	});

	test("says so when the sign is already there, rather than pretending to write", async () => {
		const { notify, sent } = toldBy({ ok: true });
		const board = await signingBoard({ notify });
		const store = board.store;
		await store.mutate(board.id, contractOp(board.plan), board.me, 1_000);
		await present(board);
		await board.say("sign 1");
		expect(await board.say("sign 1")).toBe("board: #1's contract is already signed by team-lead");
		// A repeated sign writes nothing, so it tells nobody — the rule the tool follows too.
		expect(sent).toHaveLength(1);
		board.temps.flush();
	});

	test("says nothing about telling anybody when the card has no owner", async () => {
		// A signable card is in `plan` or `execute`, and both are entered by a claim or an
		// assignment, so this is the guard `announce` keeps too: nobody to tell, and the line
		// does not pretend otherwise.
		const fake = createFakePi();
		const { ctx, notices } = fakeCtx({ cwd: process.cwd() });
		const card = { id: "4", title: "One", lane: "plan", notes: [], paths: [] };
		// The door is the lead's, so this stub answers the lead's name: the store's answers are the case,
		// the gate is the fixture's.
		const seated = fakeBoardSession(LEAD);
		const session = {
			...seated,
			store: async () => ({
				config: () => ({ lead: LEAD }),
				// The gate is the card's, so the door reads it first: this one is in `plan`, which is the
				// contract's gate.
				read: async () => card,
				mutate: async () => ({ ok: true, card, changed: true, dropped: false, archived: false }),
			}),
		} as unknown as BoardSession;
		registerCommands(fake.pi, session, pageWithNoRecording());
		const command = fake.commands.get(BOARD_COMMAND);
		if (!command) throw new Error("the board command was not registered");
		await command.handler("sign 4", ctx);
		expect(notices.at(-1)).toEqual({ message: "board: #4 contract signed by team-lead", kind: "info" });
	});

	test("turns a store that throws into a line, in the error tone", async () => {
		// A command has nowhere else to report what a repository read or a file write throws:
		// without this the person gets a raw command error instead of a sentence.
		const signOver = async (session: BoardSession): Promise<Array<{ message: string; kind?: string }>> => {
			const fake = createFakePi();
			const { ctx, notices } = fakeCtx({ cwd: process.cwd() });
			registerCommands(fake.pi, session, pageWithNoRecording());
			const command = fake.commands.get(BOARD_COMMAND);
			if (!command) throw new Error("the board command was not registered");
			await command.handler("sign 4", ctx);
			return notices;
		};
		const unreadable = {
			...fakeBoardSession(LEAD),
			store: async () => {
				throw new Error("EACCES: the board is not writable");
			},
		};
		const read = await signOver(unreadable);
		expect(read.at(-1)).toEqual({
			message: "board: sign #4 failed — EACCES: the board is not writable",
			kind: "error",
		});
		const unwritable = {
			...fakeBoardSession(LEAD),
			store: async () => ({
				config: () => ({ lead: LEAD }),
				read: async () => ({ id: "4", title: "One", lane: "plan", notes: [], paths: [] }),
				mutate: async () => {
					throw new Error("ENOSPC: no space left on device");
				},
			}),
		};
		const write = await signOver(unwritable as unknown as BoardSession);
		expect(write.at(-1)).toEqual({
			message: "board: sign #4 failed — ENOSPC: no space left on device",
			kind: "error",
		});
	});
});

/** A card in plan whose file also carries a review: a record no path writes, and the one a clause
 * read from the wrong field would show up on.
 */
function reviewedInPlan(board: Awaited<ReturnType<typeof signingBoard>>): void {
	const file = cardFile(board.agentDir, board.id);
	const card = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
	card.review = { by: "lead", at: 1_000, byInstruction: "Closed On My Instruction" };
	writeFileSync(file, JSON.stringify(card));
}

describe("/board sign --why", () => {
	/** A card this fixture finished through the gate, with its sign taken back off afterward. */
	async function closedByHand(board: Awaited<ReturnType<typeof signingBoard>>, me: typeof board.me) {
		await board.store.mutate(board.id, contractOp(board.plan), me, 1_000);
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "approve", artifact: { record: board.plan } },
			me,
			1_000,
		);
		await board.store.mutate(
			board.id,
			{ kind: "approve", artifact: { record: board.plan } },
			{ id: "person:you", label: "you" },
			1_000,
		);
		await board.store.mutate(board.id, { kind: "move", lane: "execute", artifact: { record: board.plan } }, me, 1_000);
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "review", verified: { cmd: "bun run check", exit: 0, at: 1_000 } },
			{ label: LEAD },
			1_000,
		);
		await board.store.mutate(board.id, { kind: "review" }, { id: "person:you", label: "you" }, 1_000);
		await board.store.mutate(
			board.id,
			{ kind: "move", lane: "done", artifact: { record: board.plan }, landed: { none: true } },
			me,
			1_000,
		);
		const file = cardFile(board.agentDir, board.id);
		const card = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
		delete card.review;
		writeFileSync(file, JSON.stringify(card));
	}

	test("signs a finished card, and keeps the reason as it was typed", async () => {
		const board = await signingBoard();
		await closedByHand(board, board.me);
		// The word is folded for the parser; the sentence after the flag is not.
		expect(await board.say("SIGN 1 --why Closed On My Instruction")).toBe(
			`board: #1 work signed by team-lead · closed by instruction${NOT_TOLD}`,
		);
		expect((await board.store.read(board.id))?.review).toMatchObject({
			by: LEAD,
			byInstruction: "Closed On My Instruction",
		});
		board.temps.flush();
	});

	test("refuses the flag with nothing after it, and on the gate it is not the pen for", async () => {
		const board = await signingBoard();
		await closedByHand(board, board.me);
		expect(await board.say("sign 1 --why")).toBe("board: sign --why needs the one line saying why");
		// A reason is the spot-check's, because a contract is signed as read: the one flag on a word with
		// two gates is refused on the gate it does not belong to rather than quietly dropped.
		const contract = await signingBoard();
		await contract.store.mutate(contract.id, contractOp(contract.plan), contract.me, 1_000);
		await present(contract);
		expect(await contract.say("sign 1 --why closed anyway")).toBe(
			"board: #1 owes a contract, which is signed as read — --why is the spot-check's",
		);
		board.temps.flush();
		contract.temps.flush();
	});
});

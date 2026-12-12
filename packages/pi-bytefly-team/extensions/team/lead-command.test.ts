/**
 * `/lead` — the seat's door, as one report and four words.
 *
 * These cases are the grammar, the answers, and the vocabulary's two other readers: a bare word asks
 * and writes nothing, each write reaches its own verb, a word given a shape it does not take is
 * corrected as itself rather than as a word it is not, and the completer offers exactly the words the
 * parser accepts. The membership gate is the door's own question (#1252): asked once per call, after
 * the grammar, and never for `drop`. The seat's behaviour behind the door — the renewal, the member it
 * needs, the card that refuses a take — is `seat.test.ts`'s and `lead-drop.test.ts`'s; this suite is the
 * words and a stub's answers.
 */

import { describe, expect, test } from "bun:test";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { LEAD_WORDS, leadCompletions, leadHelp } from "./commands.ts";
import { type LeadAnswer, type LeadDoor, runLead } from "./lead-command.ts";
import type { TakeAnswer } from "./runtime.ts";

/** What a take answers when the seat was free and this session was already a teammate. */
const TAKEN: TakeAnswer = { kind: "taken", text: "seat: tom · 10m left · `/lead drop` gives it back" };

/** The report, as a door answers it when nobody holds the seat. */
const FREE = { text: "seat: nobody · `/lead take` takes it", tone: "info" as const };

/** What the membership gate answers for a session on no team. */
const OFF_TEAM: LeadAnswer = { text: "lead: not on the team — `/team join <label>` first", tone: "warning" };

/**
 * The seat's door as `/lead` needs it: the gate, the report and three writes, each answering with what
 * it did.
 *
 * `was` is what a drop answers, and its absence is the other answer — nothing was held to give back.
 * `without` is the refusal the membership gate answers, absent while this session is on the team. The
 * stub records the calls so a case can prove a refused word wrote nothing, and in which order the gate
 * and the word were asked.
 */
function fakeLeadDoor(
	options: { take?: TakeAnswer; was?: boolean; seat?: typeof FREE; without?: LeadAnswer } = {},
): LeadDoor & { calls: string[]; steal: boolean[] } {
	const calls: string[] = [];
	const steal: boolean[] = [];
	return {
		calls,
		steal,
		withoutTeam: async () => {
			calls.push("withoutTeam");
			return options.without;
		},
		seat: async () => {
			calls.push("seat");
			return options.seat ?? FREE;
		},
		take: async (_ctx, words) => {
			calls.push("take");
			steal.push(words?.steal === true);
			return options.take ?? TAKEN;
		},
		drop: async () => {
			calls.push("drop");
			return { was: options.was ?? true };
		},
		hand: async (_ctx, to) => {
			calls.push(`hand ${to}`);
			return { ok: true, text: `seat: kate · handed from gavin` };
		},
	};
}

/** One call, with the door a case names. */
async function call(args: string, options: Parameters<typeof fakeLeadDoor>[0] = {}) {
	const door = fakeLeadDoor(options);
	return { door, answer: await runLead({ door, ctx: fakeCtx().ctx }, args) };
}

describe("the bare word", () => {
	test("asks the seat, and writes nothing at all", async () => {
		const { door, answer } = await call("");

		expect(door.calls).toEqual(["withoutTeam", "seat"]);
		// The retry an ensure-a-state script makes cannot half-apply: this call has no write to make.
		expect(door.steal).toEqual([]);
		expect(answer).toEqual(FREE);
	});

	test("reports whatever the door answered, including a seat somebody else holds", async () => {
		const held = { text: "seat: kate holds it, 13m left · `/lead steal` takes it over", tone: "info" as const };
		const { answer } = await call("", { seat: held });

		expect(answer).toEqual(held);
	});
});

describe("the four writes", () => {
	test("`take` takes the seat, and the door's line is the answer", async () => {
		const { door, answer } = await call("take");

		expect(door.calls).toEqual(["withoutTeam", "take"]);
		expect(door.steal).toEqual([false]);
		expect(answer).toEqual({ text: TAKEN.text, tone: "info" });
	});

	/**
	 * The gate (#1252): a session on no team is refused before any word runs, and `drop` is the one word
	 * that never asks — giving an office back takes none.
	 */
	test("a session on no team is answered before the word, and reaches nothing else", async () => {
		for (const words of ["", "take", "steal", "hand Kate"]) {
			const { door, answer } = await call(words, { without: OFF_TEAM });

			expect(answer).toEqual(OFF_TEAM);
			// One call, one question: the refusal costs the report's read and the write it would have made.
			expect(door.calls).toEqual(["withoutTeam"]);
		}
	});

	test("`drop` never asks the gate, because a release takes no office", async () => {
		const { door, answer } = await call("drop", { without: OFF_TEAM, was: true });

		expect(door.calls).toEqual(["drop"]);
		expect(answer).toEqual({ text: "seat: given back · still on the team", tone: "info" });
	});

	test("a line the door cannot read is corrected before the team is read", async () => {
		// The grammar is the door's, so a typo or a missing slot never spends a bus read — and `drop kate`
		// is a `drop` corrected by its own row rather than a gated word.
		for (const words of ["off", "hand", "drop kate", "hand kate tom"]) {
			const { door, answer } = await call(words, { without: OFF_TEAM });

			expect(door.calls).toEqual([]);
			expect(answer.tone).toBe("warning");
		}
	});

	test("a renewal answers with the same seat line, because it is the same news", async () => {
		// The door's own `renewed` answer carries the seat's line; the command adds no second vocabulary
		// for an office that never left.
		const renewed: TakeAnswer = { kind: "renewed", text: TAKEN.text };
		const { answer } = await call("take", { take: renewed });

		expect(answer).toEqual({ text: TAKEN.text, tone: "info" });
	});

	test("a refused take is the door's sentence, in the warning tone", async () => {
		const { answer } = await call("take", {
			take: { kind: "refused", text: "seat: mike holds it, 14m left" },
		});

		expect(answer).toEqual({ text: "seat: mike holds it, 14m left", tone: "warning" });
	});

	test("`drop` gives the seat back, and says nothing about a roster it did not touch", async () => {
		// The membership is `/team join`'s and `/team leave`'s since #1133, so this line has one clause
		// and cannot leave a partial behind.
		const { door, answer } = await call("drop");

		expect(door.calls).toEqual(["drop"]);
		expect(answer).toEqual({ text: "seat: given back · still on the team", tone: "info" });
	});

	test("a drop with no seat of its own writes nothing, and names the word that takes one", async () => {
		const { answer } = await call("drop", { was: false });

		expect(answer).toEqual({ text: "lead: no seat of yours — `/lead take` takes it.", tone: "warning" });
	});

	test("`steal` is the person's word, and the only take that may displace a holder", async () => {
		// `/lead steal` is typed at a keyboard: no tool carries it, so no model can hand itself a live seat.
		const { door } = await call("steal");

		expect(door.calls).toEqual(["withoutTeam", "take"]);
		expect(door.steal).toEqual([true]);
	});

	test("`hand` names the peer as it was typed, and the roster spells it", async () => {
		const { door, answer } = await call("hand Kate");

		// The peer's name is the roster's to spell, so only the verb is folded to lowercase.
		expect(door.calls).toEqual(["withoutTeam", "hand Kate"]);
		expect(answer).toEqual({ text: "seat: kate · handed from gavin", tone: "info" });
	});

	test("a hand the bus refused is the door's sentence, in the warning tone", async () => {
		const door = {
			...fakeLeadDoor(),
			hand: async () => ({ ok: false as const, error: `no session answers to "kate"` }),
		};
		const answer = await runLead({ door, ctx: fakeCtx().ctx }, "hand kate");

		expect(answer).toEqual({ text: `lead: no session answers to "kate"`, tone: "warning" });
	});
});

describe("the words this door does not take", () => {
	test("a typo is answered with every word, and writes nothing", async () => {
		const { door, answer } = await call("off");

		expect(door.calls).toEqual([]);
		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe(
			'lead: "off" is not a word this door takes — try `/lead`, `/lead take`, `/lead drop`, `/lead steal` or `/lead hand <peer>`',
		);
	});

	test("`hand` with no peer is told the shape it needs, not that it is no word", async () => {
		// Before this, the parser answered a missing argument with the typo line: "hand is not a word".
		const { door, answer } = await call("hand");

		expect(door.calls).toEqual([]);
		expect(answer.text).toBe("lead: hand needs a peer — try `/lead hand <peer>`");
	});

	test("a word that takes none refuses the extra word as its own, not as a typo", async () => {
		const { door, answer } = await call("drop kate");

		expect(door.calls).toEqual([]);
		expect(answer.text).toBe("lead: drop takes no words — try `/lead drop`");
	});

	test("a word with one slot takes one, and no more", async () => {
		const { door, answer } = await call("hand kate tom");

		expect(door.calls).toEqual([]);
		expect(answer.text).toBe("lead: hand takes one peer — try `/lead hand <peer>`");
	});
});

describe("the vocabulary's other readers", () => {
	test("the completer offers the parser's words, and nothing past the first", async () => {
		expect((leadCompletions("") ?? []).map((item) => item.value)).toEqual(["take", "drop", "steal", "hand"]);
		expect(leadCompletions("dr")).toEqual([{ value: "drop", label: "drop" }]);
		// A peer is a name the roster holds, so this command offers no second list for it.
		expect(leadCompletions("hand ")).toBeNull();
		expect(leadCompletions("zz")).toBeNull();
	});

	test("the help line spells the report and all four words", async () => {
		const line = leadHelp();

		expect(line.startsWith("`/lead`")).toBe(true);
		for (const row of LEAD_WORDS) expect(line).toContain(`/lead ${row.word}`);
	});
});

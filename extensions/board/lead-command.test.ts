/**
 * `/lead` — the seat's door, in three words.
 *
 * These cases are the grammar and the line: a bare word takes, `drop` gives back, `steal` takes over a
 * live holder, and a word this door does not take is answered with all three. The seat's own
 * behaviour — the renewal, the member it needs, the card that refuses — is `seat.test.ts`'s,
 * `runtime.test.ts`'s and `lead-drop.test.ts`'s; this suite is the words and the stub's answers.
 */

import { describe, expect, test } from "bun:test";
import { fakeCtx } from "../../test/helpers/context.ts";
import { type LeadDoor, runLead } from "./lead-command.ts";
import type { TakeAnswer } from "./runtime.ts";

/** What a take answers when the seat was free and this session was already a teammate. */
const TAKEN: TakeAnswer = { kind: "taken", text: "seat: tom · lease 10m · writes refused until `/lead drop`" };

/**
 * The seat's door as `/lead` needs it: two verbs, each answering with what it did.
 *
 * `facts` is what the leave did once the seat is down, and its absence is the other answer — the mode
 * found a teammate, so there was no roster of its own to restore. Both are the door's own facts, so a
 * case reads the line this door prints.
 */
function fakeLeadDoor(
	options: { take?: TakeAnswer; was?: boolean } = {},
): LeadDoor & { calls: string[]; steal: boolean[] } {
	const calls: string[] = [];
	const steal: boolean[] = [];
	return {
		calls,
		steal,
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
			return { ok: true, text: `seat handed to ${to}` };
		},
	};
}

/** One call, with the door a case names. */
async function call(args: string, options: Parameters<typeof fakeLeadDoor>[0] = {}) {
	const door = fakeLeadDoor(options);
	return { door, answer: await runLead({ door, ctx: fakeCtx().ctx }, args) };
}

describe("the /lead door", () => {
	test("a bare word takes the seat, and says which mode came on", async () => {
		const { door, answer } = await call("");

		expect(door.calls).toEqual(["take"]);
		expect(answer.tone).toBe("info");
		expect(answer.text).toBe("lead mode on · seat: tom · lease 10m · writes refused until `/lead drop`");
	});

	test("a renewal is the seat's own line, without a mode coming on", async () => {
		const { answer } = await call("", {
			take: { kind: "renewed", text: "seat renewed · tom · 10m left" },
		});

		expect(answer.tone).toBe("info");
		expect(answer.text).toBe("seat renewed · tom · 10m left");
	});

	test("a refused take is the door's sentence, in the warning tone", async () => {
		const { answer } = await call("", { take: { kind: "refused", text: "seat: mike holds it, 14m left." } });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("seat: mike holds it, 14m left.");
	});

	test("`drop` gives the seat back, and says nothing about a roster it did not touch", async () => {
		// Any facts a caller still hands in are ignored (#1133): the door has one clause, because the
		// membership has its own, and a line that reported it would be the second job back again.
		const { door, answer } = await call("drop");

		expect(door.calls).toEqual(["drop"]);
		expect(answer).toEqual({ text: "lead mode off · seat given back · still on the team", tone: "info" });
	});

	test("a drop with no seat of its own writes nothing, and names the way in", async () => {
		const { answer } = await call("drop", { was: false });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("lead: no seat of yours — `/lead` takes it.");
	});

	test("the words the toggle took are refused, and every verb is named", async () => {
		for (const word of ["off", "on", "--take", "work"]) {
			const { door, answer } = await call(word);
			expect(door.calls).toEqual([]);
			expect(answer.tone).toBe("warning");
			expect(answer.text).toBe(
				`lead: "${word}" is not a word this door takes — try \`/lead\`, \`/lead drop\`, \`/lead steal\` or \`/lead hand <peer>\``,
			);
		}
	});

	test("`hand` names the peer, and answers with the office's new holder", async () => {
		const { door, answer } = await call("hand kate");

		expect(door.calls).toEqual(["hand kate"]);
		expect(answer).toEqual({ text: "seat handed to kate", tone: "info" });
		// A hand with no name is not a typo but a missing fact: the grammar line names the shape.
		const bare = await call("hand");
		expect(bare.door.calls).toEqual([]);
		expect(bare.answer.tone).toBe("warning");
	});

	test("`steal` is the person's word, and it is the only take that may displace a holder", async () => {
		// `/lead steal` is typed at a keyboard: no tool carries it, so no model can hand itself a live
		// seat (#1133). The door passes the word, and the store answers who was displaced.
		const taken: TakeAnswer = { kind: "taken", text: "seat: kate · lease 10m · writes refused until `/lead drop`" };
		const { door, answer } = await call("steal", { take: taken });

		expect(door.calls).toEqual(["take"]);
		expect(door.steal).toEqual([true]);
		expect(answer.tone).toBe("info");
	});
});

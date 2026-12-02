/**
 * `/lead` — the mode's door, in two words.
 *
 * These cases are the grammar and the line: a bare word takes, `drop` gives back, and a word this
 * door does not take is answered with both. The seat's own behaviour — the renewal, the roster it
 * restores, the card that refuses — is `seat.test.ts`'s, `runtime.test.ts`'s and `lead-drop.test.ts`'s;
 * this suite is the words and the stub's two answers.
 */

import { describe, expect, test } from "bun:test";
import type { LeaveFacts } from "../../lib/workflow/leave.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { type LeadDoor, runLead } from "./lead-command.ts";
import type { TakeAnswer } from "./runtime.ts";

/** A leave that went through: the team said who left, and what came back. */
const GONE = { kind: "gone" as const, name: "gavin", released: ["lib/workflow/leave.ts"] };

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
	options: { take?: TakeAnswer; was?: boolean; facts?: LeaveFacts } = {},
): LeadDoor & { calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		take: async () => {
			calls.push("take");
			return options.take ?? TAKEN;
		},
		drop: async () => {
			calls.push("drop");
			return { was: options.was ?? true, ...(options.facts === undefined ? {} : { facts: options.facts }) };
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

	test("`drop` gives the seat back and says what it did with the roster", async () => {
		const { door, answer } = await call("drop", { facts: GONE });

		expect(door.calls).toEqual(["drop"]);
		expect(answer.tone).toBe("info");
		expect(answer.text).toBe(
			"lead mode off · seat given back · off the team as gavin · Released: lib/workflow/leave.ts.",
		);
	});

	test("a drop the mode never made leaves the roster it found, and says so", async () => {
		const { answer } = await call("drop");

		expect(answer.tone).toBe("info");
		expect(answer.text).toBe("lead mode off · seat given back · still on the team");
	});

	test("a card that refuses the leave is a clause under a seat that is already down", async () => {
		const { answer } = await call("drop", {
			facts: { kind: "blocked", blockers: [{ reason: "#1067 execute is yours", door: "board release 1067" }] },
		});

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe(
			"lead mode off · seat given back\nteam: still on the team — #1067 execute is yours.\n  board release 1067",
		);
	});

	test("a bus that refused the leave is a clause in the warning tone, not a stuck mode", async () => {
		const { answer } = await call("drop", { facts: { kind: "failed", error: "the session bus is not loaded" } });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("lead mode off · seat given back · the team was not left (the session bus is not loaded)");
	});

	test("a session the bus never had still stands down, and says so", async () => {
		const { answer } = await call("drop", { facts: { kind: "absent" } });

		expect(answer.text).toBe("lead mode off · seat given back · the bus had no record of this session");
	});

	test("a drop with no seat of its own writes nothing, and names the way in", async () => {
		const { answer } = await call("drop", { was: false });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("lead: no seat of yours — `/lead` takes it.");
	});

	test("the words the toggle took are refused, and both verbs are named", async () => {
		for (const word of ["off", "on", "--take", "steal"]) {
			const { door, answer } = await call(word);
			expect(door.calls).toEqual([]);
			expect(answer.tone).toBe("warning");
			expect(answer.text).toBe(`lead: "${word}" is not a word this door takes — try \`/lead\` or \`/lead drop\``);
		}
	});
});

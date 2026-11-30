/**
 * `/lead` — the mode's one door, both ways.
 *
 * One word and one flag: these cases are the answers it gives — a free seat taken, a held seat given
 * back with the team, a card that refuses the way out, `--take` for a live holder — and the words it
 * no longer takes. The seat's own behaviour is `lead-name.test.ts`'s and `lead-slot.test.ts`'s, the
 * membership `seat.test.ts`'s; this suite is the words and the line.
 */

import { describe, expect, test } from "bun:test";
import { fakeLeadDoor } from "../../test/helpers/board-command.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { runLead } from "./lead-command.ts";

/** A leave that went through: the team said who left, and what came back. */
const GONE = { kind: "gone" as const, label: "gavin", released: ["lib/workflow/leave.ts"] };

/** One call, with the door and the bus a case names. */
async function call(args: string, options: { door?: ReturnType<typeof fakeLeadDoor>; bus?: boolean } = {}) {
	const door = options.door ?? fakeLeadDoor();
	const answer = await runLead({ door, ctx: fakeCtx().ctx, bus: options.bus ?? true }, args);
	return { door, answer };
}

describe("the /lead toggle", () => {
	test("a bare word takes a free seat, and says which mode came on", async () => {
		const { door, answer } = await call("");

		expect(door.calls).toEqual(["enter"]);
		expect(answer.tone).toBe("info");
		expect(answer.text).toBe("lead mode on · seat: gavin · lease 30m · `/lead` to write.");
	});

	test("the same word again gives the seat back and leaves the team", async () => {
		const { door, answer } = await call("", { door: fakeLeadDoor({ held: true, facts: GONE }) });

		expect(door.calls).toEqual(["leave"]);
		expect(answer.tone).toBe("info");
		expect(answer.text).toBe("lead mode off · off the team as gavin · Released: lib/workflow/leave.ts.");
	});

	test("a session the bus never had says so, and the mode still ends", async () => {
		const { answer } = await call("", { door: fakeLeadDoor({ held: true, facts: { kind: "absent" } }) });

		expect(answer.text).toBe("lead mode off · the bus had no record of this session");
	});

	test("a bus that refused the leave is a clause in the warning tone, not a stuck mode", async () => {
		const { answer } = await call("", {
			door: fakeLeadDoor({ held: true, facts: { kind: "failed", error: "the session bus is not loaded" } }),
		});

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("lead mode off · the team was not left (the session bus is not loaded)");
	});

	test("a card this session holds refuses the way out, with the verb that frees it", async () => {
		const { answer } = await call("", {
			door: fakeLeadDoor({ held: true, blocked: [{ reason: "#1067 execute is yours", door: "board release 1067" }] }),
		});

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("team: still on the team — #1067 execute is yours.\n  board release 1067");
	});

	test("a seat that moved under the toggle says the session was not seated", async () => {
		const { answer } = await call("", { door: fakeLeadDoor({ held: true, was: false, facts: GONE }) });

		expect(answer.text).toBe(
			"lead mode off · this session was not seated · off the team as gavin · Released: lib/workflow/leave.ts.",
		);
	});

	test("`--take` on a held seat is refused, because the toggle's other direction is the way out", async () => {
		const { door, answer } = await call("--take", { door: fakeLeadDoor({ held: true }) });

		expect(door.calls).toEqual([]);
		expect(answer.tone).toBe("warning");
		expect(answer.text).toContain("`--take` takes the seat, and this session has it");
	});

	test("`--take` on a free seat is the on direction, and displaces rather than refuses", async () => {
		const { door } = await call("--take");

		expect(door.calls).toEqual(["enter steal"]);
	});

	test("a refused entry is the door's own sentence, in the warning tone", async () => {
		const { answer } = await call("", { door: fakeLeadDoor({ refused: "seat: mike holds it, 14m left." }) });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("seat: mike holds it, 14m left.");
	});

	test("the directions are gone: `on` is refused with the words this door does take", async () => {
		const { door, answer } = await call("on");

		expect(door.calls).toEqual([]);
		expect(answer.text).toContain('"on" is not a word this door takes');
		expect(answer.text).toContain("`/lead` or `/lead --take`");
	});

	test("`off` is refused the same way, so one grammar answers both", async () => {
		const { answer } = await call("off", { door: fakeLeadDoor({ held: true }) });

		expect(answer.text).toContain('"off" is not a word this door takes');
	});

	test("a seat with no bus is refused before anything moves, because it could not join or sign", async () => {
		const { door, answer } = await call("", { bus: false });

		expect(door.calls).toEqual([]);
		expect(answer.tone).toBe("warning");
		expect(answer.text).toContain("the session bus is off");
	});
});

/**
 * `/lead` — the mode's one door, both ways.
 *
 * A toggle is only safe if it cannot be blind: these cases are about the three answers it gives (free
 * or lapsed takes, mine gives back, another session's is the door's own sentence), the two words that
 * fix a direction, and the one flag that displaces rather than refuses. The seat's own behaviour —
 * the lease, the name, the ticket — is `lead-name.test.ts`'s and `lead-slot.test.ts`'s; this suite is
 * the words and the line.
 */

import { describe, expect, test } from "bun:test";
import { fakeLeadDoor } from "../../test/helpers/board-command.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { runLead } from "./lead-command.ts";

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

	test("a bare word again gives it back, naming the name it puts back", async () => {
		const { door, answer } = await call("", { door: fakeLeadDoor({ held: true, ticket: "tom" }) });

		expect(door.calls).toEqual(["leave"]);
		expect(answer.text).toBe("lead mode off · back under the name tom");
	});

	test("a leftover is the line's to carry: the mode ends whether the bus kept the name or not", async () => {
		const { answer } = await call("", {
			door: fakeLeadDoor({ held: true, ticket: "tom", leftover: "tom is held by a live session" }),
		});

		expect(answer.text).toBe(
			"lead mode off · back under the name tom · the bus kept the name (tom is held by a live session)",
		);
	});

	test("`on` on a seat this session holds renews rather than toggling its owner out", async () => {
		const { door, answer } = await call("on", { door: fakeLeadDoor({ held: true }) });

		expect(door.calls).toEqual(["enter"]);
		expect(answer.tone).toBe("info");
	});

	test("`off` on a seat nobody here holds moves nothing and says so", async () => {
		const { door, answer } = await call("off");

		expect(door.calls).toEqual([]);
		expect(answer.text).toContain("no seat to leave");
	});

	test("`--take` is the on direction, and displaces rather than refuses", async () => {
		const { door } = await call("--take");

		expect(door.calls).toEqual(["enter steal"]);
	});

	test("a refused entry is the door's own sentence, in the warning tone", async () => {
		const { answer } = await call("", { door: fakeLeadDoor({ refused: "seat: mike holds it, 14m left." }) });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toBe("seat: mike holds it, 14m left.");
	});

	test("`off --take` is refused: the flag is the other direction's", async () => {
		const { door, answer } = await call("off --take", { door: fakeLeadDoor({ held: true }) });

		expect(door.calls).toEqual([]);
		expect(answer.text).toContain("`--take` is the on direction");
	});

	test("one direction at a time", async () => {
		const { answer } = await call("on off");

		expect(answer.text).toContain("one direction at a time");
	});

	test("a word the door does not take is refused by name, with the grammar", async () => {
		const { door, answer } = await call("toggle");

		expect(door.calls).toEqual([]);
		expect(answer.text).toContain('"toggle" is not a word this door takes');
		expect(answer.text).toContain("`/lead on|off`");
	});

	test("a seat with no bus is refused before anything moves, because it could not sign", async () => {
		const { door, answer } = await call("", { bus: false });

		expect(door.calls).toEqual([]);
		expect(answer.tone).toBe("warning");
		expect(answer.text).toContain("the session bus is off");
	});
});

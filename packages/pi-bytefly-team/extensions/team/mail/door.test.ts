/**
 * The `/mails` door: one word — the board — and no arguments.
 *
 * Every act that destroys is a key on the board (`x`, `c`), because a screen has rows to name and a
 * y/N line to ask in, and a mode with no screen has neither. So this suite holds what is left of the
 * door: the listing it prints where there is no dock, the refusal an argument gets, the line that
 * says the acts need the TUI, and the fact that nothing typed here destroys mail any more.
 *
 * A suite of its own because `extension.test.ts` is named in `LONG_SUITES` at a height that may only
 * fall, and because the door's words — which this suite used to hold four surfaces of — are gone.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { busMessage, landMessage } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { registerMail as sessionBus } from "./register.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import type { BusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
/** The one message no record holds, written the way a send writes one: through the store. */
const ORPHAN = "1794547913406-450281a3";

/** The registered command, as the one front a person's typing reaches. */
type SessionsCommand = {
	handler(args: string, ctx: ExtensionContext): Promise<void>;
	getArgumentCompletions?: (prefix: string) => Promise<Array<{ value: string; label: string }> | null>;
};

/** A bus on its own directory, this session joined as `frontend`. */
async function harness(dir: string): Promise<{
	bus: SessionBus;
	ctx: ExtensionContext;
	notices: Array<{ message: string; kind?: string }>;
	command: SessionsCommand;
}> {
	const fake = createFakePi();
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => NOW,
		heartbeatMs: 0,
		watchMs: 0,
	});
	sessionBus(fake.pi, { bus });
	const { ctx, notices } = fakeCtx({ cwd: "/repo", sessionId: "s-live", sessionName: "frontend", mode: "json" });
	const command = fake.commands.get("mails") as SessionsCommand | undefined;
	if (!command) throw new Error("sessions command not registered");
	await bus.start(ctx as ExtensionContext);
	await bus.register({ details: { team: { name: "frontend" } } });
	return { bus, ctx: ctx as ExtensionContext, notices, command };
}

/** A message in `to`'s inbox, stamped with the moment it arrived rather than the wall clock. */
async function land(dir: string, to: string, at: number, id = ORPHAN): Promise<void> {
	await landMessage(dir, busMessage(id, to, at), at);
}

describe("the /mails door", () => {
	test("prints the board's listing where there is no dock, and says the acts need one", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus, ctx, notices, command } = await harness(dir);

		await command.handler("", ctx);

		const said = notices.at(-1)?.message ?? "";
		expect(said).toContain("Sessions (1)");
		expect(said).toContain("You: frontend");
		// The acts are keys on rows, so a mode with no screen names them and says what it cannot do.
		expect(said).toContain("`x`, `Enter` and `w`");
		expect(said).toContain("read-only");
		await bus.stop();
	});

	test("refuses an argument with the keys, and still opens the board it was asked for", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus, ctx, notices, command } = await harness(dir);
		await land(dir, "s-live", NOW - 3 * 60 * 60_000, "1-old");

		await command.handler("clean 2h", ctx);

		const warning = notices.find((entry) => entry.kind === "warning");
		expect(warning?.message).toContain("sessions takes no words");
		expect(warning?.message).toContain("the board acts with x, Enter, and w");
		// The word it was given is named, so a person learns which of the old verbs it was.
		expect(warning?.message).toContain('"clean" was not run');
		// The door it asked for is still opened rather than refused.
		expect(notices.at(-1)?.message).toContain("Sessions (1)");
		// Nothing was swept: the mail is a key's to clear now, not a word's.
		expect((await bus.peek()).unread).toEqual(new Set(["1-old"]));
		await bus.stop();
	});

	test("destroys nothing an old verb could reach, and registers no completer", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus, ctx, notices, command } = await harness(dir);
		await land(dir, "s-gone", NOW);

		await command.handler(`drop ${ORPHAN}`, ctx);

		expect(notices.find((entry) => entry.kind === "warning")?.message).toContain('"drop" was not run');
		expect((await bus.status()).unaccounted?.count).toBe(1);
		// A door with no words has nothing to complete: `Tab` leaves the typed text alone.
		expect(command.getArgumentCompletions).toBeUndefined();
		await bus.stop();
	});

	test("says a refusal once, because the sentence it reports names the bus itself", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const fake = createFakePi();
		// The cast names the guarantee: the start calls `ensure` first and, once it refuses, reads nothing
		// else from the store — which is the whole of what this case holds.
		const busted = {
			ensure: async () => {
				throw new Error("EACCES: permission denied");
			},
		} as unknown as BusStore;
		const bus = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => NOW,
			heartbeatMs: 0,
			watchMs: 0,
			store: busted,
		});
		sessionBus(fake.pi, { bus });
		const { ctx, notices } = fakeCtx({ cwd: "/repo", sessionId: "s-live", mode: "json" });
		const command = fake.commands.get("mails") as SessionsCommand | undefined;
		if (!command) throw new Error("sessions command not registered");

		await command.handler("", ctx as ExtensionContext);

		// The runtime's sentence, whole and alone: the door adds no name of its own on top of it.
		expect(notices.map((entry) => entry.message)).toEqual([
			"the session bus store could not be opened: EACCES: permission denied",
		]);
		// The rule, held separately from the wording: a re-worded refusal cannot bring the prefix back.
		expect(notices.some((entry) => entry.message.startsWith("Session bus: "))).toBe(false);
	});
});

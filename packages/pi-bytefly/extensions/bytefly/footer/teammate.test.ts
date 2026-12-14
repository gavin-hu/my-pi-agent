/**
 * The teammate chip's input: the name the bar reads off this session's row.
 *
 * The bar does not keep a name it was told — it reads the row that is this session's own, by the
 * transcript's id and else by this pane — so a reset, a door's write and a row that goes quiet are
 * one mechanism: the next read. `segments.test.ts` owns the bar itself and
 * `lib/record/session/roster.test.ts` the row rule; these cases are the seam between them, with the reader
 * injected so a case states the row rather than building a bus.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRosterReader, teammateNameOf } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/register.ts";
import { TEAMMATE_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { openTeamStore } from "@gavin-hu/pi-bytefly/lib/record/team/open.ts";
import { writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir, withAgentDir } from "../../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { settleRead, withRegisteredFooter, writeConfig } from "../../../../../test/helpers/fixtures/footer.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A heartbeat far enough ahead that every roster read judges the row live. */
const LIVE = 9_999_999_999_999;
const MACHINE = "0123456789abcdef";

/** Plant one session record where the bus's reader will find it for `cwd`. */
async function plantRecord(
	cwd: string,
	agentDir: string,
	record: Omit<Parameters<typeof writeBusRecord>[1], "lastSeen">,
): Promise<void> {
	const { pi } = createFakePi();
	const located = await openTeamStore(pi, cwd, agentDir);
	writeBusRecord(located.dir, { ...record, lastSeen: LIVE });
}

/** The real footer roster reader, over one session id. */
async function rosterReader(sessionId = "s-me") {
	const { pi } = createFakePi();
	const read = await createRosterReader(pi);
	return (cwd: string) => read(fakeCtx({ cwd, sessionId }).ctx);
}

/** The word one session's row carries, as a case moves it: the reader the bar asks. */
function reader(initial: string | null) {
	let name = initial;
	return {
		readName: async () => name,
		say(next: string | null): void {
			name = next;
		},
	};
}

describe("teammateNameOf", () => {
	test("keeps the record's own name, even one the team list does not state", async () => {
		const row = { label: "gavin", details: { team: { name: "custom" } } };
		expect(await teammateNameOf(row, ["gavin", "tom"])).toBe("custom");
		expect(await teammateNameOf(row, [])).toBe("custom");
	});

	test("names a label-only row from the team list, ignoring case", async () => {
		expect(await teammateNameOf({ label: "GAVIN" }, ["gavin", "tom"])).toBe("gavin");
	});

	test("draws nothing when the list does not name the label or is empty", async () => {
		expect(await teammateNameOf({ label: "gavin" }, ["tom"])).toBeNull();
		expect(await teammateNameOf({ label: "gavin" }, [])).toBeNull();
	});
});

describe("footer roster reader", () => {
	test("names a label-only row from the default team and draws nothing for an empty list", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = scratchDir(temps, "footer-team-default-");
			await plantRecord(cwd, agentDir, { id: "s-me", label: "gavin" });
			expect(await (await rosterReader())(cwd)).toBe("gavin");
			writeConfig(agentDir, "bytefly.json", { team: { teammates: [] } });
			expect(await (await rosterReader())(cwd)).toBeNull();
		});
	});

	test("reads configured team.teammates from bytefly.json on each check", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = scratchDir(temps, "footer-team-config-");
			writeConfig(agentDir, "bytefly.json", { team: { teammates: ["zeta", "omega"] } });
			await plantRecord(cwd, agentDir, { id: "s-me", label: "ZETA" });
			const read = await rosterReader();
			expect(await read(cwd)).toBe("zeta");
			writeConfig(agentDir, "bytefly.json", { team: { teammates: ["other"] } });
			expect(await read(cwd)).toBeNull();
		});
	});

	test("retries a missed host identity after it appears", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = scratchDir(temps, "footer-team-host-");
			await plantRecord(cwd, agentDir, { id: "s-me", label: "gavin", host: MACHINE });
			const read = await rosterReader();
			expect(await read(cwd)).toBeNull();
			const presence = join(agentDir, "presence");
			mkdirSync(presence, { recursive: true });
			writeFileSync(join(presence, "host.json"), JSON.stringify({ id: MACHINE, name: "test-machine" }));
			expect(await read(cwd)).toBe("gavin");
		});
	});

	test("follows the session's current cwd to that root's store", async () => {
		await withAgentDir(async (agentDir) => {
			const first = scratchDir(temps, "footer-team-first-");
			const second = scratchDir(temps, "footer-team-second-");
			await plantRecord(second, agentDir, { id: "s-me", label: "tom" });
			const read = await rosterReader();
			expect(await read(first)).toBeNull();
			expect(await read(second)).toBe("tom");
		});
	});
});

describe("registerFooter teammate name", () => {
	test("draws the name its row carries, on the first frame", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("a reset keeps the chip, because the next start reads the row again", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
				// `/new` and `/reload`: the bar goes and a new transcript installs. Nothing is announced —
				// the id a reset changes is not the id the name lives under.
				await h.stop();
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("a door's invalidation reads again, drawing a join and clearing a leave", async () => {
		const row = reader(null);
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).not.toContain("billing-core");
				row.say("billing-core");
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
				row.say(null);
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("the tick reads again, so a row that goes quiet stops naming a teammate", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
				row.say(null);
				await h.tick();
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("asks the host for a frame only when the word changed", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				h.render();
				expect(h.frames()).toBe(0);
				// The same word is not a repaint: the bar redraws for a change, not for a message.
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.frames()).toBe(0);
				row.say("ops-helper");
				await h.tick();
				expect(h.frames()).toBe(1);
			},
			{ readName: row.readName },
		);
	});

	test("keeps no name across a shutdown, so a new transcript reads its own", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ billing-core");
				await h.stop();
				// The row moved on between the transcripts: the next start draws what the row says now,
				// not the word the previous one left behind.
				row.say("ops-helper");
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ ops-helper");
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});
});

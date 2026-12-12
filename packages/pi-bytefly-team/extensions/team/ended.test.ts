/**
 * The sweep at a turn start: the cards a session that ended left behind.
 *
 * The fact this reads is the bus's own — a record whose pid is not running is `gone`, the state
 * `#396` made trustworthy and the reclaim gate already trusts — so the cases here drive the real
 * board and the real record files rather than a stand-in for either. What they pin is the bound on
 * the sweep: `gone` only, refusals skipped, and the sentence naming exactly what this session wrote.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { ensureHostIdentity } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import type { BoardSession } from "./card/session.ts";
import { boardTool, cardFile } from "../../../../test/helpers/board.ts";
import { writeBusRecord } from "../../../../test/helpers/bus.ts";
import { tempDir, withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { releaseEnded } from "./ended.ts";
import { registerRound as boardExtension } from "./round.ts";
import type { BoardPage } from "./page.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
/** A pid past every platform's limit, so the record names a process that is not running. */
const DEAD_PID = 999_999_999;

const LEAD_ID = "s-lead";
const PEER_ID = "s-peer";
const LEAD = shortId(LEAD_ID);
const PEER = shortId(PEER_ID);

/**
 * One board and the two sessions that work it: the lead that starts a turn, and the peer whose
 * record says whether it is still running.
 */
function board() {
	const cwd = temps.track(tempDir("pi-repo-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	const open = (sessionId: string) => boardTool({ cwd, agentDir, now: NOW, sessionId });
	return { cwd, lead: open(LEAD_ID), peer: open(PEER_ID) };
}

/** One session's record on this bus, as the liveness rule reads it. */
async function record(
	runtime: BoardSession,
	cwd: string,
	fields: { id?: string; label?: string; pid?: number; host?: string; lastSeen: number },
) {
	writeBusRecord(await runtime.busDir(cwd), { id: PEER_ID, label: PEER, ...fields });
}

/**
 * Rewrite a card's own record, for the two shapes no tool call makes: an owner that carries only a
 * label, and a spot-check. The sweep reads the record, so a case about its reading has to write one.
 */
function shaped(agentDir: string, id: string, change: (card: Record<string, unknown>) => void): void {
	const path = cardFile(agentDir, id);
	const card = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
	change(card);
	writeFileSync(path, JSON.stringify(card, null, 2));
}

describe("the sweep at a turn start", () => {
	test("releases a card whose owner's session is gone, and names it", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		const said = await releaseEnded(lead.board.runtime, lead.board.ctx);
		expect(said).toBe("released #1 from a session that stopped answering");
		// The card is back in the pool, with the reclaim's own history behind it rather than the
		// sweep's: the store wrote the crossing, the sweep only decided to ask for it.
		const card = (await lead.callCard({ action: "show", id: "1" })).details.card;
		expect(card?.lane).toBe("backlog");
		expect(card?.owner).toBeUndefined();
	});

	test("releases a card whose owner names this machine and a dead process", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// The record this build writes: a machine named, and a pid that is not running. Read without a
		// machine the row is foreign, its pid is skipped, and the sweep waits out the owner's TTL.
		const host = await ensureHostIdentity(lead.board.agentDir);
		await record(peer.board.runtime, cwd, { host: host.id, pid: DEAD_PID, lastSeen: NOW });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBe(
			"released #1 from a session that stopped answering",
		);
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.owner).toBeUndefined();
	});

	test("leaves a card whose owner is on another machine, whose pid names nothing here", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { host: "another-machine", pid: DEAD_PID, lastSeen: NOW });

		// A stranger's pid is a local process by coincidence, so only its heartbeat is evidence.
		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBeUndefined();
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.lane).toBe("plan");
	});

	test("leaves a quiet owner alone until three heartbeats have passed", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// No pid, and a heartbeat past the TTL but inside the grace: a long tool call looks exactly like
		// this, so the sweep waits rather than taking work out from under a turn still running.
		await record(peer.board.runtime, cwd, { lastSeen: NOW - 12 * 60 * 1000 });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBeUndefined();
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.lane).toBe("plan");
	});

	test("releases a quiet owner once the grace has passed, and says it stopped answering", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// Three heartbeats with no renew: no turn is that long, so the card is the board's again and
		// nobody has to be the one who noticed.
		await record(peer.board.runtime, cwd, { lastSeen: NOW - 60 * 60 * 1000 });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBe(
			"released #1 from a session that stopped answering",
		);
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.owner).toBeUndefined();
	});

	test("leaves a card alone when the bus cannot answer for its owner", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// A bus that exists but holds no record of the peer: `absent` is not `gone`, because a live
		// session that never joined writes nothing either.
		await record(lead.board.runtime, cwd, { id: LEAD_ID, label: LEAD, pid: DEAD_PID, lastSeen: NOW });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBeUndefined();
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.lane).toBe("plan");
	});

	test("leaves the caller's own card alone when its own record reads gone", async () => {
		const { cwd, lead, peer } = board();
		for (const title of ["One", "Two"]) await lead.call({ action: "add", title });
		await lead.callCard({ action: "take", id: "1" });
		await peer.callCard({ action: "take", id: "2" });
		// The record a `/resume` inherits: this session's own id, and the pid of the process that
		// crashed. Both owners read `gone`, and only the peer's card is one to release — the sweep runs
		// right after this session re-claimed #1's paths, so taking it back would undo its own turn.
		await record(lead.board.runtime, cwd, { id: LEAD_ID, label: LEAD, pid: DEAD_PID, lastSeen: NOW });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBe(
			"released #2 from a session that stopped answering",
		);
		// Still held, and still the caller's: the guard narrowed the sweep rather than disarming it.
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.owner?.id).toBe(LEAD_ID);
		expect((await lead.callCard({ action: "show", id: "2" })).details.card?.owner).toBeUndefined();
	});

	test("leaves alone the card a session serves across a `/new`", async () => {
		// One process, two transcripts: the reset kept the record (#915), so the row a peer addresses —
		// and the id the card is owned by — is the one the previous transcript worked under.
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const pid = 4_242;
		const open = (sessionId: string) => boardTool({ cwd, agentDir, now: NOW, sessionId, pid });
		const lead = open(LEAD_ID);
		const before = open(PEER_ID);
		await lead.call({ action: "add", title: "One" });
		await before.callCard({ action: "take", id: "1" });
		await record(before.board.runtime, cwd, { pid, lastSeen: NOW });

		const after = open("after-a-new");
		expect((await after.board.runtime.who(after.board.ctx, cwd)).id).toBe(PEER_ID);
		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBeUndefined();
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.owner?.id).toBe(PEER_ID);
	});

	test("skips a refusal and still releases the card it can", async () => {
		const { cwd, lead, peer } = board();
		for (const title of ["One", "Two"]) await lead.call({ action: "add", title });
		for (const id of ["1", "2"]) await peer.callCard({ action: "take", id: id });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		// The store's own refusal, as a race produces it: another session swept #1 between this
		// sweep's read and its write. Only the write that changed something is counted.
		const runtime = lead.board.runtime;
		const racing: BoardSession = {
			...runtime,
			store: async (at) => {
				const store = await runtime.store(at);
				return {
					...store,
					mutate: async (id, op, actor, now) =>
						id === "1" ? { ok: false, error: "#1 is not yours to reclaim." } : store.mutate(id, op, actor, now),
				};
			},
		};
		expect(await releaseEnded(racing, lead.board.ctx)).toBe("released #2 from a session that stopped answering");
		expect((await lead.callCard({ action: "show", id: "2" })).details.card?.lane).toBe("backlog");
	});

	test("says nothing on a board with no bus, and on one with nothing to release", async () => {
		const { lead } = board();
		await lead.call({ action: "add", title: "One" });
		// This repository has no bus at all: nobody's record exists to say a session ended.
		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBeUndefined();

		// A bus, and a card held by a session that is running: the sweep is a no-op, not a message.
		const running = board();
		await running.lead.call({ action: "add", title: "One" });
		await running.peer.callCard({ action: "take", id: "1" });
		await record(running.peer.board.runtime, running.cwd, { lastSeen: NOW });
		expect(await releaseEnded(running.lead.board.runtime, running.lead.board.ctx)).toBeUndefined();
	});

	test("counts every card it released in one clause", async () => {
		const { cwd, lead, peer } = board();
		for (const title of ["One", "Two"]) await lead.call({ action: "add", title });
		for (const id of ["1", "2"]) await peer.callCard({ action: "take", id: id });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBe(
			"released #1 and #2 from sessions that stopped answering",
		);
	});

	test("pools a stopped owner's card even when this session wears its name", async () => {
		// A name is not an identity: two sessions wear one in a row, so the sweep reads the id `holds`
		// compares and never the label. The card goes back to the pool, and whoever wants it claims it
		// again — the branch that handed it to the same-named session was the re-seat, retired in #918.
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });
		const resumed: BoardSession = {
			...lead.board.runtime,
			who: async () => ({ id: "s-resumed", name: PEER, address: PEER }),
		};

		expect(await releaseEnded(resumed, lead.board.ctx)).toBe("released #1 from a session that stopped answering");
		const card = (await lead.callCard({ action: "show", id: "1" })).details.card;
		expect(card?.lane).toBe("backlog");
		expect(card?.owner).toBeUndefined();
	});

	test("leaves a live record alone even under this session's own name", async () => {
		// The case a wrong rule would fail silently: the labels match, and the record says that session is
		// running. Nothing is written.
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { lastSeen: NOW });
		const resumed: BoardSession = {
			...lead.board.runtime,
			who: async () => ({ id: "s-resumed", name: PEER, address: PEER }),
		};

		expect(await releaseEnded(resumed, lead.board.ctx)).toBeUndefined();
		const card = (await lead.callCard({ action: "show", id: "1" })).details.card;
		expect(card?.lane).toBe("plan");
		expect(card?.owner?.id).toBe(PEER_ID);
	});

	test("pools a quiet record a different id answers to, because a name is not an identity", async () => {
		// A resume that takes the name and not the id is not the holder: `holds` compares ids, and the
		// record the old id left stopped answering more than three heartbeats ago. The card is the board's.
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { lastSeen: NOW - 60 * 60 * 1000 });
		const resumed: BoardSession = {
			...lead.board.runtime,
			who: async () => ({ id: "s-resumed", name: PEER, address: PEER }),
		};

		expect(await releaseEnded(resumed, lead.board.ctx)).toBe("released #1 from a session that stopped answering");
		expect((await lead.callCard({ action: "show", id: "1" })).details.card?.owner).toBeUndefined();
	});

	test("pools cards from two stopped sessions in one clause", async () => {
		const { cwd, lead, peer } = board();
		for (const title of ["One", "Two"]) await lead.call({ action: "add", title });
		await peer.callCard({ action: "take", id: "1" });
		await lead.callCard({ action: "take", id: "2" });
		// Both records are gone, and neither card is this session's: the sweep pools both, and the clause
		// counts what it wrote rather than who had held it.
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });
		await record(lead.board.runtime, cwd, { id: LEAD_ID, label: LEAD, pid: DEAD_PID, lastSeen: NOW });
		const other: BoardSession = {
			...lead.board.runtime,
			who: async () => ({ id: "s-other", name: "someone-else", address: "someone-else" }),
		};

		expect(await releaseEnded(other, lead.board.ctx)).toBe("released #1 and #2 from sessions that stopped answering");
	});
});

/** A page nothing here starts: the turn-start handler is what these cases drive. */
function stubPage(): BoardPage {
	return {
		start: async () => ({ kind: "failed", reason: "no page in this suite" }),
		stop: async () => false,
		status: async () => ({ running: false }),
		dropStale: async () => "live",
		closeAll: async () => {},
	};
}

/** The line a session is handed before its first turn, through the extension's own handler. */
async function turnStart(session: BoardSession, ctx: ExtensionContext): Promise<string | undefined> {
	const fake = createFakePi();
	await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, async () => {
		boardExtension(fake.pi, { session, page: stubPage() });
	});
	const [handler] = fake.handlers.get("before_agent_start") ?? [];
	if (handler === undefined) throw new Error("the board registered no turn-start handler");
	const result = (await handler({}, ctx)) as { message?: { content?: string } } | undefined;
	return result?.message?.content;
}

describe("the turn start the sweep runs in", () => {
	test("says nothing but the sweep's line when the sweep hands back no card of its own", async () => {
		// A pooled card is nobody's, so the clause is all the transcript gets — which is what
		// `buildBoardContext` answers for an empty held list with something to report.
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		const content = await turnStart(lead.board.runtime, lead.board.ctx);
		expect(content).toContain("released #1 from a session that stopped answering");
		expect(content).not.toContain("is yours");
	});

	/**
	 * The label-only card: a record can carry a name and no id, and the sweep reads it the same way it
	 * reads any other — the record under that name is gone, so nobody is holding the card. The branch
	 * that refused to act on a name-only owner guarded the re-seat, which is gone (#918).
	 */
	test("pools a card whose owner is only a label", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		shaped(lead.board.agentDir, "1", (card) => {
			const owner = card.owner as { label: string; id?: string };
			owner.id = undefined;
		});
		await record(peer.board.runtime, cwd, { id: PEER_ID, label: PEER, pid: DEAD_PID, lastSeen: NOW });

		// A fresh store, because the record was written under the one the first tools opened: the
		// sweep has to read the card as it is on disk, not as the claim left it in memory.
		const fresh = boardTool({ cwd, agentDir: lead.board.agentDir, now: NOW, sessionId: LEAD_ID });
		expect(await releaseEnded(fresh.board.runtime, fresh.board.ctx)).toBe(
			"released #1 from a session that stopped answering",
		);
		const card = (await fresh.callCard({ action: "show", id: "1" })).details.card;
		expect(card?.lane).toBe("backlog");
		expect(card?.owner).toBeUndefined();
	});

	/**
	 * The sign a sweep must not take with it: the review is the lead's, the sweeper runs as the lead's
	 * seat, and holding the seat is not the person withdrawing a judgement.
	 */
	test("keeps the review it finds, because a sweep did not make it", async () => {
		const { cwd, lead, peer } = board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		shaped(lead.board.agentDir, "1", (card) => {
			card.review = { by: LEAD, at: NOW - 1 };
		});
		await record(peer.board.runtime, cwd, { pid: DEAD_PID, lastSeen: NOW });

		expect(await releaseEnded(lead.board.runtime, lead.board.ctx)).toBe(
			"released #1 from a session that stopped answering",
		);
		const card = (await lead.callCard({ action: "show", id: "1" })).details.card;
		expect(card?.lane).toBe("backlog");
		expect(card?.review?.by).toBe(LEAD);
	});
});

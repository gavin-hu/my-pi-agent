/**
 * `reclaim` through the tool: the one action whose gate reads a fact off the bus, and the crossing
 * its write reports.
 *
 * The action moved to its own suite because it is the only one that needs a second session's
 * record as well as a card: `board`'s tool suite is the surface every action shares, and this is
 * the case where a refusal depends on what the bus says about somebody else. The rest of the
 * operation — the gate, the words, what returns to the pool — is `lib/workflow/reclaim.test.ts`, and
 * the crossing's own rule is `lib/workflow/claims.test.ts`; what is here is the wiring, which no seam
 * case can see.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shortId } from "../../lib/session/who.ts";
import type { ClaimPathsResult, Deliver, ReleasePathsResult, SendInput } from "../../lib/session/client.ts";
import type { Claims } from "../../lib/workflow/claims.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { personActor } from "../../lib/board/sign.ts";
import { boardHarness, boardTool, takeSeatFor } from "../../test/helpers/board.ts";
import { writeBusRecord } from "../../test/helpers/bus.ts";
import { tempDir } from "../../test/helpers/env.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { provedPlan } from "../../lib/workflow/proof.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "../../lib/workflow/answer.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;

/** The sessions these cases work as, and the names their ids draw. */
const LEAD_ID = "s-lead";
const PEER_ID = "s-peer";
const LEAD = shortId(LEAD_ID);
const PEER = shortId(PEER_ID);
/** The session that holds the card in the crossing cases, named by its bus record. */
const HOLDER = "billing-core";

/**
 * The record a session holding the seat leaves behind: `seat.json`, which `who()` reads live (#1133).
 *
 * Written rather than taken through `/lead`, because this suite is about the rule a *seated* session
 * meets and not about the door that seats it.
 */
async function seatOn(session: ReturnType<typeof boardTool>, cwd: string): Promise<void> {
	await takeSeatFor({ ...session.board, cwd, now: NOW });
}

/**
 * One board, and three sessions' tools over it: the lead the repository names, the peer that holds
 * the card, and a third session with no card of its own.
 */
async function board() {
	const cwd = temps.track(tempDir("pi-repo-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	const open = (sessionId: string) => boardTool({ cwd, agentDir, now: NOW, sessionId });
	const seated = open("s-seated");
	// A fourth session, holding the seat: its label is its own id's, never the lead's — which is the
	// whole of #825's repro.
	await seatOn(seated, cwd);
	return { cwd, lead: open(LEAD_ID), peer: open(PEER_ID), other: open("s-other"), seated };
}

describe("a reclaim's message", () => {
	/** A board for one session, with the delivery seam recorded. */
	async function recorder(sessionId: string, dirs: { cwd?: string; agentDir?: string } = {}) {
		const sent: SendInput[] = [];
		const notify: Deliver = {
			send: async (_ctx, input) => {
				sent.push(input);
				return { ok: true, delivered: [input.to], failed: [] };
			},
			peers: async () => undefined,
		};
		const board = boardHarness({
			now: NOW,
			track: temps.track,
			sessionId,
			...dirs,
		});
		registerTools(board.fake.pi, board.runtime, { notify });
		if (sessionId === LEAD_ID) await takeSeatFor(board);
		const tool = board.fake.pi.tools.get("board");
		const cardTool = board.fake.pi.tools.get("card");
		if (!tool) throw new Error("the board tool was not registered");
		if (!cardTool) throw new Error("the card tool was not registered");
		const caller = (definition: NonNullable<typeof tool>) => async (args: Record<string, unknown>) =>
			(await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
				isError?: boolean;
			};
		return { board, call: caller(tool), callCard: caller(cardTool), sent };
	}

	test("tells the owner whose card it took, keyed to the card and about it", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = await recorder(LEAD_ID, { cwd, agentDir });
		const peer = await recorder(PEER_ID, { cwd, agentDir });
		await lead.call({ action: "add", title: "One" });
		// The card is the peer's, claimed through the same store the lead's tool reads.
		await (await peer.board.runtime.store(peer.board.ctx.cwd)).mutate(
			"1",
			{ kind: "claim" },
			{ id: PEER_ID, label: PEER },
			NOW,
		);
		writeBusRecord(await lead.board.runtime.busDir(lead.board.ctx.cwd), { id: PEER_ID, label: PEER, lastSeen: NOW });

		const taken = await lead.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(taken.isError).toBeFalsy();
		expect(lead.sent).toHaveLength(1);
		expect(lead.sent[0]).toMatchObject({ kind: "event", to: PEER_ID, about: "1" });
		expect(lead.sent[0]?.text).toContain("Taken back");
		expect(lead.sent[0]?.key).toBe(`card:1:reclaim:${taken.details.card?.updatedAt}`);
	});

	test("a holder releasing its own card is not told anything", async () => {
		// The holder's own reclaim is a release by another name: the card is already its reader's,
		// and a message to itself would be a fact it just wrote.
		const peer = await recorder(PEER_ID);
		await peer.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const taken = await peer.callCard({ action: "release", id: "1" });
		expect(taken.isError).toBeFalsy();
		expect(peer.sent).toEqual([]);
	});
});

describe("a peer's reclaim", () => {
	test("is refused while the holder is running, and the lead's is not", async () => {
		const { cwd, lead, peer, other, seated } = await board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// A heartbeat this fresh says the holder is running, so its card is its own.
		writeBusRecord(await peer.board.runtime.busDir(cwd), { id: PEER_ID, label: PEER, lastSeen: NOW });

		const refused = await other.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(refused.details.error).toContain(`#1 is held by ${PEER}`);
		expect(refused.details.error).toContain("only the seat");
		// The refusal carries the card it left alone, so the next call starts from the truth.
		expect(refused.details.card?.owner?.label).toBe(PEER);

		const taken = await seated.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(taken.details.error).toBeUndefined();
		expect(taken.details.card).toMatchObject({ lane: "backlog" });
		expect(taken.details.card?.owner).toBeUndefined();
	});

	test("the seat takes it back, though its label is not the lead's", async () => {
		// #825's repro end to end: a session holding the seat, a `team.lead` that is somebody
		// else's name, and a holder the bus says is running. The case above is the control — the
		// same board, the same card, a session with no seat, refused with the lead's name in it.
		const { cwd, lead, peer, seated } = await board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		writeBusRecord(await peer.board.runtime.busDir(cwd), { id: PEER_ID, label: PEER, lastSeen: NOW });

		const taken = await seated.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(taken.details.error).toBeUndefined();
		expect(taken.details.card).toMatchObject({ lane: "backlog" });
		expect(taken.details.card?.owner).toBeUndefined();
	});

	test("a holder the bus has no record of is the lead's card too", async () => {
		// A live session that never joined writes no record either, so `absent` is not proof that
		// anything stopped: a peer is refused here as well, with the sentence that says why.
		const { cwd, lead, peer, other } = await board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// A bus that exists and names somebody else, so the holder is `absent` rather than unknown.
		writeBusRecord(await other.board.runtime.busDir(cwd), { id: LEAD_ID, label: LEAD, lastSeen: NOW });

		const refused = await other.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(refused.details.error).toContain(`#1 is held by ${PEER}`);
		expect(refused.details.error).toContain("The bus has no record of that session");
		expect(refused.details.card?.owner?.label).toBe(PEER);
	});

	test("a board with no bus at all leaves the repair to the lead", async () => {
		// No bus is a question rather than an answer, and the refusal says which one it is.
		const { lead, peer, other, seated } = await board();
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });

		const refused = await other.callCard({ action: "release", id: "1", from: PEER_ID });
		expect(refused.details.error).toContain("Nothing here says whether that session is running");
		expect((await seated.callCard({ action: "release", id: "1", from: PEER_ID })).details.card?.lane).toBe("backlog");
	});
});

/**
 * The bus a lane crossing writes to: every claim is taken, and a release frees what the caller
 * holds — `notOwned` is what it could not, which is every path of a card somebody else holds.
 */
function bus(
	notOwned: readonly string[] = [],
): Claims & { sent: Array<{ call: "claim" | "release"; paths: readonly string[] }> } {
	const sent: Array<{ call: "claim" | "release"; paths: readonly string[] }> = [];
	return {
		sent,
		loaded: () => true,
		claim: async (_ctx, paths): Promise<ClaimPathsResult> => {
			sent.push({ call: "claim", paths });
			return { ok: true, claimed: [...paths], conflicts: [] };
		},
		release: async (_ctx, paths): Promise<ReleasePathsResult> => {
			sent.push({ call: "release", paths });
			return { ok: true, released: paths.filter((path) => !notOwned.includes(path)), notOwned: [...notOwned] };
		},
	};
}

/** One board whose card 1 is ready to enter `execute`, worked by the session that holds it. */
async function executable(claims: Claims): Promise<{
	cwd: string;
	agentDir: string;
	/** The holder's own session, so a case can make the write the tool would not. */
	runtime: BoardSession;
	call: (args: Record<string, unknown>) => Promise<{ details: BoardDetails; text: string }>;
	callCard: (args: Record<string, unknown>) => Promise<{ details: BoardDetails; text: string }>;
}> {
	const board = boardHarness({ now: NOW, track: temps.track, claims, sessionId: "s-holder" });
	// The holder's name is its record's, so the clause has one word to name rather than a drawn one: a
	// card's owner is what a release cannot free, and the name is what it prints (#1059, #1099).
	writeBusRecord(await board.runtime.busDir(board.ctx.cwd), {
		id: "s-holder",
		label: HOLDER,
		lastSeen: NOW,
		details: { team: { name: HOLDER } },
	});
	registerTools(board.fake.pi, board.runtime);
	const tool = board.fake.pi.tools.get("board");
	const cardTool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the board tool was not registered");
	if (!cardTool) throw new Error("the card tool was not registered");
	const caller =
		(definition: NonNullable<typeof tool>) =>
		async (args: Record<string, unknown>): Promise<{ details: BoardDetails; text: string }> => {
			const result = (await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
			};
			return { details: result.details, text: result.content[0]?.text ?? "" };
		};
	const call = caller(tool);
	const callCard = caller(cardTool);
	await call({ action: "add", title: "One", paths: ["src/api"] });
	await callCard({ action: "take", id: "1" });
	// A plan file in this repository's store, which `contract` requires and `move` proves.
	const dir = await board.runtime.planDir(board.ctx.cwd);
	mkdirSync(dir, { recursive: true });
	const plan = join(dir, "one.md");
	writeFileSync(plan, "# One\n");
	await callCard({
		action: "contract",
		id: "1",
		path: plan,
		goal: "g",
		acceptance: "a",
		scopeOut: "s",
		verify: "bun run check",
	});
	// The holder presents and the person signs through the store: `approve` refuses a holder, which is
	// the gate the tool's own case in `signs.test.ts` proves, and a label is not a pen.
	const store = await board.runtime.store(board.ctx.cwd);
	const proof = await provedPlan(board.runtime, board.ctx.cwd, store, "1");
	const held = await store.read("1");
	await store.mutate(
		"1",
		{ kind: "present", sign: "approve", artifact: proof },
		{ id: held?.owner?.id, label: held?.owner?.label ?? LEAD },
		NOW,
	);
	const approved = await store.mutate("1", { kind: "approve", artifact: proof }, personActor(), NOW);
	if (!approved.ok) throw new Error(`the lead could not sign: ${approved.error}`);
	return { cwd: board.ctx.cwd, agentDir: board.agentDir, runtime: board.runtime, call, callCard };
}

describe("the crossing the tool reports", () => {
	test("a move into execute carries the claim on the result", async () => {
		const claims = bus();
		const { callCard } = await executable(claims);
		const moved = await callCard({ action: "move", id: "1", lane: "execute" });
		expect(moved.details.card?.lane).toBe("execute");
		expect(moved.details.held).toBe("claimed 1 path");
		// The clause carries the continuation indent its neighbours do, so it reads as a line of
		// the card rather than as a second card.
		expect(moved.text).toContain("\n  claimed 1 path");
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
	});

	test("leaving execute releases them, and says nothing", async () => {
		const claims = bus();
		const { callCard } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		claims.sent.length = 0;
		const parked = await callCard({ action: "move", id: "1", lane: "blocked", blocker: "decision" });
		expect(parked.details.card?.lane).toBe("blocked");
		expect(parked.details.held).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["src/api"] }]);
	});

	test("an edit inside execute diffs the claims, and the card reports which way", async () => {
		// The trap #596 lost the paths to: `edit` changed the hints and nothing else asked the bus, so
		// an added path was free for a peer and a removed one still blocked them.
		const claims = bus();
		const { callCard } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		claims.sent.length = 0;
		const edited = await callCard({ action: "edit", id: "1", paths: ["src/web"] });
		expect(edited.details.card?.paths).toEqual(["src/web"]);
		expect(edited.details.held).toBe("claimed 1 path, released 1 path");
		expect(edited.text).toContain("\n  claimed 1 path, released 1 path");
		expect(claims.sent).toEqual([
			{ call: "claim", paths: ["src/web"] },
			{ call: "release", paths: ["src/api"] },
		]);
	});

	test("an edit that changes no path asks the bus nothing", async () => {
		const claims = bus();
		const { callCard } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		claims.sent.length = 0;
		const edited = await callCard({ action: "edit", id: "1", title: "One, renamed" });
		expect(edited.details.card?.title).toBe("One, renamed");
		expect(edited.details.held).toBeUndefined();
		expect(claims.sent).toEqual([]);
	});

	test("the lead closes a signed card whose holder the bus does not have", async () => {
		// #657: the holder's session ended while the card was signed and landed. `move done` was the
		// holder's, `review` refused a card the lead could hold, and a reclaim only moved the problem —
		// so the tool reads the holder for a `done` and the rule admits the lead when it is absent.
		const claims = bus();
		const { callCard, cwd, agentDir, runtime } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		const store = await runtime.store(cwd);
		const held = await store.read("1");
		// A spot-check with no commit named: this repository is not git, so the close owes no landing.
		await store.mutate(
			"1",
			{ kind: "present", sign: "review", verified: { cmd: "bun run check", exit: 0, at: NOW } },
			{ id: held?.owner?.id, label: held?.owner?.label ?? LEAD },
			NOW,
		);
		const signed = await store.mutate("1", { kind: "review" }, { id: "person:you", label: "you" }, NOW);
		if (!signed.ok) throw new Error(`the lead could not sign: ${signed.error}`);
		// The bus still exists — it holds this holder's record — but the process behind it ended, which
		// is the `gone` reading; the rule suite also proves the `absent` one, which is #653's own shape.
		writeBusRecord(await runtime.busDir(cwd), { id: "s-holder", label: HOLDER, pid: 999_999_999, lastSeen: NOW });
		const lead = boardTool({ cwd, agentDir, now: NOW, sessionId: "s-lead", claims });
		await seatOn(lead, cwd);
		const closed = await lead.callCard({ action: "move", id: "1", lane: "done" });
		expect(resultText(closed)).toContain("done");
		expect(closed.details.card?.lane).toBe("done");
		expect(closed.details.card?.review?.by).toBe("the person");
	});

	test("a reclaim from the holder's session names nothing it could not free", async () => {
		// The holder takes its own card back, so the release is its own and frees them: a quiet
		// result is the right one, and the paths it could not take were named at entry.
		const claims = bus(["src/api"]);
		const { callCard } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		const taken = await callCard({ action: "release", id: "1" });
		expect(taken.details.card?.lane).toBe("backlog");
		expect(taken.details.held).toBeUndefined();
	});

	test("a lead's reclaim names the paths the holder still has", async () => {
		// The card is another session's, so the release frees nothing and the clause is the only
		// notice anybody gets: the holder's claims outlive the card until that session stops.
		const claims = bus(["src/api"]);
		const { callCard, cwd, agentDir } = await executable(claims);
		await callCard({ action: "move", id: "1", lane: "execute" });
		// A lead's session: the lead's name is on its record, which is what a sign compares (#1059, #1099).
		const lead = boardTool({ cwd, agentDir, now: NOW, sessionId: "s-repair", claims });
		await seatOn(lead, cwd);
		writeBusRecord(await lead.board.runtime.busDir(cwd), {
			id: "s-repair",
			label: LEAD,
			lastSeen: NOW,
			details: { team: { name: LEAD } },
		});
		const reclaimed = await lead.callCard({ action: "release", id: "1", from: HOLDER });
		expect(reclaimed.details.card?.lane).toBe("backlog");
		expect(reclaimed.details.held).toBe(
			`1 path stays held by ${HOLDER} — freed by its own card leaving \`execute\`, an \`edit\` narrowing its \`paths\`, or the sweep ten minutes past its heartbeat`,
		);
		expect(resultText(reclaimed)).toContain(`\n  1 path stays held by ${HOLDER} — freed by its own card leaving`);
	});
});

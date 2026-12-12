/**
 * The six channels a caller reaches the bus on, answered.
 *
 * `board` and `team` may not import the bus, and a command's context — like an event handler's —
 * has no `executeTool`, so a send, a join, a claim and a roster read all arrive here. One suite
 * rather than five because it is one module and one handshake: each case starts a real bus in a
 * scratch directory and asks the channel the way `lib/record/session/client.ts` asks it, then reads the store
 * to prove the answer is not a claim the bus does not back.
 *
 * The send and claim halves moved here from `send-request.test.ts` and `claim-request.test.ts`
 * unchanged, so a regression in either reads as the same assertion it always did.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	type ClaimPathsResult,
	type Peer,
	type Registered,
	type RegisterInput,
	type RegisterRequest,
	type ReleasePathsResult,
	SESSION_CLAIM_REQUEST,
	SESSION_REGISTER_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	SESSION_UNREGISTER_REQUEST,
	type SendInput,
	type SendResult,
	type SessionClaimRequest,
	type SessionReleaseRequest,
	type SessionSendRequest,
	type SessionStatusRequest,
	type Unregistered,
	type UnregisterRequest,
} from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import { blockInbox, fakePane } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { registerRequests } from "./requests.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** One session on a shared bus and the context it asks with. */
interface Session {
	bus: SessionBus;
	pi: ExtensionAPI;
	ctx: ExtensionContext;
}

/** One session on a shared bus, holding a command's or an event handler's context. */
function plainSession(dir: string, id: string, label: string): Session {
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => 1_000,
		heartbeatMs: 0,
		// One session is one pane: membership is keyed on the process, so two peers must not share one.
		...fakePane(),
	});
	const fake = createFakePi();
	registerRequests(fake.pi, bus);
	// `executeTool` destructured away: that field is the whole difference between a tool's context
	// and the one a command or an event handler holds, so a case that kept it would prove the wrong
	// transport.
	const { executeTool: _executeTool, ...ctx } = fakeCtx({ cwd: "/repo", sessionId: id, sessionName: label }).ctx;
	return { bus, pi: fake.pi, ctx: ctx as ExtensionContext };
}

/**
 * A session on the bus: a request writes as a member, so both sides of one must have joined.
 *
 * The word the record is filed under is a name since #1099, so the fixture takes one the way a team
 * door does — an explicit details write — and a send by that word is a send by a teammate's name.
 */
async function memberSession(dir: string, id: string, name: string): Promise<Session> {
	const session = plainSession(dir, id, name);
	await session.bus.start(session.ctx);
	await session.bus.register({ listen: false, details: { team: { name } } });
	return session;
}

/**
 * Ask the bus on one channel, the way `lib/record/session/client.ts` asks it.
 *
 * The answer is a function the payload carries, so a payload without one is not a request — which
 * is what the last case of each half proves.
 */
function ask<T, P>(pi: ExtensionAPI, channel: string, payload: (respond: (answer: T) => void) => P): Promise<T> {
	return new Promise<T>((resolve) => {
		pi.events.emit(channel, payload(resolve));
	});
}

const askSend = (session: Session, input: SendInput) =>
	ask<SendResult, SessionSendRequest>(session.pi, SESSION_SEND_REQUEST, (respond) => ({
		ctx: session.ctx,
		input,
		respond,
	}));

const askClaim = (session: Session, paths: string[]) =>
	ask<ClaimPathsResult, SessionClaimRequest>(session.pi, SESSION_CLAIM_REQUEST, (respond) => ({
		ctx: session.ctx,
		paths,
		respond,
	}));

const askRelease = (session: Session, paths: string[]) =>
	ask<ReleasePathsResult, SessionReleaseRequest>(session.pi, SESSION_RELEASE_REQUEST, (respond) => ({
		ctx: session.ctx,
		paths,
		respond,
	}));

const askRegister = (session: Session, input: RegisterInput) =>
	ask<Registered, RegisterRequest>(session.pi, SESSION_REGISTER_REQUEST, (respond) => ({
		ctx: session.ctx,
		input,
		respond,
	}));

const askUnregister = (session: Session) =>
	ask<Unregistered, UnregisterRequest>(session.pi, SESSION_UNREGISTER_REQUEST, (respond) => ({
		ctx: session.ctx,
		respond,
	}));

const askRoster = (session: Session) =>
	ask<Peer[] | undefined, SessionStatusRequest>(session.pi, SESSION_STATUS_REQUEST, (respond) => ({
		ctx: session.ctx,
		respond,
	}));

describe("a send request", () => {
	test("writes the message into the peer's inbox and reports the label it wrote for", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const sender = await memberSession(dir, "s1", "team-lead");
		const peer = await memberSession(dir, "s2", "api-core");

		expect(await askSend(sender, { kind: "event", to: "api-core", text: "#4 approved" })).toEqual({
			ok: true,
			delivered: ["api-core"],
			failed: [],
		});
		// The owner really holds it: the answer is not a claim the mail does not back.
		const read = await createBusStore({ dir }).peek("s2", { limit: 10 });
		expect(read.mail.map((message) => [message.fromLabel, message.kind, message.text])).toEqual([
			["team-lead", "event", "#4 approved"],
		]);

		await sender.bus.stop();
		await peer.bus.stop();
	});

	test("a fan-out names the peer it could not write for, and keeps the message for the rest", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const sender = await memberSession(dir, "s1", "team-lead");
		const reachable = await memberSession(dir, "s2", "api-core");
		const blocked = await memberSession(dir, "s3", "api-web");
		blockInbox(dir, "s3");

		const result = await askSend(sender, { kind: "event", to: "*", text: "signed" });
		expect(result.ok).toBe(true);
		expect(result.ok && result.delivered).toEqual(["api-core"]);
		expect(result.ok && result.failed.map((entry) => entry.label)).toEqual(["api-web"]);

		await sender.bus.stop();
		await reachable.bus.stop();
		await blocked.bus.stop();
	});

	test("reaching nobody is a refusal, so a caller never reads it as told", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const sender = await memberSession(dir, "s1", "team-lead");
		const blocked = await memberSession(dir, "s2", "api-core");
		blockInbox(dir, "s2");

		const result = await askSend(sender, { kind: "event", to: "api-core", text: "signed" });
		expect(result.ok).toBe(false);
		expect(result.ok === false && result.error).toContain("Not delivered to api-core");

		await sender.bus.stop();
		await blocked.bus.stop();
	});

	test("a send the bus refuses is its sentence, not a rejection", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const sender = await memberSession(dir, "s1", "team-lead");
		expect(await askSend(sender, { kind: "event", to: "", text: "signed" })).toEqual({
			ok: false,
			error: "to is required.",
		});
		await sender.bus.stop();
	});
});

describe("a claim request", () => {
	test("claims the paths and reports them, and the claim is really on the bus", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const caller = await memberSession(dir, "s1", "api-core");

		expect(await askClaim(caller, ["src/api"])).toEqual({ ok: true, claimed: ["src/api"], conflicts: [] });
		// The answer is not a claim the record does not back.
		expect((await createBusStore({ dir }).claims()).map((claim) => [claim.path, claim.owner])).toEqual([
			["src/api", "s1"],
		]);

		await caller.bus.stop();
	});

	test("names the session holding a path, rather than refusing the claim outright", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const holder = await memberSession(dir, "s2", "billing-core");
		const caller = await memberSession(dir, "s1", "api-core");
		await askClaim(holder, ["src/api"]);

		// A conflict is an answer: the paths were asked for and somebody else holds them.
		expect(await askClaim(caller, ["src/api"])).toEqual({
			ok: true,
			claimed: [],
			conflicts: [{ path: "src/api", owner: "s2", ownerLabel: "billing-core" }],
		});

		await holder.bus.stop();
		await caller.bus.stop();
	});

	test("a second batch is a real claim, so a later reader sees what the first one could not take", async () => {
		// The crossing asks twice when a peer holds one path: the first batch is voided all-or-nothing
		// and the second is the rest. This is the bus's half — what a reader of `claims()` sees after
		// it, which is the answer the card could not give before the rule changed.
		const dir = scratchDir(temps, "pi-session-bus-");
		const holder = await memberSession(dir, "s2", "billing-core");
		const caller = await memberSession(dir, "s1", "api-core");
		await askClaim(holder, ["src/web"]);

		expect(await askClaim(caller, ["src/api", "src/web", "src/db"])).toEqual({
			ok: true,
			claimed: [],
			conflicts: [{ path: "src/web", owner: "s2", ownerLabel: "billing-core" }],
		});
		expect(await askClaim(caller, ["src/api", "src/db"])).toEqual({
			ok: true,
			claimed: ["src/api", "src/db"],
			conflicts: [],
		});

		// A later read, not the write's own line: the card's free paths are held, and the peer's is not.
		expect((await createBusStore({ dir }).claims()).map((claim) => [claim.path, claim.owner])).toEqual([
			["src/api", "s1"],
			["src/db", "s1"],
			["src/web", "s2"],
		]);

		await holder.bus.stop();
		await caller.bus.stop();
	});

	test("releases what it held and names the rest as not owned", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const caller = await memberSession(dir, "s1", "api-core");
		await askClaim(caller, ["src/api"]);

		expect(await askRelease(caller, ["src/api", "src/web"])).toEqual({
			ok: true,
			released: ["src/api"],
			notOwned: ["src/web"],
		});
		expect(await createBusStore({ dir }).claims()).toEqual([]);

		await caller.bus.stop();
	});

	test("a claim the bus refuses is its sentence, not a rejection", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const caller = await memberSession(dir, "s1", "api-core");

		const refused = await askClaim(caller, ["../outside"]);
		expect(refused.ok).toBe(false);
		expect(refused.ok === false && refused.error).toContain("is outside the repository");

		await caller.bus.stop();
	});
});

describe("a status request", () => {
	test("lists each session with the state the read judged, and the watch it flattens", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const caller = await memberSession(dir, "s1", "api-core");
		const woken = await memberSession(dir, "s2", "api-web");
		await woken.bus.watchMode("wake");

		const rows = (await askRoster(caller)) ?? [];
		expect(rows.map((row) => `${row.id} ${row.label} ${String(row.state)} ${String(row.listening)}`).sort()).toEqual([
			"s1 api-core live false",
			"s2 api-web live true",
		]);

		await caller.bus.stop();
		await woken.bus.stop();
	});
});

describe("a request with nobody to answer", () => {
	test("claims nothing and starts no bus", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const caller = plainSession(dir, "s1", "api-core");
		// The answer is a function the payload carries; a payload without one is not a request.
		caller.pi.events.emit(SESSION_SEND_REQUEST, undefined);
		caller.pi.events.emit(SESSION_SEND_REQUEST, { input: { kind: "event", to: "*", text: "signed" } });
		caller.pi.events.emit(SESSION_CLAIM_REQUEST, undefined);
		caller.pi.events.emit(SESSION_CLAIM_REQUEST, { paths: ["src/api"] });
		caller.pi.events.emit(SESSION_RELEASE_REQUEST, { paths: ["src/api"] });
		caller.pi.events.emit(SESSION_STATUS_REQUEST, {});
		expect(await createBusStore({ dir }).sessions()).toEqual([]);
	});
});

describe("a register request", () => {
	test("puts the session on the bus with the details it handed over, and answers the row it wrote", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const session = plainSession(dir, "s1", "team-lead");

		const answer = await askRegister(session, { details: { team: { name: "tom" } } });
		if (!answer.ok) throw new Error(answer.error);
		// The record's own word follows the block: a name and the bus's label are one word since #1099,
		// which is what a `/mails` row prints and an older build still addresses.
		expect(answer.record.label).toBe("tom");
		expect(answer.record.details).toEqual({ team: { name: "tom" } });
		// The answer is the row, not a claim about one: the store is what a peer reads.
		expect((await createBusStore({ dir }).session(answer.record.id))?.details).toEqual({ team: { name: "tom" } });
		await session.bus.stop();
	});

	test("answers the refusal a block past the limit earns, without putting the session on the bus", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const session = plainSession(dir, "s1", "team-lead");

		const answer = await askRegister(session, { details: { big: "x".repeat(5_000) } });
		expect(answer.ok).toBe(false);
		if (answer.ok) return;
		expect(answer.error).toContain("characters");
		// Never half-applied: nothing joined the session and the row carries no block. The row the
		// refresh writes is the bus's own heartbeat, which every verb that fetches the record makes.
		expect((await session.bus.status()).onBus).toBe(false);
		expect((await createBusStore({ dir }).session("s1"))?.details).toBeUndefined();
		await session.bus.stop();
	});

	test("a second register merges its block, so one owner cannot cost another its key", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const session = plainSession(dir, "s1", "team-lead");
		await askRegister(session, { details: { team: { name: "tom" } } });

		const answer = await askRegister(session, { details: { plan: { at: 7 } } });
		if (!answer.ok) throw new Error(answer.error);
		expect(answer.record.details).toEqual({ team: { name: "tom" }, plan: { at: 7 } });
		await session.bus.stop();
	});
});

describe("an unregister request", () => {
	test("answers the row it removed, and the session reads as off the bus", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const session = await memberSession(dir, "s1", "team-lead");

		const answer = await askUnregister(session);
		if (!answer.ok || !answer.removed) throw new Error("the bus answered no row");
		expect(answer.record.label).toBe("team-lead");
		expect(await createBusStore({ dir }).session("s1")).toBeUndefined();
		expect((await session.bus.status()).onBus).toBe(false);
		await session.bus.stop();
	});

	test("answers a session the bus never recorded, rather than reading it as a failure", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const session = plainSession(dir, "s1", "team-lead");
		await session.bus.start(session.ctx);

		expect(await askUnregister(session)).toEqual({ ok: true, removed: false });
		await session.bus.stop();
	});
});

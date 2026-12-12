/**
 * The session-tool client: what a caller gets back, and what it never gets.
 *
 * One transport, so one harness: every case drives a fake host that answers on the caller's
 * channel. A context with a nested call and one without now behave identically — which is the point
 * of the change these cases were rewritten for — so `commandCtx` and `toolCtx` ask the same channel
 * and only their answers are compared. Both halves share one rule: nothing throws.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { requestHost as host } from "../../../../../test/helpers/session-request.ts";
import { registeredRecord } from "../../../../../test/helpers/bus.ts";
import {
	busLoaded,
	claimPaths,
	listPeers,
	notDeliveredLine,
	type Peer,
	register,
	type RegisterRequest,
	releasePaths,
	send,
	SESSION_CLAIM_REQUEST,
	SESSION_REGISTER_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	type SessionClaimRequest,
	type SessionReleaseRequest,
	type SessionSendRequest,
	type SessionStatusRequest,
} from "./client.ts";

/** A context with no `executeTool`, which is every event handler and every command. */
function commandCtx(): ExtensionContext {
	const { executeTool: _executeTool, ...rest } = fakeCtx().ctx as Record<string, unknown>;
	return rest as unknown as ExtensionContext;
}

/** A tool's context: the one kind that could have made a nested call, and no longer does. */
function toolCtx(): ExtensionContext {
	return fakeCtx().ctx;
}

describe("register", () => {
	test("asks the bus once and reports the record it wrote", async () => {
		const record = registeredRecord("billing-core", { armed: true, wake: false });
		const { host: pi, emitted } = host<RegisterRequest>((request) => request.respond({ ok: true, record }));
		const result = await register(pi as never, {} as never, { wake: true });
		expect(result).toEqual({ ok: true, record });
		expect(emitted).toHaveLength(1);
		expect(emitted[0]?.channel).toBe(SESSION_REGISTER_REQUEST);
		// The request carries the watch and the details' block — never a word: the bus derives its
		// own, and the block is an owner's to fill (#1098).
		expect((emitted[0]?.data as RegisterRequest).input).toEqual({ wake: true });
	});

	test("carries the wake and listen options through", async () => {
		const { host: pi, emitted } = host<RegisterRequest>((request) =>
			request.respond({ ok: true, record: registeredRecord("frontend", { armed: false, wake: false }) }),
		);
		await register(pi as never, {} as never, { listen: false });
		await register(pi as never, {} as never, { wake: true });
		await register(pi as never, {} as never);
		expect(emitted.map((entry) => (entry.data as RegisterRequest).input)).toEqual([
			{ listen: false },
			{ wake: true },
			{},
		]);
	});

	test("answers with the bus's sentence when it refuses, and takes the first answer only", async () => {
		const { host: pi } = host<RegisterRequest>((request) => {
			request.respond({ ok: false, error: "already in use" });
			request.respond({ ok: true, record: registeredRecord("later") });
		});
		expect(await register(pi as never, {} as never, { wake: true })).toEqual({ ok: false, error: "already in use" });
	});

	test("says the bus is not loaded instead of waiting for a listener that is not there", async () => {
		const { host: pi, emitted } = host<RegisterRequest>(undefined, { loaded: false });
		expect(await register(pi as never, {} as never, { wake: true })).toEqual({
			ok: false,
			error: "the session bus is not loaded",
		});
		expect(emitted).toEqual([]);
	});
});

describe("listPeers", () => {
	const rows: Peer[] = [
		{ id: "s-1", label: "billing-core", state: "live", listening: true },
		{ id: "s-2", label: "billing-web", state: "quiet", listening: false },
	];

	test("asks the roster channel from a command context, and reports the rows it is given", async () => {
		const { host: pi, emitted } = host<SessionStatusRequest>((request) => request.respond(rows));
		expect(await listPeers(pi as never, commandCtx())).toEqual(rows);
		expect(emitted.map((entry) => entry.channel)).toEqual([SESSION_STATUS_REQUEST]);
		// The request carries the caller's context: the bus starts through it, as it does for a join.
		expect((emitted[0]?.data as SessionStatusRequest).ctx).toBeDefined();
	});

	test("a tool's context asks the same channel, so the two kinds cannot disagree", async () => {
		const { host: pi, emitted } = host<SessionStatusRequest>((request) => request.respond(rows));
		expect(await listPeers(pi as never, toolCtx())).toEqual(rows);
		expect(emitted.map((entry) => entry.channel)).toEqual([SESSION_STATUS_REQUEST]);
	});

	test("answers nothing when the bus cannot say, which is not an empty team", async () => {
		const silent = host<SessionStatusRequest>((request) => request.respond(undefined));
		expect(await listPeers(silent.host as never, commandCtx())).toBeUndefined();
		const absent = host<SessionStatusRequest>(undefined, { loaded: false });
		expect(await listPeers(absent.host as never, commandCtx())).toBeUndefined();
		expect(absent.emitted).toEqual([]);
	});

	test("a listener that fails is nothing to say, not a rejection", async () => {
		const broken = host<SessionStatusRequest>((request) =>
			request.respond(Promise.reject(new Error("the bus went away"))),
		);
		expect(await listPeers(broken.host as never, commandCtx())).toBeUndefined();
	});
});

describe("claimPaths", () => {
	test("asks the bus over its channel, and returns the conflicts it was given", async () => {
		// The answer is the bus's own typed shape: one transport means no `details` to re-read, so
		// nothing here parses what the channel already validated.
		const asker = host<SessionClaimRequest>((request) =>
			request.respond({
				ok: true,
				claimed: [],
				conflicts: [{ path: "src/api", owner: "fedcba654321", ownerLabel: "billing-core" }],
			}),
		);
		expect(await claimPaths(asker.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: true,
			claimed: [],
			conflicts: [{ path: "src/api", owner: "fedcba654321", ownerLabel: "billing-core" }],
		});
		expect(asker.emitted.map((entry) => entry.channel)).toEqual([SESSION_CLAIM_REQUEST]);
	});

	test("a claimed list comes back whole, and a refusal keeps the bus's sentence", async () => {
		const claimed = host<SessionClaimRequest>((request) =>
			request.respond({ ok: true, claimed: ["src/api"], conflicts: [] }),
		);
		expect(await claimPaths(claimed.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: true,
			claimed: ["src/api"],
			conflicts: [],
		});
		const refused = host<SessionClaimRequest>((request) => request.respond({ ok: false, error: "the bus refused" }));
		expect(await claimPaths(refused.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: false,
			error: "the bus refused",
		});
	});

	test("nothing to claim asks nothing, and a request carries the paths it was given", async () => {
		const idle = host<SessionClaimRequest>(undefined);
		expect(await claimPaths(idle.host as never, commandCtx(), [])).toEqual({ ok: true, claimed: [], conflicts: [] });
		expect(idle.emitted).toEqual([]);
		// The gap this transport exists for: `before_agent_start` hands an event context, which
		// has no `executeTool`, so the claim has to be a request or it is nothing at all.
		const asker = host<SessionClaimRequest>((request) =>
			request.respond({ ok: true, claimed: ["src/api"], conflicts: [] }),
		);
		expect(await claimPaths(asker.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: true,
			claimed: ["src/api"],
			conflicts: [],
		});
		expect(asker.emitted).toHaveLength(1);
		expect(asker.emitted[0]?.channel).toBe(SESSION_CLAIM_REQUEST);
		expect((asker.emitted[0]?.data as SessionClaimRequest).paths).toEqual(["src/api"]);
	});

	test("a bus that is not loaded is the sentence, and asks nobody", async () => {
		const quiet = host<SessionClaimRequest>(undefined, { loaded: false });
		expect(await claimPaths(quiet.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: false,
			error: "the session bus is not loaded",
		});
		expect(quiet.emitted).toEqual([]);
	});

	test("a listener that fails is a sentence, not a rejection", async () => {
		const broken = host<SessionClaimRequest>((request) =>
			request.respond(Promise.reject(new Error("the bus went away"))),
		);
		expect(await claimPaths(broken.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: false,
			error: "the bus went away",
		});
	});
});

describe("releasePaths", () => {
	test("asks the bus over its channel, and a path nobody held is still an answer", async () => {
		const asker = host<SessionReleaseRequest>((request) =>
			request.respond({ ok: true, released: ["src/api"], notOwned: ["src/web"] }),
		);
		expect(await releasePaths(asker.host as never, commandCtx(), ["src/api", "src/web"])).toEqual({
			ok: true,
			released: ["src/api"],
			notOwned: ["src/web"],
		});
		expect(asker.emitted.map((entry) => entry.channel)).toEqual([SESSION_RELEASE_REQUEST]);
	});

	test("nothing to release asks nothing, and a failure is reported", async () => {
		const asker = host<SessionReleaseRequest>(() => {});
		expect(await releasePaths(asker.host as never, commandCtx(), [])).toEqual({
			ok: true,
			released: [],
			notOwned: [],
		});
		expect(asker.emitted).toEqual([]);
		const broken = host<SessionReleaseRequest>((request) =>
			request.respond(Promise.reject(new Error("the bus went away"))),
		);
		expect(await releasePaths(broken.host as never, commandCtx(), ["src/api"])).toEqual({
			ok: false,
			error: "the bus went away",
		});
	});
});

describe("busLoaded", () => {
	test("is the presence of the `session` tool, and nothing else", () => {
		const { host: loaded } = host<RegisterRequest>(undefined);
		expect(busLoaded(loaded as never)).toBe(true);
		const { host: absent } = host<RegisterRequest>(undefined, { loaded: false });
		expect(busLoaded(absent as never)).toBe(false);
	});
});

describe("send", () => {
	test("asks the send channel and reports the labels a message file was written for", async () => {
		const { host: pi, emitted } = host<SessionSendRequest>((request) =>
			request.respond({ ok: true, delivered: ["billing-core"], failed: [] }),
		);
		expect(await send(pi as never, commandCtx(), { kind: "event", to: "*", text: "handoff text" })).toEqual({
			ok: true,
			delivered: ["billing-core"],
			failed: [],
		});
		expect(emitted.map((entry) => entry.channel)).toEqual([SESSION_SEND_REQUEST]);
		expect((emitted[0]?.data as SessionSendRequest).input).toEqual({
			kind: "event",
			to: "*",
			text: "handoff text",
		});
	});

	test("a tool's context asks the same channel, where it used to make a nested call", async () => {
		const { host: pi, emitted } = host<SessionSendRequest>((request) =>
			request.respond({ ok: true, delivered: ["billing-core"], failed: [] }),
		);
		expect(await send(pi as never, toolCtx(), { kind: "event", to: "*", text: "#4 signed" })).toEqual({
			ok: true,
			delivered: ["billing-core"],
			failed: [],
		});
		expect(emitted.map((entry) => entry.channel)).toEqual([SESSION_SEND_REQUEST]);
	});

	test("carries the peers a partial fan-out could not reach, and one sentence for them", async () => {
		const { host: pi } = host<SessionSendRequest>((request) =>
			request.respond({
				ok: true,
				delivered: ["billing-core"],
				failed: [{ label: "billing-web", error: "EEXIST: file already exists" }],
			}),
		);
		expect(await send(pi as never, commandCtx(), { kind: "event", to: "*", text: "x" })).toEqual({
			ok: true,
			delivered: ["billing-core"],
			failed: [{ label: "billing-web", error: "EEXIST: file already exists" }],
		});
	});

	test("the not-delivered sentence sanitizes both halves, and is absent when nobody failed", () => {
		expect(notDeliveredLine([])).toBeUndefined();
		expect(notDeliveredLine([{ label: "billing\nweb", error: "EACCES\r\nrefused" }])).toBe(
			"Not delivered to billing web (EACCES refused).",
		);
	});

	test("reports a failed send as its sentence", async () => {
		const { host: pi } = host<SessionSendRequest>((request) =>
			request.respond({ ok: false, error: "no active session." }),
		);
		expect(await send(pi as never, commandCtx(), { kind: "handoff", to: "ghost", text: "x" })).toEqual({
			ok: false,
			error: "no active session.",
		});
	});

	test("says the bus is not loaded instead of waiting for a listener that is not there", async () => {
		const { host: pi, emitted } = host<SessionSendRequest>(undefined, { loaded: false });
		expect(await send(pi as never, commandCtx(), { kind: "event", to: "api-core", text: "x" })).toEqual({
			ok: false,
			error: "the session bus is not loaded",
		});
		expect(emitted).toEqual([]);
	});

	test("a claim that rejects is its own sentence, not a hang", async () => {
		const { host: pi } = host<SessionSendRequest>((request) =>
			request.respond(Promise.reject(new Error("session bus is not started."))),
		);
		expect(await send(pi as never, commandCtx(), { kind: "event", to: "api-core", text: "x" })).toEqual({
			ok: false,
			error: "session bus is not started.",
		});
	});
});

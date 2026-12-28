import { describe, expect, test } from "bun:test";
import { account, inbound, makeClient, makeDeps, memoryStateStore, updates } from "../../../fixtures/wechat-bridge.ts";
import { waitFor } from "../../../fixtures/process.ts";
import { type BridgeState, createBridge } from "../bridge.ts";
import { DEFAULT_CONFIG } from "../config.ts";
import type { WechatClient } from "../transport/client.ts";
import type { BotCredentials, UpdatesResponse, WechatState } from "../types.ts";

describe("bridge transport", () => {
	test("refuses to open without credentials", () => {
		const { client } = makeClient([]);
		const { deps } = makeDeps(client, { loadAccount: () => undefined });
		const bridge = createBridge(deps);
		expect(() => bridge.open()).toThrow("Not logged in");
	});

	test("refuses to open when another runtime holds the poller lock", () => {
		const { client } = makeClient([]);
		const { deps } = makeDeps(client, { acquireLock: () => false });
		const bridge = createBridge(deps);
		expect(() => bridge.open()).toThrow("Another Pi session");
	});

	test("reuses the running bridge instead of starting a second poller", () => {
		const { client } = makeClient([]);
		let built = 0;
		const { deps } = makeDeps(client, {
			createClient: () => {
				built += 1;
				return client;
			},
		});
		const bridge = createBridge(deps);
		bridge.open();
		bridge.open();
		expect(built).toBe(1);
		void bridge.close();
	});

	test("claims the owner on the first open", () => {
		const { client } = makeClient([]);
		const { deps, saved } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		expect(saved.at(-1)?.ownerId).toBe(account.ilinkUserId);
		void bridge.close();
	});

	test("starts empty state for a different account than the stored one", () => {
		// `state.json` outlives `credentials.json`: after a logout and a login as
		// another account, the old owner, cursor, and tokens must not be reused, or
		// the new account's own sender would be refused.
		const { client } = makeClient([]);
		const saved: WechatState[] = [];
		const { deps } = makeDeps(client, {
			store: memoryStateStore(
				() => ({
					cursor: "old-cursor",
					ownerId: "previous@im.wechat",
					owner: { lastSeen: 1, lastContextToken: "old" },
				}),
				saved,
			),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(saved.at(-1)).toEqual({ cursor: "", ownerId: account.ilinkUserId });
		expect(bridge.status().owner).toBe(account.ilinkUserId);
		void bridge.close();
	});

	test("keeps the stored state when the account id form changes", () => {
		// The same person reported with and without the suffix must not be treated as
		// a different account, or a re-login would drop the cursor and tokens.
		const stored = { cursor: "c", ownerId: "owner", owner: { lastSeen: 1 } };
		const { client } = makeClient([]);
		const saved: WechatState[] = [];
		const { deps } = makeDeps(client, {
			loadAccount: () => ({ ...account, ilinkUserId: "owner@im.wechat" }),
			store: memoryStateStore(() => structuredClone(stored), saved),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(saved).toEqual([]);
		// The stored owner is kept as written; only its id form was compared.
		expect(bridge.status().owner).toBe("owner");
		void bridge.close();
	});

	test("keeps the stored state for the same account", () => {
		const stored = { cursor: "c", ownerId: account.ilinkUserId, owner: { lastSeen: 1 } };
		const { client } = makeClient([]);
		const saved: WechatState[] = [];
		const { deps } = makeDeps(client, { store: memoryStateStore(() => structuredClone(stored), saved) });
		const bridge = createBridge(deps);
		bridge.open();
		// The cursor is the server's place in a matched account; resetting it would
		// replay or skip messages.
		expect(saved).toEqual([]);
		expect(bridge.status().owner).toBe(account.ilinkUserId);
		void bridge.close();
	});

	test("close releases the lock and reopens cleanly", async () => {
		const { client } = makeClient([]);
		const { deps, released } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await bridge.close();
		expect(released.count).toBe(1);
		expect(bridge.status().state).toBe("stopped");
		bridge.open();
		expect(bridge.status().state).toBe("running");
		await bridge.close();
	});

	test("shutdown is idempotent and can be followed by a clean open", async () => {
		const { client } = makeClient([]);
		const { deps } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await bridge.shutdown();
		await bridge.shutdown();
		expect(bridge.status().state).toBe("stopped");
		bridge.open();
		expect(bridge.status().state).toBe("running");
		await bridge.close();
	});

	test("closing withdraws a waiting prompt before the session is disposed", async () => {
		const { client, sent } = makeClient([updates([inbound("work")])]);
		const { deps, peers, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Proceed?" });
		await bridge.close();
		// A stopped bridge asks its peers nothing: the question is withdrawn while the
		// turn can still hear it, and the session is disposed after.
		expect(await answer).toEqual({ kind: "cancelled" });
		expect(sent.some((item) => item.text === "That question was withdrawn.")).toBe(true);
		expect(peers[0]?.disposed()).toBe(1);
	});

	test("reports the expiry and stops polling when the session expires", async () => {
		const { client } = makeClient([{ ret: 0, errcode: -14, msgs: [], buf: "" }]);
		const states: BridgeState[] = [];
		const { deps } = makeDeps(client, { onStateChange: (state) => states.push(state) });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().state === "expired");
		expect(states).toEqual(["running", "expired"]);
		expect(bridge.status().state).toBe("expired");
		await bridge.close();
	});

	test("clears the expired state when the bridge reopens", async () => {
		const { client } = makeClient([{ ret: 0, errcode: -14, msgs: [], buf: "" }]);
		const states: BridgeState[] = [];
		const { deps } = makeDeps(client, { onStateChange: (state) => states.push(state) });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().state === "expired");
		bridge.open();
		expect(bridge.status().state).toBe("running");
		expect(states).toEqual(["running", "expired", "running"]);
		await bridge.close();
	});

	test("clears the expired state when explicitly closed", async () => {
		const { client } = makeClient([{ ret: 0, errcode: -14, msgs: [], buf: "" }]);
		const states: BridgeState[] = [];
		const { deps } = makeDeps(client, { onStateChange: (state) => states.push(state) });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().state === "expired");
		await bridge.close();
		expect(states).toEqual(["running", "expired", "stopped"]);
		expect(bridge.status().state).toBe("stopped");
	});

	test("a reopen after an expiry releases the old worker's sessions", async () => {
		const { client } = makeClient([
			updates([inbound("hi")]),
			{ ret: 0, errcode: -14, msgs: [], buf: "" },
			updates([inbound("again")]),
		]);
		const { deps, peers } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => peers.length === 1 && (peers[0]?.prompts.length ?? 0) === 1);
		await waitFor(() => bridge.status().state === "expired");

		// The turn was still running when the token expired. Reopening replaces the
		// worker, so the old session must be disposed and the old loop must not wake.
		bridge.open();
		await waitFor(() => peers[0]?.disposed() === 1);
		expect(bridge.status().state).toBe("running");

		// The new connection serves the next message with a fresh session.
		await waitFor(() => peers.length === 2 && (peers[1]?.prompts.length ?? 0) === 1);
		expect(peers[1]?.prompts[0]?.text).toBe("again");
		await bridge.close();
	});

	test("resets per-connection counters on reopen", async () => {
		// The expiry path reopens without a close; that open must start a fresh
		// window, since the status documents the counters as "since the bridge opened".
		const { client } = makeClient([
			updates([inbound("hi", "stranger@im.wechat")]),
			{ ret: 0, errcode: -14, msgs: [], buf: "" },
		]);
		const { deps } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().refused === 1 && bridge.status().state === "expired");
		bridge.open();
		expect(bridge.status().refused).toBe(0);
		await bridge.close();
	});

	test("sets typing before a turn and cancels it when the turn stops", async () => {
		const { client, typing } = makeClient([updates([inbound("ping")])]);
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		await waitFor(() => typing.length >= 1);
		expect(typing[0]).toEqual({ ilinkUserId: account.ilinkUserId, typing: true });

		await bridge.stop();
		await waitFor(() => typing.some((call) => call.typing === false));
		expect(typing.at(-1)).toEqual({ ilinkUserId: account.ilinkUserId, typing: false });
		await bridge.close();
	});

	test("does not call sendTyping without a ticket", async () => {
		const { client, typing } = makeClient([updates([inbound("ping")])], { noTicket: true });
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		expect(typing).toEqual([]);
		await bridge.close();
	});

	test("answers in the peer's language", async () => {
		const { client, sent } = makeClient([updates([inbound("你好")])]);
		const { deps } = makeDeps(client, {}, { answers: [""] });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		// A turn with no text says so in the peer's language, not in English.
		expect(sent[0]?.text).toBe("这条处理完了，但没有文字输出。");
		await bridge.close();
	});

	test("keeps that language when the peer replies with a bare number", async () => {
		// "1" is language-neutral, so it must not be read as evidence of English and
		// switch every later notice for this peer.
		const { client, sent } = makeClient([updates([inbound("你好")]), updates([inbound("1")])]);
		const { deps } = makeDeps(client, {}, { answers: ["", ""] });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 2);
		expect(sent.map((item) => item.text)).toEqual(["这条处理完了，但没有文字输出。", "这条处理完了，但没有文字输出。"]);
		await bridge.close();
	});

	test("reports how much of a split reply went out when a chunk fails", async () => {
		const sent: string[] = [];
		const notifications: string[] = [];
		let calls = 0;
		const base = makeClient([updates([inbound("ping")])]);
		const client = {
			...base.client,
			sendMessage: async (_account: BotCredentials, args: { text: string }) => {
				calls += 1;
				if (calls === 2) throw new Error("socket hang up");
				sent.push(args.text);
				return { ret: 0 };
			},
		} as unknown as WechatClient;
		const { deps, peers } = makeDeps(
			client,
			{
				config: { ...DEFAULT_CONFIG, maxReplyChars: 16 },
				notify: (message) => notifications.push(message),
			},
			{ hold: true },
		);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => (peers[0]?.prompts.length ?? 0) === 1);

		peers[0]?.release("abcdefghijabcdefghij");
		await waitFor(() => notifications.length === 1);
		expect(sent).toEqual(["[1/2] abcdefghij"]);
		expect(notifications[0]).toContain("after 1 of 2 parts were sent");
		await bridge.close();
	});

	test("reports one rejected reply, forgets the token, and does not retry parts", async () => {
		const notifications: string[] = [];
		const base = makeClient([updates([inbound("q")])]);
		let sends = 0;
		const client = {
			...base.client,
			sendMessage: async () => {
				sends += 1;
				return { ret: -2, errmsg: "context token invalid" };
			},
		} as unknown as WechatClient;
		const saved: WechatState[] = [];
		const { deps } = makeDeps(
			client,
			{
				config: { ...DEFAULT_CONFIG, maxReplyChars: 16 },
				notify: (message) => notifications.push(message),
				// The token is stored under the un-suffixed form while the message comes
				// from the suffixed one, so forgetting it exercises the id normalization.
				loadAccount: () => ({ ...account, ilinkUserId: "owner" }),
				store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "old", lastSeen: 0 } }), saved),
			},
			{ answers: ["abcdefghijabcdefghij"] },
		);
		const bridge = createBridge(deps);
		bridge.open();

		await waitFor(() => notifications.length === 1);
		// The server's own words are in the notice; it is reported once, not per part.
		expect(notifications[0]).toContain("ret -2");
		expect(notifications[0]).toContain("context token invalid");
		expect(notifications[0]).toContain("after 0 of 2 parts");
		// The first part failed, so the second was never attempted.
		expect(sends).toBe(1);
		// A rejected token is forgotten; the next inbound message replaces it, and the
		// two id forms still share one entry.
		expect(saved.at(-1)?.owner?.lastContextToken).toBeUndefined();
		await bridge.close();
	});

	test("reports the configured poll hold and the status telemetry", async () => {
		const { client } = makeClient([updates([])]);
		const { deps } = makeDeps(client, {
			config: { ...DEFAULT_CONFIG, pollHoldMs: 5000 },
			now: () => 5000,
			loadLock: () => ({ pid: 7, at: 1000 }),
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().lastPollAt !== undefined);
		const status = bridge.status();
		expect(status.startedAt).toBe(5000);
		expect(status.lock).toEqual({ pid: 7, at: 1000 });
		expect(status.pollHoldMs).toBe(5000);
		await bridge.close();
	});

	test("passes a configured poll hold to the transport", async () => {
		const holds: Array<number | undefined> = [];
		const base = makeClient([]);
		const client = {
			...base.client,
			getUpdates: async (
				_account: BotCredentials,
				_cursor: string,
				signal?: AbortSignal,
				options?: { holdMs?: number },
			): Promise<UpdatesResponse> => {
				holds.push(options?.holdMs);
				await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
				throw new Error("aborted");
			},
		} as unknown as WechatClient;
		const { deps } = makeDeps(client, { config: { ...DEFAULT_CONFIG, pollHoldMs: 3000 } });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => holds.length >= 1);
		expect(holds[0]).toBe(3000);
		await bridge.close();
	});

	test("records a queued message's id and reply token when the hand-off runs", async () => {
		const message = { ...inbound("hi"), message_id: 7, context_token: "ctx-7" };
		const { client } = makeClient([updates([message], "c2")]);
		const snapshots: WechatState[] = [];
		const { deps, peers } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "" }), snapshots),
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => (peers[0]?.prompts.length ?? 0) === 1);
		const handedOff = snapshots.find((snapshot) => (snapshot.seen ?? []).some((entry) => entry.id === 7));
		expect(handedOff?.owner?.lastContextToken).toBe("ctx-7");
		await bridge.close();
	});

	test("records the last rejected poll", async () => {
		let first = true;
		const base = makeClient([]);
		const client = {
			...base.client,
			getUpdates: async (_account: BotCredentials, _cursor: string, signal?: AbortSignal): Promise<UpdatesResponse> => {
				if (first) {
					first = false;
					return { ret: -1, msgs: [], buf: "" };
				}
				await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
				throw new Error("aborted");
			},
		} as unknown as WechatClient;
		const { deps } = makeDeps(client, { pollTimeout: () => 10 });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().lastPollError !== undefined);
		expect(bridge.status().lastPollError).toContain("rejected ret -1");
		await bridge.close();
	});
});

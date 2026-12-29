import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "../../../fixtures/env.ts";
import {
	account,
	controllableClient,
	encrypt,
	inbound,
	inboundImage,
	makeClient,
	makeDeps,
	memoryStateStore,
	owner,
	updates,
} from "../../../fixtures/wechat-bridge.ts";
import { waitFor } from "../../../fixtures/process.ts";
import { createBridge } from "../bridge.ts";
import { DEFAULT_CONFIG } from "../config.ts";
import type { WechatClient } from "../transport/client.ts";

describe("bridge command", () => {
	test("answers /history from this session's own entries, in the peer's language", async () => {
		const { client, sent } = makeClient([updates([inbound("/history")])]);
		const { deps } = makeDeps(client, { readHistory: async (count, lang) => `${count} ${lang}\nYou: hi` });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		expect(sent[0]?.text).toBe("8 en\nYou: hi");
		await bridge.close();
	});

	test("runs an action and replies without injecting a turn", async () => {
		const calls: string[] = [];
		const { client, sent } = makeClient([updates([inbound("/hi a b")])]);
		const { deps, injected } = makeDeps(client, {
			slashCommands: [
				{
					name: "hi",
					summary: "s",
					run: async (ctx) => {
						calls.push(ctx.args);
						await ctx.reply("hello there");
					},
				},
			],
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		expect(calls).toEqual(["a b"]);
		expect(injected).toEqual([]);
		expect(sent[0]).toMatchObject({ to: owner, text: "hello there" });
		await bridge.close();
	});

	test("refuses a command from a non-owner sender before it runs", async () => {
		const calls: string[] = [];
		const peer = "friend@im.wechat";
		const { client, sent } = makeClient([updates([inbound("/new", peer)])]);
		const { deps, injected } = makeDeps(client, {
			slashCommands: [{ name: "new", summary: "s", run: () => void calls.push("ran") }],
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().refused === 1);
		expect(calls).toEqual([]);
		expect(injected).toEqual([]);
		expect(sent).toEqual([]);
		await bridge.close();
	});

	test("runs a command from the owner in either id form", async () => {
		// Admission normalizes the `@im.wechat` suffix, so a message that carries it
		// reaches an owner stored without it.
		const calls: string[] = [];
		const { client } = makeClient([updates([inbound("/new", "boss@im.wechat")])]);
		const { deps } = makeDeps(client, {
			slashCommands: [{ name: "new", summary: "s", run: () => void calls.push("ran") }],
			loadAccount: () => ({ ...account, ilinkUserId: "boss" }),
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => calls.length === 1);
		expect(calls).toEqual(["ran"]);
		expect(bridge.status().refused).toBe(0);
		await bridge.close();
	});

	test("passes an unknown slash command through as a normal turn", async () => {
		const { client } = makeClient([updates([inbound("/nope")])]);
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		expect(injected[0]).toBe("/nope");
		await bridge.close();
	});

	test("does not intercept a command carrying media", async () => {
		const mixed = inbound("look");
		mixed.item_list = [{ type: 1, text_item: { text: "/new" } }, ...(inboundImage().item_list ?? [])];
		const plain = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
		const { client } = makeClient([updates([mixed])], { media: { "https://cdn/i": encrypt(plain) } });
		const calls: string[] = [];
		const { deps, peers } = makeDeps(client, {
			slashCommands: [{ name: "new", summary: "s", run: () => void calls.push("ran") }],
		});
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => (peers[0]?.prompts.length ?? 0) === 1);
		expect(peers[0]?.prompts[0]).toMatchObject({ text: "/new" });
		expect(calls).toEqual([]);
		await bridge.close();
	});

	test("/status reports the dialog a blocked turn is waiting on", async () => {
		const { client, sent, deliver } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Proceed?" });
		deliver(inbound("/status"));
		// The command reached its handler instead of being parsed as an answer.
		await waitFor(() => sent.some((item) => item.text.includes("Proceed?")));
		expect(sent.some((item) => item.text.includes("didn't recognize"))).toBe(false);
		expect(bridge.channel().hasPending()).toBe(true);

		bridge.channel().cancel();
		expect(await answer).toEqual({ kind: "cancelled" });
		await bridge.close();
	});

	test("/stop stops a blocked turn instead of answering its dialog", async () => {
		const { client, sent, deliver } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Proceed?" });
		deliver(inbound("/stop"));
		await waitFor(() => sent.some((item) => item.text === "Stopped."));
		// The question went with the turn it was asked in: nothing is left to answer,
		// so `/status` no longer advertises it and the peer's next message is not its
		// reply. The stopped turn's own line is the only one the peer needs.
		expect(bridge.channel().hasPending()).toBe(false);
		expect(bridge.status().prompts).toEqual([]);
		expect(await answer).toEqual({ kind: "cancelled" });
		await bridge.close();
	});

	test("a turn that ends takes a dialog nobody answered with it", async () => {
		const { client } = controllableClient();
		const { deps, injected, peers } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Proceed?" });
		await waitFor(() => bridge.status().promptPending);
		// The turn ends while its question is still waiting — a failure, an abandonment,
		// or any abort — and the settle drops it just as a stop does.
		peers[0]?.release("done");
		await waitFor(() => !bridge.status().promptPending);
		expect(await answer).toEqual({ kind: "cancelled" });
		await bridge.close();
	});

	test("a plain number still answers the dialog", async () => {
		const { client, deliver } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "select", title: "Pick", options: ["A", "B"] });
		deliver(inbound("1"));
		expect(await answer).toEqual({ kind: "value", value: "A" });
		await bridge.close();
	});

	test("messages the owner using the stored reply token", async () => {
		const { client, sent } = makeClient([]);
		const { deps } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(await bridge.sendToOwner({ text: "hello" })).toEqual({ ok: true });
		expect(sent[0]).toEqual({ to: owner, text: "hello", contextToken: "ctx" });
		expect(bridge.status().lastSendError).toBeUndefined();
		await bridge.close();
	});

	test("sends to the account's own id with the stored reply token", async () => {
		const { client, sent } = makeClient([]);
		const { deps } = makeDeps(client, {
			// The owner id comes from the login response; the token was recorded from
			// a `from_user_id` that carries the suffix. One conversation, one record.
			loadAccount: () => ({ ...account, ilinkUserId: "boss" }),
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(await bridge.sendToOwner({ text: "hello" })).toEqual({ ok: true });
		expect(sent[0]).toMatchObject({ to: "boss", contextToken: "ctx" });
		await bridge.close();
	});

	test("falls back to the stored token for an inbound message without one", async () => {
		// The sender form differs from the stored key on purpose: the fallback must
		// find the token recorded under the other form.
		const message = { ...inbound("ping", "owner"), context_token: undefined };
		const { client, sent } = makeClient([updates([message])]);
		const { deps, peers } = makeDeps(
			client,
			{
				loadAccount: () => ({ ...account, ilinkUserId: "owner" }),
				store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "old", lastSeen: 0 } })),
			},
			{ hold: true },
		);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => peers.length === 1 && peers[0].prompts.length === 1);
		peers[0]?.release("pong");
		await waitFor(() => sent.length === 1);
		expect(sent[0]).toMatchObject({ to: "owner", text: "pong", contextToken: "old" });
		await bridge.close();
	});

	test("fails when the bridge is not started", async () => {
		const { client } = makeClient([]);
		const { deps } = makeDeps(client);
		const bridge = createBridge(deps);
		expect(await bridge.sendToOwner({ text: "hello" })).toEqual({ ok: false, error: "WeChat bridge is not started." });
	});

	test("refuses to repeat the answer of the turn in flight", async () => {
		const { client, sent } = makeClient([updates([inbound("hi")])]);
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		// The owner is mid-turn; a tool send now would deliver the answer twice.
		expect(await bridge.sendToOwner({ text: "hi back" })).toEqual({
			ok: false,
			error: "The bridge replies to this turn automatically; do not repeat it.",
		});
		expect(sent).toEqual([]);
		await bridge.close();
	});

	test("sends one image to the owner as a picture", async () => {
		const { client, sentImages } = controllableClient();
		const { deps } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();

		const path = join(tempDir("wechat-bridge-image-"), "plot.png");
		writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
		expect(await bridge.sendToOwner({ image: path })).toEqual({ ok: true });
		// An image item carries the padded size and the key, and no file name.
		expect(sentImages[0]).toMatchObject({ to: owner, contextToken: "ctx" });
		expect(sentImages[0]?.midSize).toBeGreaterThan(0);
		await bridge.close();
	});

	test("sends an image while the owner's turn runs, though text is refused", async () => {
		const { client, sentImages } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const path = join(tempDir("wechat-bridge-image-"), "plot.png");
		writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
		// The bridge cannot produce an image, so an image cannot duplicate the answer.
		expect(await bridge.sendToOwner({ image: path })).toEqual({ ok: true });
		expect(sentImages).toHaveLength(1);
		expect(await bridge.sendToOwner({ text: "hi back" })).toMatchObject({ ok: false });
		await bridge.close();
	});

	test("reports an image the owner cannot receive, once", async () => {
		const notifications: string[] = [];
		const { client } = controllableClient();
		const failing = {
			...client,
			sendImageMessage: async () => {
				throw new Error("network down");
			},
		} as unknown as WechatClient;
		const { deps } = makeDeps(failing, {
			notify: (message) => notifications.push(message),
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();

		const path = join(tempDir("wechat-bridge-image-"), "plot.png");
		writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
		const result = await bridge.sendToOwner({ image: path });
		expect(result.ok).toBe(false);
		expect(notifications.filter((message) => message.includes("image delivery failed"))).toHaveLength(1);
		await bridge.close();
	});

	test("refuses a duplicate text while the chat's own turn runs", async () => {
		const { client } = makeClient([updates([inbound("hi")])]);
		const { deps, injected } = makeDeps(
			client,
			{ store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })) },
			{ hold: true },
		);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		// One conversation: the bridge's own stream is already the answer to that turn.
		expect(await bridge.sendToOwner({ text: "note to self" })).toEqual({
			ok: false,
			error: "The bridge replies to this turn automatically; do not repeat it.",
		});
		await bridge.close();
	});

	test("reports a rejected send instead of claiming delivery", async () => {
		const base = makeClient([]);
		const client = {
			...base.client,
			sendMessage: async () => ({ ret: -2, errmsg: "context token invalid" }),
		} as unknown as WechatClient;
		const { deps } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		const result = await bridge.sendToOwner({ text: "hello" });
		expect(result).toEqual({ ok: false, error: "Weixin rejected the message (ret -2: context token invalid)." });
		expect(bridge.status().lastSendError).toContain("rejected");
		await bridge.close();
	});

	test("reports the errcode when ret is zero", async () => {
		const base = makeClient([]);
		const client = {
			...base.client,
			sendMessage: async () => ({ ret: 0, errcode: -2, errmsg: "context token invalid" }),
		} as unknown as WechatClient;
		const { deps } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		// Reporting `ret 0` would hide the actual reason.
		expect(await bridge.sendToOwner({ text: "hello" })).toEqual({
			ok: false,
			error: "Weixin rejected the message (ret -2: context token invalid).",
		});
		await bridge.close();
	});

	test("flattens Markdown and numbers split parts", async () => {
		const { client, sent } = makeClient([]);
		const { deps } = makeDeps(client, {
			config: { ...DEFAULT_CONFIG, maxReplyChars: 16 },
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(await bridge.sendToOwner({ text: "**abcdefghijabcdefghij**" })).toEqual({ ok: true });
		expect(sent.map((message) => message.text)).toEqual(["[1/2] abcdefghij", "[2/2] abcdefghij"]);
		await bridge.close();
	});

	test("reports a message that formats down to nothing", async () => {
		const { client, sent } = makeClient([]);
		const { deps } = makeDeps(client, {
			store: memoryStateStore(() => ({ cursor: "", owner: { lastContextToken: "ctx", lastSeen: 0 } })),
		});
		const bridge = createBridge(deps);
		bridge.open();
		expect(await bridge.sendToOwner({ text: "**" })).toEqual({ ok: false, error: "Nothing to send after formatting." });
		expect(sent).toEqual([]);
		await bridge.close();
	});
});

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "../../../../../test/helpers/env.ts";
import {
	controllableClient,
	encrypt,
	inbound,
	inboundFile,
	inboundImage,
	inboundImageWithKey,
	inboundWithId,
	makeClient,
	makeDeps,
	owner,
	updates,
} from "../../../../../test/helpers/fixtures/wechat-bridge.ts";
import { settle, waitFor } from "../../../../../test/helpers/process.ts";
import { createBridge, isAccountOwner, isInboundMessage } from "../bridge.ts";
import { DEFAULT_CONFIG } from "../config.ts";
import type { WechatClient } from "../transport/client.ts";
import type { WechatState } from "../types.ts";

describe("bridge turn", () => {
	test("accepts the account's owner and nobody else", () => {
		expect(isAccountOwner("owner", "owner")).toBe(true);
		expect(isAccountOwner("stranger", "owner")).toBe(false);
		expect(isAccountOwner("anything", undefined)).toBe(false);
	});

	test("accepts either id form after normalizing case and the suffix", () => {
		// The control screen shows the label without the suffix, and the stored
		// account carries it, so both forms have to match the same person.
		expect(isAccountOwner("alice@im.wechat", "alice")).toBe(true);
		expect(isAccountOwner("alice", "alice@im.wechat")).toBe(true);
		expect(isAccountOwner(" ALICE@im.wechat ", "alice")).toBe(true);
		expect(isAccountOwner("alice@im.wechat", "alicia")).toBe(false);
	});

	test("rejects the bot echo and a message without a sender", () => {
		expect(isInboundMessage({ from_user_id: "u", message_type: 1 })).toBe(true);
		expect(isInboundMessage({ from_user_id: "u", message_type: 2 })).toBe(false);
		expect(isInboundMessage({ message_type: 1 })).toBe(false);
	});

	test("answers an inbound message through this session's turn", async () => {
		const { client, sent } = makeClient([updates([inbound("ping")])]);
		const { deps, peers } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => peers.length === 1 && peers[0].prompts.length === 1);
		expect(peers[0]?.prompts[0]?.text).toBe("ping");
		expect(bridge.status().turn?.sessionAgeMs).toBe(0);

		peers[0]?.release("pong");
		await waitFor(() => sent.length === 1);
		expect(sent[0]).toEqual({ to: owner, text: "pong", contextToken: "ctx" });
		await bridge.close();
	});

	test("refuses and names a non-owner sender once", async () => {
		const notifications: string[] = [];
		const { client } = makeClient([
			updates([inbound("hi", "stranger@im.wechat"), inbound("again", "stranger@im.wechat")]),
		]);
		const { deps, injected } = makeDeps(client, { notify: (message) => notifications.push(message) });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => bridge.status().refused === 2);
		expect(injected).toEqual([]);
		const named = notifications.filter((message) => message.includes("refused a message from stranger"));
		expect(named).toHaveLength(1);
		expect(named[0]).toContain("only the account's owner is answered");
		await bridge.close();
	});

	test("refuses a turn beyond the hourly cap", async () => {
		const { client, sent } = makeClient([updates([inbound("one"), inbound("two")])]);
		const { deps } = makeDeps(client, { config: { ...DEFAULT_CONFIG, maxTurnsPerHour: 1 } }, { answers: ["pong"] });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 2);
		expect(sent.some((message) => message.text === "pong")).toBe(true);
		const limits = sent.filter((message) => message.text.includes("message limit"));
		expect(limits).toHaveLength(1);
		await bridge.close();
	});

	test("caps a burst of media messages by reserving slots before the download", async () => {
		const images = Array.from({ length: 10 }, () => inboundImage());
		const { client, sent } = makeClient([updates(images)], {
			media: Object.fromEntries(images.map(() => ["https://cdn/i", encrypt(Buffer.from([0x89, 0x50, 0x4e, 0x47]))])),
		});
		const { deps, peers } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => peers.length === 1 && (peers[0]?.prompts.length ?? 0) === 1);

		// The burst is bounded by the cap, not by the batch size; the rest get one line.
		await waitFor(() => bridge.status().queued >= 7);
		await waitFor(() => sent.length === 1);
		expect(bridge.status().queued).toBeLessThanOrEqual(8);
		expect(sent[0]?.text).toBe("Too many messages queued — please wait a moment.");
		await settle();
		expect(sent).toHaveLength(1);
		await bridge.close();
	});

	test("answers a replayed message id once", async () => {
		const { client } = makeClient([updates([inboundWithId("hi", 42), inboundWithId("hi", 42)])]);
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		await settle();
		expect(injected).toHaveLength(1);
		await bridge.close();
	});

	test("remembers a handled message id across a reopen", async () => {
		const first = makeClient([updates([inboundWithId("hi", 7)])]);
		const saved: WechatState[] = [];
		const { deps, injected } = makeDeps(
			first.client,
			{ saveState: (state) => saved.push(structuredClone(state)) },
			{ hold: true },
		);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		await bridge.close();

		const second = makeClient([updates([inboundWithId("hi", 7)])]);
		const reopened = makeDeps(
			second.client,
			{ loadState: () => structuredClone(saved.at(-1) as WechatState) },
			{ hold: true },
		);
		const bridge2 = createBridge(reopened.deps);
		bridge2.open();
		await settle();
		await settle();
		// The replay died on the persisted id, so no turn was opened.
		expect(reopened.injected).toEqual([]);
		await bridge2.close();
	});

	test("truncates an oversized message and marks it", async () => {
		const long = "x".repeat(1200);
		const { client } = makeClient([updates([inbound(long)])]);
		const notifications: string[] = [];
		const { deps, injected } = makeDeps(
			client,
			{
				config: { ...DEFAULT_CONFIG, maxInboundChars: 1000 },
				notify: (message) => notifications.push(message),
			},
			{ hold: true },
		);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		expect(injected[0]).toContain("[WeChat message truncated: showing 1000 of 1200 characters]");
		expect(injected[0]?.startsWith("x".repeat(1000))).toBe(true);
		expect(notifications.some((message) => message.includes("truncated to 1000 characters"))).toBe(true);
		await bridge.close();
	});

	test("downloads, decrypts, and injects an image as content", async () => {
		const plain = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
		const { client } = makeClient([updates([inboundImage()])], { media: { "https://cdn/i": encrypt(plain) } });
		const { deps, peers } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => (peers[0]?.prompts.length ?? 0) === 1);
		expect(peers[0]?.prompts[0]).toEqual({
			text: "",
			images: [{ type: "image", data: plain.toString("base64"), mimeType: "image/png" }],
		});
		await bridge.close();
	});

	test("saves an inbound file and references its path with its size and type", async () => {
		const plain = Buffer.from("file contents");
		const mediaDir = tempDir("wechat-files-");
		const { client } = makeClient([updates([inboundFile()])], { media: { "https://cdn/f": encrypt(plain) } });
		const { deps, injected } = makeDeps(client, { mediaDir: () => mediaDir });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		const prefix = "[WeChat file: notes.txt, 13 B, text/plain, saved to ";
		expect(injected[0]?.startsWith(prefix)).toBe(true);
		const path = (injected[0] ?? "").slice(prefix.length).replace(/\]$/, "");
		expect(existsSync(path)).toBe(true);
		expect(readFileSync(path)).toEqual(plain);
		await bridge.close();
	});

	test("keeps the text turn when media decryption fails", async () => {
		const bad = inbound("look");
		bad.item_list = [...(bad.item_list ?? []), ...(inboundImageWithKey(owner, "0".repeat(32)).item_list ?? [])];
		const { client } = makeClient([updates([bad])], { media: { "https://cdn/i": new Uint8Array([1, 2, 3]) } });
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		// The model is told the image was skipped instead of assuming it saw it.
		expect(injected[0]).toBe("look\n[WeChat media skipped: 1]");
		await waitFor(() => bridge.status().mediaDropped === 1);
		await bridge.close();
	});

	test("drops media over the size cap", async () => {
		const big = inbound("big");
		big.item_list = [...(big.item_list ?? []), ...(inboundImage().item_list ?? [])];
		const { client } = makeClient([updates([big])], { media: { "https://cdn/i": new Uint8Array(10) } });
		const { deps, injected } = makeDeps(client, { config: { ...DEFAULT_CONFIG, maxMediaBytes: 4 } });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);
		expect(injected[0]).toBe("big\n[WeChat media skipped: 1]");
		await waitFor(() => bridge.status().mediaDropped === 1);
		await bridge.close();
	});

	test("answers a peer whose only attachment could not be read", async () => {
		const { client, sent } = makeClient([updates([inboundImage()])]);
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		expect(sent[0]?.text).toBe("Couldn't open 1 attachment(s) — please resend or describe it.");
		// Nothing readable means no turn: the model is not asked about a photo it
		// never received.
		expect(injected).toEqual([]);
		await bridge.close();
	});

	test("opens the reply with the media notice", async () => {
		const mixed = inbound("look");
		mixed.item_list = [...(mixed.item_list ?? []), ...(inboundImage().item_list ?? [])];
		const { client, sent } = makeClient([updates([mixed])]);
		const { deps, peers } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => (peers[0]?.prompts.length ?? 0) === 1);

		peers[0]?.release("it is a cat");
		await waitFor(() => sent.length === 1);
		// One bubble: the failed attachment rides on the answer.
		expect(sent[0]?.text).toBe("Couldn't open 1 attachment(s) — please resend or describe it.\n\nit is a cat");
		await bridge.close();
	});

	test("answers a voice note the server gave no transcript for", async () => {
		const voice = inbound("");
		voice.item_list = [{ type: 3, voice_item: { media: { full_url: "https://cdn/v" } } }];
		const { client, sent } = makeClient([updates([voice])]);
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		expect(sent[0]?.text).toContain("Voice without a transcript and video aren't supported");
		expect(injected).toEqual([]);
		await bridge.close();
	});

	test("answers a video with a notice instead of silence", async () => {
		const video = inbound("");
		video.item_list = [{ type: 5, video_item: { media: { full_url: "https://cdn/v" } } }];
		const { client, sent } = makeClient([updates([video])]);
		const { deps, injected } = makeDeps(client);
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => sent.length === 1);
		expect(sent[0]?.text).toContain("aren't supported");
		expect(injected).toEqual([]);
		await bridge.close();
	});

	test("sends a dialog to WeChat and consumes the reply as an answer", async () => {
		const { client, sent, deliver } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "select", title: "Pick", options: ["A", "B"] });
		await waitFor(() => sent.length >= 1 && bridge.status().promptPending);
		expect(sent[0]?.text).toContain("Pick");

		deliver(inbound("2"));
		expect(await answer).toEqual({ kind: "value", value: "B" });
		// The reply answered the prompt instead of starting a new turn.
		expect(injected.length).toBe(1);
		await bridge.close();
	});

	test("uploads and sends a file through the channel", async () => {
		const { client, sentFiles } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const path = join(tempDir("wechat-bridge-file-"), "plan.md");
		writeFileSync(path, "plan");
		expect(await bridge.channel().postFile(path, "plan.md")).toBe(true);
		expect(sentFiles[0]).toMatchObject({ to: owner, fileName: "plan.md", len: "4" });
		await bridge.close();
	});

	test("reports a failed message preface once instead of dropping it", async () => {
		const notifications: string[] = [];
		const base = makeClient([updates([inbound("q")])]);
		const client = {
			...base.client,
			sendMessage: async () => ({ ret: -1 }),
		} as unknown as WechatClient;
		const { deps, injected } = makeDeps(client, { notify: (message) => notifications.push(message) }, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		// A dialog preface (or the plan digest) that cannot be sent must not look like
		// a preface that never existed: the peer would be left with only the choices.
		await bridge.channel().post("plan digest");
		await bridge.channel().post("second try");
		const failures = notifications.filter((message) => message.includes("message delivery failed"));
		expect(failures).toHaveLength(1);
		await bridge.close();
	});

	test("reports a failed file preface on the terminal", async () => {
		const notifications: string[] = [];
		// `makeClient` has no upload endpoint, so the CDN upload fails like a real one.
		const { client } = makeClient([updates([inbound("q")])]);
		const { deps, injected } = makeDeps(client, { notify: (message) => notifications.push(message) }, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const path = join(tempDir("wechat-bridge-file-"), "plan.md");
		writeFileSync(path, "plan");
		expect(await bridge.channel().postFile(path, "plan.md")).toBe(false);
		expect(notifications.some((message) => message.includes("file delivery failed for plan.md"))).toBe(true);
		await bridge.close();
	});

	test("reports the waiting prompt for the control screen", async () => {
		const { client } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "select", title: "Pick", options: ["A"] });
		expect(bridge.status().prompts[0]).toMatchObject({ peer: owner, kind: "select", title: "Pick" });
		bridge.channel().cancel();
		expect(await answer).toEqual({ kind: "cancelled" });
		expect(bridge.status().prompts[0]).toBeUndefined();
		await bridge.close();
	});

	test("resolves a pending prompt as cancelled when the bridge closes", async () => {
		const { client, sent } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Sure?" });
		await waitFor(() => sent.length >= 1 && bridge.status().promptPending);
		await bridge.close();
		expect(await answer).toEqual({ kind: "cancelled" });
	});

	test("a stopped turn's question is not the answer to the message after it", async () => {
		const { client, deliver } = controllableClient();
		const { deps, injected } = makeDeps(client, {}, { hold: true });
		const bridge = createBridge(deps);
		bridge.open();
		await waitFor(() => injected.length === 1);

		const answer = bridge.channel().request({ kind: "confirm", title: "Proceed?" });
		// The stop and the next message arrive in one poll: the question goes with the
		// turn that asked it, so the message beside it starts a turn of its own.
		deliver([inbound("/stop"), inbound("carry on")]);
		await waitFor(() => injected.length === 2);
		expect(injected[1]).toBe("carry on");
		expect(bridge.status().prompts).toEqual([]);
		expect(await answer).toEqual({ kind: "cancelled" });
		await bridge.close();
	});
});

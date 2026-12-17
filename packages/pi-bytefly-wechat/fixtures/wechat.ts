/**
 * Fixture for the wechat extension suite.
 *
 * The bridge talks to Weixin through a `WechatClient`, and the extension builds
 * that client through its factory `deps`. These doubles let a test drive the
 * real poll loop — inject a message, answer it, wait for the reply — with no
 * network and no real timer: a scripted `getUpdates` queue answers the first
 * polls, and the last one parks until the loop is aborted.
 *
 * Value-only: every recorder and queue is created per call.
 */

import type { Bridge, BridgeStatus } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/bridge.ts";

import { mkdirSync, writeFileSync } from "node:fs";
import { type FakeCtxOptions, fakeCtx } from "../../../test/helpers/context.ts";
import { createFakePi, emit } from "../../../test/helpers/fakes.ts";
import { waitFor } from "../../../test/helpers/process.ts";
import wechat from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/index.ts";
import { join } from "node:path";
import type {
	WechatClient,
	WechatClientOptions,
} from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/transport/client.ts";
import type { WechatInteractionChannel } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/dialog/interaction.ts";
import type { ChatTurn } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/host/chat.ts";
import type {
	BotCredentials,
	UpdatesResponse,
	WeixinMessage,
} from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/types.ts";
import type { CommandDeps, StartOutcome } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/commands/commands.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/config.ts";
import { updates as bridgeUpdates } from "./wechat-bridge.ts";

/** A stored account, as the login flow would have saved it. */
export const ACCOUNT: BotCredentials = {
	botToken: "token",
	ilinkUserId: "owner@im.wechat",
	ilinkBotId: "bot",
	baseUrl: "https://ilink.test",
	botAgent: "pi-wechat",
	createdAt: 0,
};

/** A text message from a peer. */
export function inboundText(text: string, from = ACCOUNT.ilinkUserId): WeixinMessage {
	return {
		from_user_id: from,
		message_type: 1,
		context_token: "ctx",
		item_list: [{ type: 1, text_item: { text } }],
	};
}

/** One long-poll response carrying `msgs`. */
export function updates(msgs: WeixinMessage[] = [], buf = "cursor-1"): UpdatesResponse {
	return bridgeUpdates(msgs, buf);
}

/** What the bridge sends back, in order. */
interface SentMessage {
	to: string;
	text: string;
	contextToken?: string;
}

interface FakeWechatClient {
	/** Pass as the extension's `createClient` dep. */
	createClient: (options: WechatClientOptions) => WechatClient;
	/** Pass as the extension's `sleep` dep: parks the loop until it aborts. */
	sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
	/** How many clients the extension built; one open bridge means one. */
	clients: () => number;
	/** The base URL of each client the extension built, in order. */
	baseUrls: () => string[];
	/** Every `sendMessage`, in order. */
	sent: SentMessage[];
	/** How many polls actually reached the transport. */
	polls: () => number;
	/** How many parked polls were aborted, so a closed loop is observable. */
	aborts: () => number;
}

/**
 * A `WechatClient` double. Each `started` response in `script` is returned by
 * the next poll; after the script runs out the poll parks until the loop is
 * aborted, so a test never spins and never touches a timer. `getConfig`
 * answers without a typing ticket, which keeps the typing indicator out of the
 * way.
 */
export function fakeWechatClient(script: UpdatesResponse[] = []): FakeWechatClient {
	const queue = [...script];
	const sent: SentMessage[] = [];
	let clients = 0;
	const baseUrls: string[] = [];
	let polls = 0;
	let aborts = 0;

	const client: Partial<WechatClient> = {
		async getUpdates(_account: BotCredentials, _cursor: string, signal?: AbortSignal): Promise<UpdatesResponse> {
			if (signal?.aborted) throw new Error("aborted");
			polls += 1;
			const next = queue.shift();
			if (next) return next;
			// Park like a long poll, so a test observes the loop closing instead of a spin.
			await new Promise<void>((resolve) => {
				if (!signal) return resolve();
				signal.addEventListener(
					"abort",
					() => {
						aborts += 1;
						resolve();
					},
					{ once: true },
				);
			});
			throw new Error("aborted");
		},
		async sendMessage(
			_account: BotCredentials,
			args: { to: string; text: string; contextToken?: string },
		): Promise<{ ret: number }> {
			sent.push({ to: args.to, text: args.text, contextToken: args.contextToken });
			return { ret: 0 };
		},
		async getConfig(): Promise<{ ret: number }> {
			return { ret: 0 };
		},
	};

	return {
		createClient: (_options: WechatClientOptions) => {
			clients += 1;
			baseUrls.push(_options.baseUrl ?? "");
			return client as WechatClient;
		},
		sleep: async (_ms: number, signal?: AbortSignal) => {
			if (!signal) return;
			await aborted(signal);
			throw new Error("aborted");
		},
		clients: () => clients,
		baseUrls: () => baseUrls,
		sent,
		polls: () => polls,
		aborts: () => aborts,
	};
}

/** Write a stored account the way a confirmed `/wechat login` writes it: one account. */
export function writeAccount(dir: string, account: BotCredentials = ACCOUNT): BotCredentials {
	const wechat = join(dir, "wechat");
	mkdirSync(wechat, { recursive: true });
	writeFileSync(join(wechat, "credentials.json"), `${JSON.stringify({ account }, null, 2)}\n`, "utf-8");
	return account;
}

/** Resolve when `signal` aborts; resolve at once when there is none. */
function aborted(signal: AbortSignal | undefined): Promise<void> {
	if (!signal) return Promise.resolve();
	if (signal.aborted) return Promise.resolve();
	return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
}

/**
 * A chat-turn double for the extension's lifecycle tests: it answers every
 * prompt with one scripted line, so the bridge's reply path runs end to end
 * without loading extensions or calling a model.
 */
function fakeChatTurn(answer: string | (() => string)): {
	openChat: (peer: string, options: { channel: WechatInteractionChannel }) => Promise<ChatTurn>;
	prompts: string[];
	disposed: () => number;
} {
	const prompts: string[] = [];
	let disposals = 0;
	let last = "";
	const session = {
		async prompt(text: string): Promise<void> {
			prompts.push(text);
			last = typeof answer === "function" ? answer() : answer;
		},
		getLastAssistantText: () => last,
		subscribe: () => () => {},
		async abort(): Promise<void> {},
		dispose(): void {
			disposals += 1;
		},
	};
	return {
		openChat: async () => {
			return { session, dispose: () => session.dispose() } as unknown as ChatTurn;
		},
		prompts,
		disposed: () => disposals,
	};
}

/** A bridge status with nothing wrong, which is what a status case varies one field of. */
export function bridgeStatus(overrides: Partial<BridgeStatus> = {}): BridgeStatus {
	return {
		state: "stopped",
		turnsRunning: false,
		queued: 0,
		turn: { status: "idle", queued: 0 },
		refused: 0,
		refusedPeers: [],
		mediaDropped: 0,
		promptPending: false,
		prompts: [],
		...overrides,
	};
}

/** What a `/wechat` command case reads back, so a call sequence is asserted in order. */
interface CommandHarness {
	deps: CommandDeps;
	saved: BotCredentials[];
	opens: () => number;
	/** Bridge lifecycle calls in order, so a restart is asserted as one sequence. */
	events: string[];
	/** How many times `bridge.stop` was asked, for the turn-stop cases. */
	stops: string[];
	logouts: () => number;
}

/**
 * The `/wechat` command's own seams: a bridge double that records what it was
 * asked and can be absent, a start and a stop, and a stored account.
 */
export function commandHarness(
	options: {
		open?: () => void;
		status?: BridgeStatus;
		bridge?: boolean;
		/** Whether the turn stop found something to stop; defaults to yes. */
		stop?: boolean;
		/** How many queued messages that stop takes with it. */
		dropped?: number;
		start?: StartOutcome;
		startError?: string;
		account?: BotCredentials;
	} = {},
): CommandHarness {
	const saved: BotCredentials[] = [];
	const events: string[] = [];
	const stops: string[] = [];
	let logouts = 0;
	const status = options.status ?? bridgeStatus();
	const bridge = {
		open: () => {
			events.push("open");
			options.open?.();
		},
		close: async () => {
			events.push("close");
		},
		status: () => status,
		stop: () => {
			stops.push("stop");
			return { stopped: options.stop ?? true, dropped: options.dropped ?? 0 };
		},
	} as unknown as Bridge;
	const exists = options.bridge ?? true;
	return {
		deps: {
			getBridge: () => (exists ? bridge : undefined),
			startBridge: async () => {
				events.push("start");
				if (options.startError) throw new Error(options.startError);
				return options.start ?? "started";
			},
			stopBridge: async () => {
				events.push("stop");
				return options.stop ?? true;
			},
			loadConfig: () => DEFAULT_CONFIG,
			createLoginClient: () => {
				throw new Error("login client is not used by these commands");
			},
			saveAccount: (value) => saved.push(value),
			storedAccount: () => options.account,
			readHistory: async () => "",
			logout: () => {
				logouts += 1;
			},
			now: () => 0,
		},
		saved,
		opens: () => events.filter((event) => event === "open").length,
		events,
		stops,
		logouts: () => logouts,
	};
}

/**
 * The wechat extension over its own seams: a context, a scripted transport, and a
 * turn runner, with no bridge opened yet.
 *
 * `loadBridge` is the one seam a case holds: it defers the extension's own module
 * graph, so a case can act while a hand start is still building.
 */
export function wechatExtension(
	dir: string,
	options: FakeCtxOptions & {
		script?: Parameters<typeof fakeWechatClient>[0];
		answer?: string;
		loadBridge?: () => Promise<typeof import("@gavin-hu/pi-bytefly-wechat/extensions/wechat/bridge.ts")>;
	} = {},
) {
	const fake = createFakePi();
	const client = fakeWechatClient(options.script ?? [updates()]);
	const peers = fakeChatTurn(options.answer ?? "hi from pi");
	wechat(fake.pi, {
		createClient: client.createClient,
		sleep: client.sleep,
		openChat: peers.openChat,
		loadBridge: options.loadBridge,
	});
	const result = fakeCtx({ mode: "rpc", cwd: dir, ...options });
	return { fake, client, peers, ...result };
}

/** Open the bridge by hand, as `/wechat start` does, and wait for its poller. */
export async function startWechat(dir: string, options: Parameters<typeof wechatExtension>[1] = {}) {
	const opened = wechatExtension(dir, options);
	await emit(opened.fake.pi, "session_start", { type: "session_start" }, opened.ctx);
	await opened.fake.commands.get("wechat").handler("start", opened.ctx);
	await waitFor(() => opened.client.clients() > 0);
	return opened;
}

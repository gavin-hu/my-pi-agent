/**
 * The extension runtime: the one owner of WeChat's session lifecycle.
 *
 * It builds the bridge lazily from the session's binding, handles `/wechat start`,
 * stop, logout, and the deferred session start, and keeps the account's one poller
 * and media sweep following the session branch. Every lifecycle transition shares
 * one generation counter and one teardown seam here, so the command layer and the
 * host event handlers cannot leave a second poller or a released lock behind.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { isPidAlive } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { StartHandle, Teardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import type { Bridge, BridgeState } from "./bridge.ts";
import type { StartOutcome } from "./commands/commands.ts";
import { loadWechatConfig, type WechatConfig } from "./config.ts";
import { accountKey, clearCredentials, storedAccount, wechatDir } from "./state/credentials.ts";
import { loadBinding, persistBinding, type WechatBinding } from "./state/binding.ts";
import type { MediaSweep } from "./state/media-sweep.ts";
import type { WechatClient, WechatClientOptions } from "./transport/client.ts";
import type { WechatInteractionChannel } from "./dialog/interaction.ts";
import type { ChatTurn, HostEventName } from "./host/chat.ts";

/** Test seams: production uses the fetched HTTP transport, the real timers, and real sessions. */
export interface WechatDeps {
	/** Build the iLink client; overridden in tests so no request leaves the process. */
	createClient?: (options: WechatClientOptions) => WechatClient;
	/** Injected sleep; overridden in tests so the poll loop never waits on a real timer. */
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
	/**
	 * Build the chat's session. Overridden in tests, which must not start a turn in
	 * the host; production answers the chat in this session.
	 */
	openChat?: (peer: string, options: { channel: WechatInteractionChannel }) => Promise<ChatTurn>;
	/** The bridge module; overridden in tests so a load can be counted. */
	loadBridge?: () => Promise<typeof import("./bridge.ts")>;
}

export interface RuntimeHost {
	pi: ExtensionAPI;
	deps: WechatDeps;
	/** Publish a connection-state change to the host UI (for the status chip). */
	onStateChange?: (state: BridgeState, ui: ExtensionContext["ui"] | undefined) => void;
}

export interface WechatRuntime {
	/** The current session context, set by `session_start`/`session_tree`. */
	context(): ExtensionContext | undefined;
	setContext(ctx: ExtensionContext): void;
	/** Register the session's start with the host seam; the handler returns before it settles. */
	startDeferred(ctx: ExtensionContext): void;
	/** Wait for a start this runtime already began (a command or tool joining it). */
	settle(): Promise<void>;
	/** The live bridge handle, if this runtime built one. */
	bridge(): Bridge | undefined;
	/** Start the bridge by hand on this session, and bind the branch. */
	startBridge(ctx: ExtensionContext): Promise<StartOutcome>;
	/** Stop the bridge by hand and record the stop on the branch. */
	stopBridge(): Promise<boolean>;
	/** Stop the bridge and clear the stored account and binding. */
	logout(): Promise<void>;
	/** Build the login client from the stored config. */
	createLoginClient(cwd: string): Promise<WechatClient>;
	/** Read this conversation's recent messages for `/wechat history`. */
	readHistory(count: number): Promise<string>;
	/** End the session: abort an in-flight start, close behind the deadline, and drop handles. */
	shutdown(notify: (line: string) => void): void;
}

/**
 * The host UI context as the mutable record the chat's turn marker is written on. The
 * cast names the guarantee: an `ExtensionUIContext` is a class instance whose members a
 * marker can sit beside, which is how a remote turn is announced to `askHuman`.
 */
function uiOf(ctx: ExtensionContext): Record<string, unknown> {
	return ctx.ui as unknown as Record<string, unknown>;
}

/**
 * Relay one host event to the chat session, by name: `pi.on` is typed per event, so
 * one narrow wrapper keeps the adapter free of the host's event shapes.
 */
function subscribeHost(pi: ExtensionAPI, event: HostEventName, handler: (payload: unknown) => void): () => void {
	const relay = (payload: unknown) => handler(payload);
	switch (event) {
		case "message_update":
			return pi.on("message_update", relay);
		case "turn_end":
			return pi.on("turn_end", relay);
		case "session_compact":
			return pi.on("session_compact", relay);
		case "agent_settled":
			return pi.on("agent_settled", relay);
	}
}

export function createRuntime(host: RuntimeHost): WechatRuntime {
	const { pi, deps } = host;
	/** The bridge and the transport, loaded on the first start, never at registration. */
	const bridgeModule = lazy(deps.loadBridge ?? (() => import("./bridge.ts")));
	const clientModule = lazy(() => import("./transport/client.ts"));

	let bridge: Bridge | undefined;
	/** The inbound media sweep, built with the bridge and running with the connection. */
	let sweep: MediaSweep | undefined;
	/** A build in flight, so a command that races a start joins it instead of loading twice. */
	let building: Promise<Bridge> | undefined;
	/**
	 * The account key this runtime opened the bridge for, so a branch whose binding
	 * moved can be reconciled with what is actually polling.
	 */
	let boundTo: string | undefined;
	/**
	 * Bumped by every start and every stop, so a start that a stop overtook while it
	 * was building cannot bind the branch after the stop wrote it.
	 */
	let epoch = 0;
	let ctxRef: ExtensionContext | undefined;
	/** The `before_agent_start` handler that appends the chat contract, while a bridge holds it. */
	let contractOff: (() => void) | undefined;

	const lockDeps = () => ({
		now: () => Date.now(),
		pid: process.pid,
		isAlive: isPidAlive,
	});

	/** The account the session branch binds, or undefined when nothing is bound. */
	const bindingOf = (ctx: ExtensionContext): string | undefined =>
		loadBinding(ctx.sessionManager.getBranch())?.account ?? undefined;

	/** Record a binding on the session branch; this runtime is the only writer. */
	const persist = (binding: WechatBinding): void => {
		persistBinding((customType, data) => pi.appendEntry(customType, data), binding);
	};

	/** One iLink client over the fetched transport, from an already-loaded module. */
	const clientOf = (
		module: typeof import("./transport/client.ts"),
		config: WechatConfig,
		account?: { baseUrl: string },
	): WechatClient =>
		(deps.createClient ?? ((options: WechatClientOptions) => new module.WechatClient(options)))({
			http: module.createFetchRunner(),
			channelVersion: config.channelVersion,
			botAgent: config.botAgent,
			cdnBaseUrl: config.cdnBaseUrl,
			...(account === undefined ? {} : { baseUrl: account.baseUrl }),
		});

	const build = async (ctx: ExtensionContext): Promise<Bridge> => {
		ctxRef = ctx;
		const config = loadWechatConfig(ctx.cwd);
		// Everything a live bridge composes loads here, so a session with no account
		// never evaluates the bridge, the transport or the lock.
		const [
			{ createBridge },
			client,
			{ openChatTurn },
			{ INTERACTION_TURN_KEY },
			{ WECHAT_CHANNEL_PROMPT },
			{ isPlanModeEnabled },
			{ createMediaSweep },
		] = await Promise.all([
			bridgeModule.get(),
			clientModule.get(),
			import("./host/chat.ts"),
			import("@gavin-hu/pi-bytefly/lib/host/interaction.ts"),
			import("./text/channel.ts"),
			import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts"),
			import("./state/media-sweep.ts"),
		]);
		// The phone-chat contract rides on the turns the chat started: the marker on the UI
		// context is what says which those are, so a terminal turn is not told it is
		// answering on a phone. Registered with the bridge, and dropped with it.
		contractOff?.();
		contractOff = pi.on("before_agent_start", (event, ctx) => {
			if (uiOf(ctx)[INTERACTION_TURN_KEY] === undefined) return;
			const append = event.systemPromptOptions.appendSystemPrompt;
			event.systemPromptOptions.appendSystemPrompt = append
				? `${append}\n\n${WECHAT_CHANNEL_PROMPT}`
				: WECHAT_CHANNEL_PROMPT;
		});
		const { acquireLock, lockPath, readLock, refreshLock, releaseLock, startLockHeartbeat } = await import(
			"./state/lock.ts"
		);
		const { createStateStore } = await import("./state/store.ts");
		const { SLASH_COMMANDS } = await import("./commands/slash.ts");
		const { formatHistory } = await import("./commands/history.ts");
		// The retention window is this connection's: the sweep reads the same config the
		// bridge was built with, so a start prunes by the rule the docs name for it.
		sweep = createMediaSweep({
			mediaDir: () => join(wechatDir(), "media"),
			retentionDays: () => config.mediaRetentionDays,
			now: () => Date.now(),
			notify: (line) => {
				ctxRef?.ui.notify(line, "info");
			},
		});
		return createBridge({
			config,
			now: () => Date.now(),
			// The chat is this session: an inbound message starts a turn here, and the
			// dialogs raised inside it are answered on the phone.
			openChat: (peer, options) => {
				if (deps.openChat) return deps.openChat(peer, options);
				return Promise.resolve(
					openChatTurn(peer, {
						sendUserMessage: (content) => pi.sendUserMessage(content),
						isIdle: () => ctx.isIdle(),
						abortTurn: () => ctx.abort(),
						ui: uiOf(ctx),
						channel: () => options.channel,
						subscribe: (event, handler) => subscribeHost(pi, event, handler),
					}),
				);
			},
			mediaDir: () => join(wechatDir(), "media"),
			// There is no separate history file to read: `/history` reads this
			// session's own entries, and asking cannot create or resume anything.
			readHistory: async (count, lang) => formatHistory(ctxRef?.sessionManager.getEntries() ?? [], count, lang),
			// The mode is the branch's flag, the same reader `goal` and `rewind` use: the
			// terminal's chip is not something the chat can see.
			planMode: () => isPlanModeEnabled(ctxRef?.sessionManager.getBranch() ?? []),
			slashCommands: SLASH_COMMANDS,
			loadAccount: () => storedAccount(),
			store: createStateStore(),
			createClient: (account) => clientOf(client, config, account),
			sleep: deps.sleep,
			acquireLock: () => acquireLock(lockPath(), lockDeps()),
			refreshLock: () => refreshLock(lockPath(), lockDeps()),
			releaseLock: () => releaseLock(lockPath(), process.pid),
			startHeartbeat: (beat) => startLockHeartbeat(beat),
			loadLock: () => readLock(lockPath()),
			notify: (message, kind) => {
				ctxRef?.ui.notify(message, kind);
			},
			onStateChange: (state) => {
				host.onStateChange?.(state, ctxRef?.ui);
			},
		});
	};

	/** Build the bridge once, sharing the load with a command that asks while it is in flight. */
	const ensure = (ctx: ExtensionContext): Promise<Bridge> => {
		building ??= build(ctx).then(
			(built) => {
				bridge = built;
				return built;
			},
			(error: unknown) => {
				// A failed build is not remembered, so the next command can retry.
				building = undefined;
				throw error;
			},
		);
		return building;
	};

	/**
	 * Wait for a start this runtime already began: a hand start's build, or the
	 * reconcile a frame ran. A reader that arrives mid-start sees the bridge that
	 * start opens rather than reporting one that is not there yet.
	 */
	const settle = async (): Promise<void> => {
		await beginning?.catch(() => undefined);
		await starting?.done.catch(() => undefined);
		await building?.catch(() => undefined);
	};

	/** Drop the bridge handle, so the next start builds one from the stored account. */
	const forget = (): void => {
		contractOff?.();
		contractOff = undefined;
		bridge = undefined;
		building = undefined;
		boundTo = undefined;
		sweep?.stop();
		sweep = undefined;
	};

	/** Open the poller for an account the session binds, replacing what this runtime ran. */
	const open = async (ctx: ExtensionContext, key: string, signal?: AbortSignal): Promise<void> => {
		// The close seam exists before any bridge can, so a shutdown never has to load it.
		const seam = await closeSeam();
		// The previous session's close may still be in flight: wait for it inside its own budget
		// rather than opening a second poller onto the account it is releasing (#1201).
		await seam.reclaim("wechat");
		if (stopped || signal?.aborted) return;
		const built = bridge ?? (await ensure(ctx));
		if (stopped || signal?.aborted) {
			// A shutdown landed while the graph was loading: the poller this built must not
			// outlive the session it was opened for.
			forget();
			await built.close();
			return;
		}
		try {
			built.open();
		} catch (error) {
			// A refused open (a lock another session holds, a missing account) leaves no
			// bridge behind: the next start builds fresh instead of reading a stopped one.
			forget();
			await built.close().catch(() => undefined);
			throw error;
		}
		boundTo = key;
		// The sweep follows the connection: a start prunes what the last one left, and a
		// close (through `forget`) ends the tick rather than reading a dead runtime.
		sweep?.start();
	};

	/**
	 * Reconcile the branch's binding with the running bridge.
	 *
	 * A session that bound an account starts it again after `/resume` or a tree
	 * jump, and a branch whose binding was stopped — or never made — closes what
	 * this runtime opened. The bound account must still be the stored one, because
	 * a binding names an account rather than a token.
	 */
	const applyBinding = async (ctx: ExtensionContext, signal?: AbortSignal): Promise<void> => {
		if (signal?.aborted) return;
		if (ctx.mode !== "tui" && ctx.mode !== "rpc") return;
		const wanted = bindingOf(ctx);
		if (wanted === boundTo) return;
		if (boundTo !== undefined) {
			// One runtime runs one poller, and a tree jump can land on another binding.
			const running = bridge;
			forget();
			await running?.close();
		}
		if (wanted === undefined) return;
		const stored = storedAccount();
		if (!stored || accountKey(stored) !== wanted) {
			ctx.ui.notify(
				"WeChat is bound to an account that is not stored. Run /wechat login, then /wechat start.",
				"warning",
			);
			return;
		}
		try {
			await open(ctx, wanted);
		} catch (error) {
			ctx.ui.notify(`WeChat did not connect: ${messageOf(error)}`, "warning");
		}
	};

	/**
	 * The start a session began, so everything that needs the bridge can join it.
	 *
	 * Pi awaits every `session_start` handler, and opening a bridge is a module graph
	 * plus a login over the network, so the start is handed back to Pi at once and the
	 * promise is kept here. One promise, not one per call: the RPC double
	 * `session_start`, a command, and a tool that all arrive mid-build must see the
	 * same start, or two of them could open two pollers.
	 */
	let starting: StartHandle | undefined;
	let beginning: Promise<void> | undefined;
	/** A start that lands after its session's shutdown must not open a poller for a dead runtime. */
	let stopped = false;
	/** The close seam, loaded with the first start so a session that never ran WeChat pays nothing. */
	let teardown: Teardown | undefined;
	const closeSeam = async (): Promise<Teardown> =>
		(teardown ??= (await import("@gavin-hu/pi-bytefly/lib/host/teardown.ts")).createTeardown());
	const start = (ctx: ExtensionContext): void => {
		// One start at a time: a command or a tool that arrives mid-build joins the handle the
		// session already began.
		if (beginning !== undefined || starting !== undefined) return;
		stopped = false;
		const begun = (async () => {
			const seam = await closeSeam();
			if (stopped) return;
			const handle = seam.start((signal) => applyBinding(ctx, signal));
			handle.done.catch(() => {
				// The start reports its own failures; a rejected promise nothing awaits must not
				// become an unhandled rejection that takes the session down.
			});
			starting = handle;
			void handle.done.then(() => {
				if (starting === handle) starting = undefined;
			});
		})();
		beginning = begun;
		void begun.finally(() => {
			if (beginning === begun) beginning = undefined;
		});
	};

	/**
	 * Start the bridge by hand on this session, and bind it.
	 *
	 * A login that replaced the stored account leaves a running poller holding the
	 * previous token, so a start whose account differs replaces it. The binding is
	 * recorded only once the poller is up: a lock another session holds is a
	 * refused start, not a bound session that is not running.
	 */
	const startBridge = async (ctx: ExtensionContext): Promise<StartOutcome> => {
		const account = storedAccount();
		if (!account) throw new Error("Not logged in. Run /wechat login first.");
		const key = accountKey(account);
		if (bridge?.status().state === "running" && boundTo === key) return "already-running";
		const mine = ++epoch;
		if (bridge !== undefined) {
			const running = bridge;
			forget();
			await running.close();
		}
		await open(ctx, key);
		// A stop that landed while this start was building owns the session now: close
		// what opened and leave the branch's stop as the last word.
		if (epoch !== mine) {
			const overtaken = bridge;
			forget();
			await overtaken?.close();
			return "superseded";
		}
		persist({ account: key });
		return "started";
	};

	/** Stop the bridge by hand on this session, and record the stop the branch keeps. */
	const stopBridge = async (): Promise<boolean> => {
		// A start may still be building, and closing before it lands would leave the
		// poller that lands afterwards running behind a session that stopped it.
		epoch += 1;
		await settle();
		const wasRunning = bridge !== undefined && bridge.status().state !== "stopped";
		await bridge?.close();
		forget();
		// An explicit stop is recorded even on a session that never started one: it is
		// this session's answer, and a resume must not open what a person closed.
		persist({ account: null });
		return wasRunning;
	};

	/** Stop the bridge and clear the account; the command only asks, this owns the order. */
	const logout = async (): Promise<void> => {
		await stopBridge();
		clearCredentials();
	};

	/** Close the bridge behind the deadline; the handler that asks returns before this settles. */
	const closeBridge = (closing: Bridge | undefined, notify: (line: string) => void): void => {
		void (async () => {
			const seam = teardown ?? (await closeSeam());
			await seam.close("wechat", () => closing?.close(), { notify });
		})().catch(() => {});
	};

	return {
		context(): ExtensionContext | undefined {
			return ctxRef;
		},

		setContext(ctx: ExtensionContext): void {
			ctxRef = ctx;
		},

		startDeferred(ctx: ExtensionContext): void {
			ctxRef = ctx;
			start(ctx);
		},

		settle,

		bridge(): Bridge | undefined {
			return bridge;
		},

		startBridge,

		stopBridge,

		logout,

		createLoginClient: async (cwd) => {
			const config = loadWechatConfig(cwd);
			return clientOf(await clientModule.get(), config);
		},

		readHistory: async (count) => {
			const { formatHistory } = await import("./commands/history.ts");
			return formatHistory(ctxRef?.sessionManager.getEntries() ?? [], count);
		},

		shutdown(notify: (line: string) => void): void {
			stopped = true;
			// A session can end while its deferred start is still opening: abort it synchronously,
			// and the close runs behind the deadline rather than on the host's clock (#1201).
			starting?.abort();
			starting?.done.catch(() => {});
			const closing = bridge;
			closeBridge(closing, notify);
			// The binding stays on the branch, so a resume reopens what a shutdown
			// closed; only `/wechat stop` and `/wechat logout` unbind.
			forget();
			starting = undefined;
			beginning = undefined;
			ctxRef = undefined;
		},
	};
}

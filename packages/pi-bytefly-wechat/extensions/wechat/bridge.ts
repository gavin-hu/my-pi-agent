/**
 * The WeChat bridge: one account, one connection at a time, one conversation with
 * the owner.
 *
 * This module owns the account's lifecycle and status: it loads the stored
 * credentials and state, acquires the poller lock, builds one connection graph
 * (`connection.ts`), starts its poll loop, and closes it on stop. Reopening after a
 * stop or an expiry builds a fresh graph instead of resetting the old one's
 * closures, so no counter, timer, queue, or session leaks across connections.
 *
 * The model may message the owner proactively through {@link Bridge.sendToOwner}.
 */

import { WechatError, type WechatClient } from "./transport/client.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { peerKey, type PeerLanguage } from "./text/format.ts";
import { createConnection, type Connection, type ConnectionEnd } from "./connection.ts";
import { createChatChannel, type PendingPromptInfo, type WechatInteractionChannel } from "./dialog/interaction.ts";
import { defaultSleep, defaultTimer, type ArmTimer } from "./timer.ts";
import { emptyState, ownerPeer } from "./state/state.ts";
import type { StateStore } from "./state/store.ts";
import { SLASH_COMMANDS, type SlashCommand, type StopOutcome } from "./commands/slash.ts";
import type { BotCredentials, WechatState } from "./types.ts";
import type { WechatConfig } from "./config.ts";
import type { ChatTurn } from "./host/chat.ts";
import { defaultPollTimeout } from "./transport/poll.ts";
import type { OwnerMessage, SendResult } from "./owner-send.ts";
import type { TurnState } from "./conversation/turn.ts";

// The admission predicates, re-exported: they are the bridge's contract, and a caller
// should not have to know which module inside it answers them.
export { isAccountOwner, isInboundMessage } from "./intake.ts";
export type { OwnerMessage, SendResult } from "./owner-send.ts";

/** The bridge's connection state, published to the UI for the status chip. */
export type BridgeState = "stopped" | "running" | "expired";

export interface BridgeDeps {
	config: WechatConfig;
	now: () => number;
	/**
	 * Open this session as the chat's turn. The bridge hands over the channel so a
	 * dialog raised inside the turn reaches the phone rather than the terminal.
	 */
	openChat: (peer: string, options: { channel: WechatInteractionChannel }) => Promise<ChatTurn>;
	/** Directory where inbound files are saved. */
	mediaDir: () => string;
	/** Read this conversation's recent messages for `/history`; read-only. The language is the peer's, for the line labels. */
	readHistory: (count: number, lang?: PeerLanguage) => Promise<string>;
	/** Whether plan mode is on, for `/status`: the session branch's flag. */
	planMode: () => boolean;
	/** Built-in inbound slash commands. Defaults to {@link SLASH_COMMANDS}. */
	slashCommands?: readonly SlashCommand[];
	loadAccount: () => BotCredentials | undefined;
	store: StateStore;
	createClient: (account: BotCredentials) => WechatClient;
	acquireLock: () => boolean;
	/** Re-stamp the lock, or take it back; false when another live session owns it. */
	refreshLock: () => boolean;
	releaseLock: () => void;
	/**
	 * Arm the lock heartbeat around `beat`, and return the stop function. It runs for one
	 * connection: the beat must end with the poll loop, so a stopped bridge never keeps a
	 * record fresh that it no longer holds.
	 */
	startHeartbeat: (beat: () => void) => () => void;
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
	/** Arm a cancellable one-shot timer. Defaults to a real, unref'd `setTimeout`. */
	armTimer?: ArmTimer;
	/**
	 * How long to wait for one `getupdates` response before treating the request as
	 * wedged. Defaults to {@link defaultPollTimeout}; injected so a test never waits.
	 */
	pollTimeout?: (serverHintMs: number | undefined) => number;
	notify?: (message: string, kind?: "info" | "warning" | "error") => void;
	/** Called whenever the bridge's connection state changes, for a status chip. */
	onStateChange?: (state: BridgeState) => void;
	/** Read the poller lock, for the status screen. */
	loadLock?: () => { pid: number; at: number } | undefined;
}

export interface BridgeStatus {
	/** The connection state: stopped, polling, or expired. */
	state: BridgeState;
	owner?: string;
	queued: number;
	/** Whether the chat's turn is running right now; the bridge itself may be idle. */
	turnsRunning: boolean;
	/** The one conversation's state, for the control screen. */
	turn?: TurnState;
	refused: number;
	/** Labels of the senders refused since the bridge opened, newest last, capped. */
	refusedPeers: string[];
	mediaDropped: number;
	/** Whether the chat's dialog prompt is waiting for an answer. */
	promptPending: boolean;
	/** The waiting prompts, oldest first; one conversation has at most one. */
	prompts: PendingPromptInfo[];
	/** When this connection opened. */
	startedAt?: number;
	/** When the last poll settled, successful or not. */
	lastPollAt?: number;
	/** The last poll failure, cleared by a successful poll. */
	lastPollError?: string;
	/** The last outbound send failure, cleared by a successful send. */
	lastSendError?: string;
	/** The long-poll hold currently in use (server hint or configured). */
	pollHoldMs?: number;
	/** The poller lock on disk, for the status screen. */
	lock?: { pid: number; at: number };
}

export interface Bridge {
	open(): void;
	close(): Promise<void>;
	/** Stop the chat's running turn; false when nothing is running. */
	stop(): StopOutcome;
	/** What the conversation is doing, for `/status`. */
	turnState(): TurnState;
	status(): BridgeStatus;
	/** The chat's interaction channel: the one its dialogs are answered through. */
	channel(): WechatInteractionChannel;
	/** Message the owner proactively: one text, one image, or one file, never a chosen recipient. */
	sendToOwner(message: OwnerMessage): Promise<SendResult>;
}

/** Create the bridge over an injected environment. */
export function createBridge(deps: BridgeDeps): Bridge {
	const sleep = deps.sleep ?? defaultSleep;
	const armTimer = deps.armTimer ?? defaultTimer;
	const slashCommands = deps.slashCommands ?? SLASH_COMMANDS;
	const pollTimeout = deps.pollTimeout ?? defaultPollTimeout;
	let connection: BridgeState = "stopped";
	let startedAt: number | undefined;
	let account: BotCredentials | undefined;
	let state: WechatState = emptyState();
	let current: Connection | undefined;
	let dormantChannel: WechatInteractionChannel | undefined;

	function notify(message: string, kind: "info" | "warning" | "error" = "info"): void {
		deps.notify?.(message, kind);
	}

	/** Report the current connection state to the host, for a status chip. */
	function publishState(): void {
		deps.onStateChange?.(connection);
	}

	function releaseSafe(): void {
		try {
			deps.releaseLock();
		} catch {
			// The lock is advisory and stale locks are taken over.
		}
	}

	/** Handle an end the connection reported, and move the bridge to its new state. */
	function handleEnded(reason: ConnectionEnd, error?: unknown): void {
		if (connection !== "running") return;
		if (reason === "expired") {
			connection = "expired";
			publishState();
			notify("WeChat session expired. Run /wechat login to reconnect.", "warning");
			return;
		}
		connection = "stopped";
		const ending = current;
		current = undefined;
		if (reason === "lock-lost") {
			void ending?.close();
			notify("WeChat polling stopped: another Pi session took over the poller lock.", "warning");
			publishState();
			return;
		}
		notify(`WeChat bridge stopped: ${messageOf(error)}`, "error");
		void (async () => {
			await ending?.close();
			releaseSafe();
			publishState();
		})();
	}

	/**
	 * Serialize lifecycle transitions. A close from the control screen and a start
	 * from the command, or a shutdown racing either, must not leave two poll loops
	 * or a released lock behind a running bridge.
	 */
	let lifecycle: Promise<void> = Promise.resolve();
	function serial<T>(work: () => Promise<T>): Promise<T> {
		const run = lifecycle.then(work, work);
		lifecycle = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	return {
		open(): void {
			if (connection === "running") return;
			// A run that expired keeps its connection and may still have a loop parked
			// in `getUpdates`. Replace it before building the next graph, so the old
			// poller and chat adapter cannot outlive the connection that opened them.
			const previous = current;
			current = undefined;
			dormantChannel = undefined;
			if (previous) void previous.close({ abandon: false });
			const loaded = deps.loadAccount();
			if (!loaded) throw new WechatError("Not logged in. Run /wechat login first.");
			if (!deps.acquireLock()) {
				throw new WechatError("Another Pi session is already polling this WeChat account.");
			}
			account = loaded;
			const client = deps.createClient(loaded);
			state = deps.store.load();
			if (!state.ownerId) {
				// First open for this state: adopt the account and keep the stored cursor
				// and reply tokens, which belong to it.
				deps.store.update((currentState) => {
					currentState.ownerId = loaded.ilinkUserId;
				});
				deps.store.flush();
			} else if (peerKey(state.ownerId) !== peerKey(loaded.ilinkUserId)) {
				// `state.json` outlives `credentials.json`: after a logout and a login as
				// another account, the stored owner, cursor, and tokens belong to the
				// previous one, and keeping the owner would refuse the new account.
				deps.store.replace({ ...emptyState(), ownerId: loaded.ilinkUserId });
				state = deps.store.current();
			}
			connection = "running";
			startedAt = deps.now();
			const built = createConnection({
				config: deps.config,
				now: deps.now,
				client,
				account: loaded,
				store: deps.store,
				openChat: deps.openChat,
				mediaDir: deps.mediaDir,
				readHistory: deps.readHistory,
				planMode: deps.planMode,
				slashCommands,
				sleep,
				armTimer,
				pollTimeout,
				notify,
				refreshLock: deps.refreshLock,
				startHeartbeat: deps.startHeartbeat,
				onEnded: handleEnded,
			});
			current = built;
			built.start();
			publishState();
		},

		close(): Promise<void> {
			return serial(async () => {
				connection = "stopped";
				const closing = current;
				current = undefined;
				dormantChannel = undefined;
				await closing?.close();
				releaseSafe();
				publishState();
			});
		},

		stop(): StopOutcome {
			return current?.stop() ?? { stopped: false, dropped: 0 };
		},

		turnState(): TurnState {
			return current?.turnState() ?? { status: "idle", queued: 0 };
		},

		status(): BridgeStatus {
			const snapshot = current?.status();
			const turn = snapshot?.turn ?? { status: "idle", queued: 0 };
			return {
				state: connection,
				owner: ownerPeer(state, account)?.id,
				queued: snapshot?.queued ?? 0,
				turnsRunning: snapshot?.turnsRunning ?? false,
				turn,
				refused: snapshot?.refused ?? 0,
				refusedPeers: snapshot?.refusedPeers ?? [],
				mediaDropped: snapshot?.mediaDropped ?? 0,
				promptPending: snapshot?.promptPending ?? false,
				prompts: snapshot?.prompts ?? [],
				startedAt,
				lastPollAt: snapshot?.lastPollAt,
				lastPollError: snapshot?.lastPollError,
				lastSendError: snapshot?.lastSendError,
				pollHoldMs: snapshot?.pollHoldMs ?? deps.config.pollHoldMs,
				lock: deps.loadLock?.(),
			};
		},

		channel(): WechatInteractionChannel {
			if (current) return current.channel();
			dormantChannel ??= createChatChannel({
				peer: ownerPeer(state, account)?.id ?? "",
				flush: async () => {},
				send: async () => false,
				sendFile: async () => false,
				active: () => false,
				language: () => "en",
				armTimer,
			});
			return dormantChannel;
		},

		async sendToOwner(message: OwnerMessage): Promise<SendResult> {
			if (connection !== "running" || !current || !account) {
				return { ok: false, error: "WeChat bridge is not started." };
			}
			return current.sendToOwner(message);
		},
	};
}

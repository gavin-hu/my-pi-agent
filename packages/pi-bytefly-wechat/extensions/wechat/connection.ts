/**
 * One live connection's graph: it owns the poll loop, the outbound surface, the
 * typing and wait notices, admission, inbound media, the turn runner, and the
 * ephemeral counters that belong to that connection.
 *
 * A reconnect builds a fresh graph instead of resetting the old one's closures, so
 * nothing from the previous connection can leak into the next one's status, timers,
 * queue, or hourly window.
 */

import { createAdmissionQueue, createTurnBudget, queuedWith } from "./conversation/admission.ts";
import { createPresence } from "./conversation/presence.ts";
import { createTurnRunner, type TurnState } from "./conversation/turn.ts";
import { createChatChannel, type PendingPromptInfo, type WechatInteractionChannel } from "./dialog/interaction.ts";
import { createInboundAdmission } from "./transport/inbound.ts";
import { createDeliverer } from "./transport/deliver.ts";
import { createPollLoop } from "./transport/poll.ts";
import type { WechatClient } from "./transport/client.ts";
import { createForgetToken, createIntake, createLanguageOf, type Counter, type LanguageMemory } from "./intake.ts";
import { sendOwnerMessage, type OwnerMessage, type SendResult } from "./owner-send.ts";
import type { ChatTurn } from "./host/chat.ts";
import { ownerPeer, ownerTarget, recordInbound, rememberMessage } from "./state/state.ts";
import type { StateStore } from "./state/store.ts";
import type { SlashCommand, StopOutcome } from "./commands/slash.ts";
import type { ArmTimer } from "./timer.ts";
import type { WechatConfig } from "./config.ts";
import type { PeerLanguage } from "./text/format.ts";
import { notice } from "./text/notices.ts";
import type { BotCredentials } from "./types.ts";

/** Why a connection ended without the bridge closing it by hand. */
export type ConnectionEnd = "expired" | "lock-lost" | "error";

export interface ConnectionDeps {
	config: WechatConfig;
	now: () => number;
	client: WechatClient;
	account: BotCredentials;
	store: StateStore;
	openChat: (peer: string, options: { channel: WechatInteractionChannel }) => Promise<ChatTurn>;
	mediaDir: () => string;
	readHistory: (count: number, lang?: PeerLanguage) => Promise<string>;
	planMode: () => boolean;
	slashCommands: readonly SlashCommand[];
	sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
	armTimer: ArmTimer;
	pollTimeout: (serverHintMs: number | undefined) => number;
	notify: (message: string, kind?: "info" | "warning" | "error") => void;
	/** Re-stamp the lock; false when another live session owns it. */
	refreshLock: () => boolean;
	startHeartbeat: (beat: () => void) => () => void;
	/** Report that the connection itself ended; the bridge owns the state transition. */
	onEnded: (reason: ConnectionEnd, error?: unknown) => void;
}

/** The connection's own part of the bridge status snapshot. */
export interface ConnectionStatus {
	queued: number;
	turnsRunning: boolean;
	turn: TurnState;
	refused: number;
	refusedPeers: string[];
	mediaDropped: number;
	promptPending: boolean;
	prompts: PendingPromptInfo[];
	lastPollAt?: number;
	lastPollError?: string;
	lastSendError?: string;
	pollHoldMs?: number;
}

export interface Connection {
	/** Build the turn runner and start the poll loop. */
	start(): void;
	/** Stop the loop, drop the worker, and release every timer this graph owned. */
	close(options?: { abandon?: boolean }): Promise<void>;
	stop(): StopOutcome;
	turnState(): TurnState;
	status(): ConnectionStatus;
	channel(): WechatInteractionChannel;
	sendToOwner(message: OwnerMessage): Promise<SendResult>;
}

export function createConnection(deps: ConnectionDeps): Connection {
	const { config, now, armTimer, store } = deps;
	const notify = deps.notify;
	let active = false;
	let closed = false;
	let abort: AbortController | undefined;
	let loopPromise: Promise<void> | undefined;
	let lastPollAt: number | undefined;
	let lastPollError: string | undefined;
	let lastSendError: string | undefined;
	let pollHoldMs: number | undefined;

	/** Senders refused since the connection opened; the inbound path bumps it. */
	const refused: Counter = { value: 0 };
	/** Labels of refused senders, so the operator can allowlist one by name. */
	const refusedPeers = new Set<string>();
	/** The one peer's last language, so a media-only message can answer. */
	const language: LanguageMemory = {};
	/** Peers already told that the queue is full, while it stays full. */
	const overflow = new Set<string>();
	/** The peer's language memory: written when a turn settles, read on every message. */
	const languageOf = createLanguageOf(language);
	const forgetToken = createForgetToken(store);
	/** One turn runner per connection: it owns the queue and the chat's turn. */
	let worker: ReturnType<typeof createTurnRunner> | undefined;

	const isRunning = (): boolean => active && !closed;

	function handleExpired(): void {
		if (!isRunning()) return;
		active = false;
		// An expiry can be discovered by a send while the loop is parked in
		// `getUpdates`; abort it so it cannot wake up beside a later `open()`.
		abort?.abort();
		deps.onEnded("expired");
	}

	/**
	 * Another session took the account's lock: stop polling it, because carrying on
	 * would read a second cursor and answer the owner's messages twice. The lock is
	 * not released — it is theirs now — and the stop is a shutdown's, so a running
	 * turn is abandoned the same way.
	 */
	function handleLockLost(): void {
		if (!isRunning()) return;
		active = false;
		// A beat can find a takeover while a poll is parked: abort it, so the loop cannot wake
		// up holding a batch that is the new holder's to answer.
		abort?.abort();
		abort = undefined;
		deps.onEnded("lock-lost");
	}

	/**
	 * Re-stamp the lock: at the top of every poll attempt, and on the heartbeat between
	 * them. Whichever finds another session's record ends this connection.
	 */
	function stamp(): void {
		if (!deps.refreshLock()) handleLockLost();
	}

	/** Send one bubble to a peer and report whether it was delivered. */
	async function reply(
		target: { peer: string; contextToken?: string },
		text: string,
		signal?: AbortSignal,
	): Promise<boolean> {
		return deliverer.send(target, text, { label: "reply", signal: signal ?? abort?.signal });
	}

	/** The outbound surface, over this connection's fixed client and account. */
	const deliverer = createDeliverer({
		client: () => deps.client,
		account: () => deps.account,
		maxReplyChars: () => config.maxReplyChars,
		cdnBaseUrl: config.cdnBaseUrl,
		maxMediaBytes: config.maxMediaBytes,
		notify,
		onExpired: handleExpired,
		forgetToken,
		onSendError: (message) => {
			lastSendError = message;
		},
		onSent: () => {
			lastSendError = undefined;
		},
	});

	/**
	 * The chat's one interaction channel: a dialog raised in a chat turn is asked and
	 * answered on the phone, and there is one conversation to ask.
	 */
	let channel: WechatInteractionChannel | undefined;

	function channelFor(peer: string): WechatInteractionChannel {
		channel ??= createChatChannel({
			peer,
			flush: async () => {
				await worker?.flush();
			},
			send: async (text, signal) => {
				const item = worker?.running();
				return item
					? deliverer.send(item, text, { label: "message delivery", signal: signal ?? abort?.signal })
					: false;
			},
			sendFile: async (path, name, signal) => {
				const item = worker?.running();
				return item ? deliverer.file(item, path, name, signal ?? abort?.signal) : false;
			},
			active: () => worker?.running() !== undefined,
			language: () => languageOf(peer),
			armTimer,
		});
		return channel;
	}

	/** Typing, acknowledgement, and the slow/busy lines; one timer registry each. */
	const presence = createPresence({
		typingIndicator: () => config.typingIndicator,
		now,
		armTimer,
		client: () => deps.client,
		account: () => deps.account,
		signal: () => abort?.signal,
		statusOf: () => worker?.state().status ?? "idle",
		peer: () => ownerPeer(store.current(), deps.account)?.id ?? "",
		languageOf: () => languageOf(ownerPeer(store.current(), deps.account)?.key ?? ""),
		send: (contextToken, text) =>
			reply({ peer: ownerPeer(store.current(), deps.account)?.id ?? "", contextToken }, text),
		promptPending: () => channel?.hasPending() ?? false,
	});

	/** Inbound media resolution and the hand-off to the turn queue. */
	const inbound = createInboundAdmission({
		client: () => deps.client,
		signal: () => abort?.signal,
		maxMediaBytes: () => config.maxMediaBytes,
		mediaDir: deps.mediaDir,
		now,
		notify,
		reply: (target, text) => reply(target, text),
		enqueue: (item) => {
			// The hand-off is the acknowledgement: the message is the worker's now, so its
			// id and the peer's token become durable here and not a download earlier.
			if (!worker) return;
			const at = now();
			store.update((current) => {
				recordInbound(current, item.contextToken, at);
				if (item.messageId !== undefined) rememberMessage(current, item.messageId, at);
			});
			worker.enqueue(item);
			store.flush();
		},
		pruneTyping: () => presence.pruneTyping(),
		isRunning,
	});
	/** The hourly turn budget and the serial admission chain. */
	const budget = createTurnBudget(config.maxTurnsPerHour, now);
	const admission = createAdmissionQueue({ admit: inbound.admit, notify });

	/** The inbound path: admission, commands, and the hand-off to the turn queue. */
	const intake = createIntake({
		store,
		account: () => deps.account,
		config,
		now,
		notify,
		worker: () => worker,
		stopTurn,
		channel: () => channel,
		presence,
		budget,
		admission,
		languageOf,
		turnState: () => queuedWith(worker?.state(), admission.pending()),
		reply: (target, text) => reply(target, text),
		readHistory: deps.readHistory,
		planMode: deps.planMode,
		refused,
		refusedPeers,
		overflow,
		slashCommands: deps.slashCommands,
	});

	/** The waiting prompt, as the control screen and the one-line summary read it. */
	function pendingPrompts(): PendingPromptInfo[] {
		const waiting = channel?.pendingInfo();
		return waiting ? [waiting] : [];
	}

	/** The long-poll loop; it reads the live cursor and this connection's state. */
	const poll = createPollLoop({
		client: () => deps.client,
		account: () => deps.account,
		holdMs: () => config.pollHoldMs,
		cursor: () => store.current().cursor,
		setCursor: (cursor) => {
			store.update((current) => {
				current.cursor = cursor;
			});
		},
		saveState: () => store.flush(),
		sleep: deps.sleep,
		notify,
		onExpired: handleExpired,
		onMessages: async (messages) => {
			for (const message of messages) intake.handleMessage(message);
			// Hold the cursor back until every message in the batch has reached a peer's
			// queue: a message still downloading is not read, and the cursor is what makes
			// the server forget it.
			await admission.settled();
		},
		refreshLock: stamp,
		startHeartbeat: () => deps.startHeartbeat(stamp),
		isRunning,
		armTimer,
		pollTimeout: deps.pollTimeout,
		now,
		onPoll: (result) => {
			lastPollAt = result.at;
			lastPollError = result.error;
			if (result.holdMs !== undefined) pollHoldMs = result.holdMs;
		},
	});

	/**
	 * Stop the conversation's running turn, and take the queue behind it with it.
	 *
	 * A prompt belongs to the turn that asked it, so a stopped turn cannot leave it
	 * behind: `/status` would keep advertising a question nobody can answer. The drop
	 * is silent here because the caller words it, and the count is its to report.
	 */
	function stopTurn(): StopOutcome {
		const running = worker?.running();
		const stopped = worker?.abort() ?? false;
		// The whole burst the chat has not heard yet: what admission is still resolving — a message
		// whose media is downloading holds a slot and no turn — goes with what the worker queued.
		const dropped = admission.drain() + (worker?.drain() ?? 0);
		if (stopped && running) channel?.reset();
		return { stopped, dropped };
	}

	/** Stop the timers and pending work this graph owns; the object itself is discarded. */
	function releaseTimers(): void {
		channel?.reset();
		channel = undefined;
		presence.reset();
		admission.reset();
	}

	/** Start the poll loop; its one catch reports a failure the connection could not absorb. */
	function startLoop(): void {
		abort = new AbortController();
		const controller = abort;
		loopPromise = poll.run(controller.signal).catch((error) => {
			// A loop that died while the connection was ours is a connection with no poller:
			// nothing arrives, so saying "running" over it would leave a green chip and an
			// open `/wechat status` until someone closed and opened the bridge by hand.
			if (abort !== controller || !isRunning()) return;
			active = false;
			abort = undefined;
			deps.onEnded("error", error);
		});
	}

	return {
		start(): void {
			active = true;
			worker = createTurnRunner({
				openChat: (peer) => deps.openChat(peer, { channel: channelFor(peer) }),
				// Each part is delivered as its own bubble; the worker puts the
				// attachment line on the first one. A false result stops the stream.
				send: (item, text, options) => reply(item, text, options?.signal),
				fallback: (item, reason) => notice(reason, item.language),
				onStart: (item) => {
					presence.cancelAck();
					presence.stopBusyNotice();
					presence.keepTyping(item.contextToken);
					presence.armSlowNotice(item.contextToken);
				},
				onSettled: (item) => {
					// The turn is over, so its dialog is too: a prompt it left behind must not
					// be advertised, or eat the peer's next message as its answer.
					channel?.reset();
					presence.stopSlowNotice();
					presence.stopBusyNotice();
					presence.stopTyping();
					void presence.typingOff();
					presence.pruneTyping();
					language.current = item.language;
				},
				notify,
				now,
				armTimer,
			});
			startLoop();
		},

		async close(options: { abandon?: boolean } = {}): Promise<void> {
			if (closed) return;
			closed = true;
			active = false;
			const stopping = abort;
			abort = undefined;
			stopping?.abort();
			await loopPromise?.catch(() => undefined);
			loopPromise = undefined;
			if (options.abandon === false) {
				const closing = worker;
				worker = undefined;
				releaseTimers();
				await closing?.close();
				return;
			}
			// A bridge that stops by hand withdraws a waiting prompt first, while the peer
			// still has a running turn to send the notice to: otherwise the question is
			// left half-asked by a session that is about to be disposed.
			if (channel?.hasPending()) await channel.cancel();
			const closing = worker;
			worker = undefined;
			await closing?.close({ abandon: true });
			releaseTimers();
		},

		stop(): StopOutcome {
			return stopTurn();
		},

		turnState(): TurnState {
			return queuedWith(worker?.state(), admission.pending());
		},

		status(): ConnectionStatus {
			const turn = queuedWith(worker?.state(), admission.pending());
			return {
				queued: turn.queued,
				turnsRunning: turn.status === "running",
				turn,
				refused: refused.value,
				refusedPeers: [...refusedPeers],
				mediaDropped: inbound.dropped(),
				promptPending: channel?.hasPending() ?? false,
				prompts: pendingPrompts(),
				lastPollAt,
				lastPollError,
				lastSendError,
				pollHoldMs,
			};
		},

		channel(): WechatInteractionChannel {
			// One conversation: a dialog can only belong to the account whose chat it is.
			return channelFor(ownerPeer(store.current(), deps.account)?.id ?? "");
		},

		async sendToOwner(message: OwnerMessage): Promise<SendResult> {
			return sendOwnerMessage(
				{
					target: ownerTarget(store.current(), deps.account),
					deliverer,
					signal: () => abort?.signal,
					// One conversation: the running turn is the owner's own.
					ownerTurnRunning: () => worker?.state().status === "running",
				},
				message,
			);
		},
	};
}

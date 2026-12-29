/**
 * The inbound path's own decisions: the flood cap and the one line it sends.
 *
 * `bridge.test.ts` proves the cap holds for a burst of media through the whole
 * connection; here the question is the episode behind the line, which the bridge
 * cannot reach — a queue that empties without a turn settling is a state no bridge
 * case can build and no reconnect arrives to reset. The real `createIntake` runs
 * against a queue the test owns, so a slot can be freed the way a failed download
 * frees one, and the next flood's line is the thing under test.
 */

import { describe, expect, test } from "bun:test";
import { createTurnBudget, type AdmissionQueue } from "./conversation/admission.ts";
import { createStateStore } from "./state/store.ts";
import { createPresence } from "./conversation/presence.ts";
import type { TurnRunner, TurnState } from "./conversation/turn.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import type { WechatInteractionChannel } from "./dialog/interaction.ts";
import { createIntake, createLanguageOf, MAX_QUEUE } from "./intake.ts";
import { notice } from "./text/notices.ts";
import { SLASH_COMMANDS, type SlashCommand } from "./commands/slash.ts";
import type { WeixinMessage, WechatState } from "./types.ts";
import { inbound, inboundImage, owner } from "../../fixtures/wechat-bridge.ts";
import { settle } from "../../fixtures/process.ts";

/** The line a peer gets when the queue is full, as the notice words it. */
const OVERFLOW = notice("overflow", "en");

/** The conversation's queue, as intake reads it: turns waiting plus slots reserved. */
interface Queue {
	queued: number;
	pending: number;
}

/** What a case may swap in: a waiting prompt, the conversation's state, the commands. */
interface HarnessOptions {
	channel?: WechatInteractionChannel;
	turnState?: () => TurnState;
	slashCommands?: readonly SlashCommand[];
}

/** A prompt waiting on the peer: it records what intake offers it as an answer. */
function waitingPrompt(): { channel: WechatInteractionChannel; answers: string[] } {
	const answers: string[] = [];
	const channel = {
		hasPending: () => true,
		handleInbound: (text: string) => {
			answers.push(text);
			return true;
		},
		pendingInfo: () => ({ peer: owner, kind: "editor", title: "Edit it", startedAt: 1000 }),
	} as unknown as WechatInteractionChannel;
	return { channel, answers };
}

/** A video: nothing the bridge can read, so intake answers it instead of queueing. */
function inboundVideo(): WeixinMessage {
	return {
		from_user_id: owner,
		message_type: 1,
		context_token: "ctx",
		item_list: [{ video_item: { media: {} } }],
	};
}

function fakeWorker(queue: Queue): TurnRunner {
	const state = (): TurnState => ({ status: queue.queued > 0 ? "queued" : "idle", queued: queue.queued });
	return {
		enqueue: () => {},
		abort: () => false,
		drain: () => 0,
		running: () => undefined,
		flush: async () => {},
		state,
		close: async () => {},
	};
}

/** Admitting a message reserves its slot; the test decides when the slot is freed. */
function fakeAdmission(queue: Queue): AdmissionQueue {
	const reserved = new Set<number>();
	return {
		enqueue: () => {
			queue.pending += 1;
		},
		pending: () => queue.pending,
		reserved: (id) => reserved.has(id),
		reserve: (id) => {
			reserved.add(id);
		},
		settled: async () => {},
		drain: () => {
			const dropped = queue.pending;
			queue.pending = 0;
			reserved.clear();
			return dropped;
		},
		reset: () => {
			queue.pending = 0;
			reserved.clear();
		},
	};
}

function harness(options: HarnessOptions = {}) {
	const queue: Queue = { queued: 0, pending: 0 };
	const sent: string[] = [];
	const state: WechatState = { cursor: "", ownerId: owner };
	const saves: WechatState[] = [];
	const store = createStateStore({
		load: () => state,
		save: (snapshot) => {
			saves.push(structuredClone(snapshot));
		},
	});
	store.load();
	const worker = fakeWorker(queue);
	const workerState = (): TurnState => worker.state();
	const admission = fakeAdmission(queue);
	const intake = createIntake({
		store,
		account: () => undefined,
		config: DEFAULT_CONFIG,
		now: () => 1000,
		notify: () => {},
		worker: () => worker,
		turnState: options.turnState ?? workerState,
		stopTurn: () => ({ stopped: false, dropped: 0 }),
		channel: () => options.channel,
		presence: createPresence({
			typingIndicator: () => false,
			now: () => 1000,
			armTimer: () => () => {},
			client: () => undefined,
			account: () => undefined,
			signal: () => undefined,
			statusOf: () => workerState().status,
			peer: () => owner,
			languageOf: () => "en",
			send: async () => true,
			promptPending: () => options.channel?.hasPending() ?? false,
		}),
		budget: createTurnBudget(0, () => 1000),
		admission,
		languageOf: createLanguageOf({}),
		reply: async (_target, text) => {
			sent.push(text);
			return true;
		},
		readHistory: async () => "",
		planMode: () => false,
		refused: { value: 0 },
		refusedPeers: new Set(),
		overflow: new Set(),
		slashCommands: options.slashCommands ?? [],
	});
	return { queue, sent, intake, state, saves, drain: () => admission.drain() };
}

describe("the flood cap", () => {
	test("fills the queue to the cap and refuses the rest", async () => {
		const { queue, sent, intake } = harness();
		for (let i = 0; i < MAX_QUEUE + 3; i++) intake.handleMessage(inbound(`flood ${i}`));
		await settle();
		expect(queue.pending).toBe(MAX_QUEUE);
		expect(sent).toEqual([OVERFLOW]);
	});

	test("says the queue is full once per flood, not once per dropped message", async () => {
		const { sent, intake } = harness();
		// Eight fill the queue; the twelve behind them are one flood, one line.
		for (let i = 0; i < MAX_QUEUE + 12; i++) intake.handleMessage(inbound(`flood ${i}`));
		await settle();
		expect(sent).toEqual([OVERFLOW]);
	});

	test("says it again on a later flood, once the queue has had room", async () => {
		const { queue, sent, intake } = harness();
		for (let i = 0; i < MAX_QUEUE + 1; i++) intake.handleMessage(inbound(`first ${i}`));
		await settle();
		expect(sent).toEqual([OVERFLOW]);

		// The queue empties with no turn settling to report it: a burst of media whose
		// downloads all failed frees every reserved slot, and a `/stop` drops what was
		// queued. Either way the connection never reopens.
		queue.pending = 0;
		queue.queued = 0;

		for (let i = 0; i < MAX_QUEUE + 1; i++) intake.handleMessage(inbound(`second ${i}`));
		await settle();
		expect(sent).toEqual([OVERFLOW, OVERFLOW]);
	});
});

describe("what a waiting prompt may read", () => {
	test("a photo is queued as its own turn, never offered as the answer", async () => {
		const prompt = waitingPrompt();
		const { queue, sent, intake } = harness({ channel: prompt.channel });
		intake.handleMessage(inboundImage());
		await settle();

		expect(prompt.answers).toEqual([]);
		expect(queue.pending).toBe(1);
		expect(sent).toEqual([]);
	});

	test("a video with no text is answered, and the prompt keeps waiting", async () => {
		const prompt = waitingPrompt();
		const { queue, sent, intake } = harness({ channel: prompt.channel });
		intake.handleMessage(inboundVideo());
		await settle();

		expect(prompt.answers).toEqual([]);
		expect(queue.pending).toBe(0);
		expect(sent).toEqual([notice("unsupported", "en")]);
	});

	test("text is still the answer", async () => {
		const prompt = waitingPrompt();
		const { intake } = harness({ channel: prompt.channel });
		intake.handleMessage(inbound("hello"));
		await settle();

		expect(prompt.answers).toEqual(["hello"]);
	});

	test("/status reads the conversation's state, so a downloading message reads as queued", async () => {
		const { sent, intake } = harness({
			turnState: () => ({ status: "queued", queued: 1 }),
			slashCommands: SLASH_COMMANDS,
		});
		intake.handleMessage(inbound("/status"));
		await settle();

		expect(sent).toEqual(["Queued — 1 message(s) waiting."]);
	});
});

describe("the chat's own commands", () => {
	test("/new is not one, so it reaches the agent as a turn", async () => {
		// The chat is this session, so the registry has no way to start a fresh one. Left
		// unregistered, `/new` takes the route every other unknown spelling takes: it is
		// queued as a turn and the model answers it, instead of a notice from the bridge.
		const { queue, sent, intake } = harness({ slashCommands: SLASH_COMMANDS });
		intake.handleMessage(inbound("/new"));
		await settle();

		expect(queue.pending).toBe(1);
		expect(sent).toEqual([]);
	});
});

describe("a queued message's durable record", () => {
	test("is not written by another message's commit while its media is still downloading", async () => {
		const { intake, queue, state, saves } = harness({ slashCommands: SLASH_COMMANDS });
		intake.handleMessage({ ...inboundImage(), message_id: 42 });
		await settle();
		expect(queue.pending).toBe(1);
		expect(state.seen ?? []).toEqual([]);

		// A command accepted while that download runs writes only its own record.
		intake.handleMessage({ ...inbound("/status"), message_id: 43 });
		await settle();
		expect(state.seen?.map((entry) => entry.id)).toEqual([43]);
		expect(saves.some((snapshot) => (snapshot.seen ?? []).some((entry) => entry.id === 42))).toBe(false);
	});

	test("refuses a duplicate id while its download is in flight, and accepts it after a drain", async () => {
		const { intake, queue, drain } = harness();
		const photo = { ...inboundImage(), message_id: 42 };
		intake.handleMessage(photo);
		await settle();
		intake.handleMessage(photo);
		await settle();
		expect(queue.pending).toBe(1);

		// The stop drained the reservation: the message is nobody's now, so a replay is fresh.
		drain();
		intake.handleMessage(photo);
		await settle();
		expect(queue.pending).toBe(1);
	});
});

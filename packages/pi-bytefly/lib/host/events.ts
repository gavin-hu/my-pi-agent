/**
 * Inter-extension `pi.events` channels and their payloads.
 *
 * Pi loads each extension with an isolated module cache and forbids importing
 * another extension's modules, so a channel name and the shape of what travels
 * on it are one contract: the emitting extension and the listening extension
 * must agree on both. Keep the literal and the payload interface here, never
 * re-typed on either side — a rename has to break the build, not a notification
 * at runtime.
 *
 * The bus carries no state. `rails.ts` publishes its channels from the module
 * that owns them; a channel crosses an extension boundary only when the payload
 * is the whole contract, which is the case here: `job` publishes a finished job
 * for bytefly's notify capability, `subagent` publishes a finished child run for
 * bytefly's footer roll-up, `worktree` announces the active root that
 * `file-browse` follows, and base policy asks every facet for its policy contribution.
 *
 * Channel names live here for every cross-extension contract; each contract module owns its payload
 * type and channel object so the type can name that contract's own record types without a cycle
 * back into this index.
 */

import type { ProjectRepo, ReadinessItem } from "../base/project.ts";
import { accepted, decodeAddPayload, defineChannel, type AddPayload, isRecord, refused } from "./channel.ts";

/** EventBus channel: project readiness asks every loaded extension for its rows. */
export const READINESS_COLLECT_CHANNEL = "my-pi-agent/readiness-collect";

/** EventBus channel: base policy asks every loaded extension for its contribution at session start. */
export const POLICY_CONTRIBUTION_CHANNEL = "my-pi-agent/policy-contribution";

/** EventBus channel: the session gate asks every loaded extension for its currently active modes. */
export const POLICY_MODE_CHANNEL = "my-pi-agent/policy-mode";

/** EventBus channel: plan asks whether a policy gate owner is present to collect its mode. */
export const POLICY_GATE_CHANNEL = "my-pi-agent/policy-gate";

/** EventBus channel: the capability block asks whether a sandbox provider is active for this session. */
export const SANDBOX_PROVIDER_CHANNEL = "my-pi-agent/sandbox-provider";

/** EventBus channel: `/bytefly` asks every loaded extension for its settings rows. */
export const SETTINGS_CONTRIBUTION_CHANNEL = "my-pi-agent/settings-contribution";

/** The base facts a readiness contribution may read without probing them again. */
export interface ReadinessCollectFacts {
	cwd: string;
	agentDir?: string;
	repo: ProjectRepo;
	activeTools?: readonly string[];
	registeredTools?: readonly string[];
}

/** Payload on {@link READINESS_COLLECT_CHANNEL}: the one door a pack answers through. */
interface ReadinessCollectEvent extends AddPayload<ReadinessItem> {
	facts: ReadinessCollectFacts;
}

/** EventBus channel: a source owes the model something and is asking for a turn. */
export const PENDING_NUDGE_CHANNEL = "my-pi-agent/pending-nudge";

/** EventBus channel: the drain asking every source what it still owes. */
export const PENDING_COLLECT_CHANNEL = "my-pi-agent/pending-collect";

/** EventBus channel: what a send settled, so the source can stop reporting it. */
export const PENDING_SETTLE_CHANNEL = "my-pi-agent/pending-settle";

/**
 * One source's whole answer on {@link PENDING_COLLECT_CHANNEL}: what it owes right
 * now, as one counted line for the model and the rows the drawer draws.
 *
 * `count` is the number of outcomes, which is not `rows.length` — a source may cap
 * its rows (`code-review` at 5) and still owe more. `ids` is what
 * {@link PENDING_SETTLE_CHANNEL} echoes back, so a source marks exactly what a send
 * said and nothing it did not.
 */
export interface PendingBurst {
	/** The extension name the line and every row are prefixed with, e.g. `job`. */
	source: string;
	/** How many outcomes this burst reports, which may exceed `rows.length`. */
	count: number;
	/** The source's own counted sentence, e.g. `24 background jobs finished`. */
	headline: string;
	/** The command that expands it, e.g. `` `job logs <id>` ``. */
	expand: string;
	/** The ids this burst settles, echoed back in {@link PendingSettleEvent}. */
	ids: readonly string[];
	/** The drawer's rows, already sanitized by the source. */
	rows: readonly { label: string; detail?: string; severity?: "info" | "ok" | "warn" | "bad" }[];
	/** Text the model should read, present only where it changes the next action. */
	bodies?: readonly string[];
	/**
	 * Whether this burst asked to raise a turn. The opt-in belongs to the outcome — a
	 * `wake` job, a `wake` inbox — so it travels with it rather than
	 * being a rule the drain invents.
	 */
	wake?: boolean;
	/** Epoch ms of the oldest outcome in the burst; the model's lines are ordered by it. */
	at: number;
}

/**
 * Payload on {@link PENDING_COLLECT_CHANNEL}: the one door a source answers through.
 *
 * Called at most once per source per collect, synchronously — a source that answers
 * later is reporting into a notice already built, so the drain defers it to the next
 * turn rather than reordering one it has sent. This is the channel `events.ts`'s
 * data-only rule is stated for: the answer is gathered from *every* listener, which
 * is why it is not a `bus-request.ts` handshake that settles on the first claim.
 */
export interface PendingCollectEvent {
	/** Add one source's answer; the drain merges, orders and caps them. */
	add(bursts: readonly PendingBurst[]): void;
}

/** Payload on {@link PENDING_SETTLE_CHANNEL}: the ids a send has reported. */
export interface PendingSettleEvent {
	/** The source the ids belong to; a source ignores every other name. */
	source: string;
	/** The ids that notice settled. */
	ids: readonly string[];
	/** Whether the send raised a turn, which is when a source announces externally. */
	woke: boolean;
}

/** EventBus channel: a background job reached a terminal state. */
export const JOB_FINISHED_CHANNEL = "my-pi-agent/job-finished";

/**
 * The terminal statuses a finished job can report.
 *
 * Mirrors the non-`running` members of `extensions/job/types.ts` `JobStatus`;
 * `lib/` cannot import from an extension, so the subset is restated. A `running`
 * job never appears on this channel.
 */
type FinishedJobStatus = "exited" | "failed" | "killed" | "unknown";

/** EventBus channel: one subagent run finished (a child `pi` process exited). */
export const SUBAGENT_FINISHED_CHANNEL = "my-pi-agent/subagent-finished";

/**
 * Payload on {@link SUBAGENT_FINISHED_CHANNEL}: what one finished child run spent.
 *
 * It carries the *pricing inputs* rather than a total, because the consumer prices
 * them with the same rate table and currency as the session's own cost, and a
 * currency change must re-price them rather than leave a figure in the old unit.
 * `recordedCost` is Pi's own dollar figure for the child's assistant calls.
 *
 * A run that produced no assistant message (an unknown agent, a spawn failure)
 * publishes nothing: there is no spend to account for.
 */
export interface SubagentFinishedEvent {
	/** Agent that ran, e.g. `explorer`. */
	agent: string;
	/** Provider and model the child reported, when it reported one. */
	provider: string | null;
	model: string | null;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** Pi's recorded cost for the child's calls, in USD. */
	recordedCost: number;
	/** Epoch ms when the run finished, or `null` when unknown. */
	at: number | null;
	/** Child process exit code; a model-level failure still exits 0. */
	exitCode: number;
}

/** EventBus channel: the session's active working tree changed (enter or exit). */
export const WORKTREE_CHANGED_CHANNEL = "worktree:changed";

/**
 * Payload on {@link WORKTREE_CHANGED_CHANNEL}: the root the session now works in.
 *
 * Published by `worktree` once it has exported the root into the process
 * environment, so `active: false` means the session is back in its own checkout. A consumer that serves a
 * root — `file-browse` re-roots its open page — reads the payload as a trigger
 * only: the effective root comes from `lib/env.ts`'s `resolveEffectiveCwd`, so
 * the event and a fresh command can never disagree about it.
 */
export interface WorktreeChangedEvent {
	/** Whether the session is now in a worktree. */
	active: boolean;
	/** The worktree's absolute root; absent when `active` is false. */
	path?: string;
	/** Its branch, when one is checked out. */
	branch?: string;
	/** True when the worktree was inherited from a parent process (a subagent). */
	borrowed?: boolean;
}

/** Payload on {@link JOB_FINISHED_CHANNEL}: one job that just stopped. */
export interface JobFinishedEvent {
	/** Job id, e.g. `j3`. */
	id: string;
	/** Sanitized one-line display label. */
	label: string;
	/** How it stopped: clean exit, non-zero exit, signal, or unobservable. */
	status: FinishedJobStatus;
	/** Exit code for `exited`/`failed`, else `null`. */
	exitCode: number | null;
	/** Signal name for `killed`, else `null`. */
	signal: string | null;
}

/**
 * Readiness collect channel: base asks every loaded extension for its rows.
 *
 * A listener adds rows through the payload's `add`; the decoder refuses a payload without the door
 * or the facts that answer it.
 */
export const READINESS_COLLECT = defineChannel<ReadinessCollectEvent>(READINESS_COLLECT_CHANNEL, (data) => {
	const door = decodeAddPayload<ReadinessItem>(data);
	if (!door.ok || !isRecord(data) || data.facts === undefined) return refused();
	return accepted(data as unknown as ReadinessCollectEvent);
});

/** Nudge channel: one empty signal asks the pending drain to raise a turn. */
export const PENDING_NUDGE = defineChannel<Record<string, never>>(PENDING_NUDGE_CHANNEL, () => accepted({}));

/** Collect channel: the drain asks every source what it still owes. */
export const PENDING_COLLECT = defineChannel<PendingCollectEvent>(PENDING_COLLECT_CHANNEL, (data) => {
	if (!isRecord(data) || typeof data.add !== "function") return refused();
	return accepted(data as unknown as PendingCollectEvent);
});

/** Settle channel: what a send reported, so a source marks only its own ids. */
export const PENDING_SETTLE = defineChannel<PendingSettleEvent>(PENDING_SETTLE_CHANNEL, (data) => {
	if (!isRecord(data)) return refused();
	const { source, ids, woke } = data;
	if (typeof source !== "string" || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return refused();
	if (typeof woke !== "boolean") return refused();
	return accepted({ source, ids: ids as string[], woke });
});

const FINISHED_STATUSES: ReadonlySet<string> = new Set(["exited", "failed", "killed", "unknown"]);

/** Job finished channel: one job reached a terminal state. */
export const JOB_FINISHED = defineChannel<JobFinishedEvent>(JOB_FINISHED_CHANNEL, (data) => {
	if (!isRecord(data)) return refused();
	const { id, label, status, exitCode, signal } = data;
	if (typeof id !== "string" || typeof label !== "string") return refused();
	if (typeof status !== "string" || !FINISHED_STATUSES.has(status)) return refused();
	if (!(typeof exitCode === "number" || exitCode === null)) return refused();
	if (!(typeof signal === "string" || signal === null)) return refused();
	return accepted({
		id,
		label,
		status: status as FinishedJobStatus,
		exitCode: exitCode as number | null,
		signal: signal as string | null,
	});
});

/** Subagent finished channel: one child run spent its tokens and exited. */
export const SUBAGENT_FINISHED = defineChannel<SubagentFinishedEvent>(SUBAGENT_FINISHED_CHANNEL, (data) => {
	if (!isRecord(data)) return refused();
	const { agent, provider, model, input, output, cacheRead, cacheWrite, recordedCost, at, exitCode } = data;
	if (typeof agent !== "string") return refused();
	if (!(typeof provider === "string" || provider === null)) return refused();
	if (!(typeof model === "string" || model === null)) return refused();
	for (const value of [input, output, cacheRead, cacheWrite, recordedCost, exitCode]) {
		if (typeof value !== "number" || !Number.isFinite(value)) return refused();
	}
	if (!(at === null || (typeof at === "number" && Number.isFinite(at)))) return refused();
	return accepted({
		agent,
		provider: provider as string | null,
		model: model as string | null,
		input: input as number,
		output: output as number,
		cacheRead: cacheRead as number,
		cacheWrite: cacheWrite as number,
		recordedCost: recordedCost as number,
		at: at as number | null,
		exitCode: exitCode as number,
	});
});

/** Worktree changed channel: the session's active tree moved. */
export const WORKTREE_CHANGED = defineChannel<WorktreeChangedEvent>(WORKTREE_CHANGED_CHANNEL, (data) => {
	if (!isRecord(data) || typeof data.active !== "boolean") return refused();
	if (data.path !== undefined && typeof data.path !== "string") return refused();
	if (data.branch !== undefined && typeof data.branch !== "string") return refused();
	if (data.borrowed !== undefined && typeof data.borrowed !== "boolean") return refused();
	return accepted({
		active: data.active,
		...(data.path === undefined ? {} : { path: data.path }),
		...(data.branch === undefined ? {} : { branch: data.branch }),
		...(data.borrowed === undefined ? {} : { borrowed: data.borrowed }),
	});
});

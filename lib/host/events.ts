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
 * bytefly's footer roll-up, and `worktree` announces the active root that
 * `file-browse` follows.
 */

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
 * its rows (`watch` at 20, `code-review` at 5) and still owe more. `ids` is what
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
	 * `wake` job, a `wake` watcher, a `wake` inbox — so it travels with it rather than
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
export type FinishedJobStatus = "exited" | "failed" | "killed" | "unknown";

/** EventBus channel: a `watch` wake match fired while the agent was idle. */
export const WATCH_MATCH_CHANNEL = "my-pi-agent/watch-match";

/**
 * Payload on {@link WATCH_MATCH_CHANNEL}: what a wake match saw.
 *
 * Emitted by `watch` and consumed by bytefly's notify capability, so the two can
 * agree on an alert without `watch` learning about delivery methods. The line is
 * **raw** — the matched text is arbitrary file or process output — and the
 * consumer sanitizes it before it reaches a notification, exactly as it does for a
 * job label. `count` covers the whole wake cycle, so one notification can say how
 * many lines matched while the body describes the newest one.
 */
export interface WatchMatchEvent {
	/** How many matches were pending when the wake fired. */
	count: number;
	/** The watcher that matched, e.g. `w3`. */
	watcherId: string;
	/** Its label, e.g. `build`. */
	label: string;
	/** The newest matched line, unsanitized. */
	line: string;
}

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

/** EventBus channel: the teammate slot a session in this process holds, or that it left. */
export const TEAMMATE_CHANNEL = "my-pi-agent/teammate";

/**
 * Payload on {@link TEAMMATE_CHANNEL}: the name the team calls one transcript.
 *
 * The team's word, not the bus's: an address is derived and a title is the user's, so the only
 * layer that can answer "what is this session called" is the one that holds the slot. `name` is
 * absent for a session that holds none — a leave, or a slot a person retired — and the bar draws
 * no chip rather than the address it would otherwise have to guess at.
 */
export interface TeammateEvent {
	/** The Pi id of the transcript the name is drawn on, which is what its own footer compares. */
	id: string;
	/** The teammate's name, or nothing when this session holds no slot. */
	name?: string;
}

/** EventBus channel: `web-access` resolved its search provider for this session. */
export const WEB_SEARCH_PROVIDER_CHANNEL = "my-pi-agent/web-search-provider";

/**
 * Payload on {@link WEB_SEARCH_PROVIDER_CHANNEL}: what `web_search` will use.
 *
 * `web-access` owns the provider registry, each provider's `isConfigured`, and the
 * `auto` resolution rule, so it is the only place those facts can come from: this
 * event is how `doctor` learns them without importing an extension. The key
 * itself is never published — only the variable name and whether a literal key is
 * configured — so a diagnostic can never leak a secret into a log or a notice.
 */
export interface WebSearchProviderEvent {
	/** Resolved backend id, e.g. `searxng`. */
	provider: string;
	/** Why this provider won: an explicit choice, one that is configured, or the keyless default. */
	reason: "explicit" | "configured" | "default";
	/** Whether the resolved provider's configuration is enough to call it. */
	configured: boolean;
	/** URL a refresh may probe, when the provider has a configurable endpoint. */
	endpoint: string | null;
	/** Environment variable a key would come from, when the provider takes one. */
	apiKeyEnv: string | null;
	/** Whether a literal key is configured, so a missing variable is not the whole story. */
	keyConfigured: boolean;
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

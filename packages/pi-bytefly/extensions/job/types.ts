/**
 * Shared types for the jobs extension.
 *
 * A job is one background shell command owned by a session. `JobRecord` is the row the daemon
 * derives from the job's store directory and sends to the session's surfaces.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { JOB_ACTIONS, type JobAction } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { JobsConfig } from "./config.ts";

export const JOB_STATUSES = ["running", "exited", "killed", "failed", "unknown"] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export { JOB_ACTIONS, type JobAction };

export const KILL_SIGNALS = ["SIGTERM", "SIGKILL", "SIGINT"] as const;

export type KillSignal = (typeof KILL_SIGNALS)[number];

/** Durable state for one job, as the daemon writes it in `jobs/<id>/meta.json`. */
export interface JobRecord {
	id: string;
	/** Sanitized one-line display label; defaults to a preview of `command`. */
	label: string;
	/** The command exactly as given, for display and re-running. */
	command: string;
	cwd: string;
	pid: number | null;
	status: JobStatus;
	/** Exit code for `exited`/`failed`; null otherwise. */
	exitCode: number | null;
	/** Signal name for `killed`; null otherwise. */
	signal: string | null;
	startedAt: number;
	finishedAt: number | null;
	/** Absolute path of the append-only log file. */
	logPath: string;
	/** Leave running when the session ends, so a later session can reattach. */
	detached: boolean;
	/** Wake the agent with one triggered turn when the job finishes. */
	wake: boolean;
	/** Started with a stdin pipe, so `send` can write to it while the daemon holds the child. */
	stdin: boolean;
	/** Session this job's outcome is addressed to: its starter, unless a claim moved it. */
	sessionId: string;
	/** Whether the addressed session has already been told. */
	seen: boolean;
	/** Whether the outcome is held: settled, unacked, and its session is not here. */
	held: boolean;
	/** Cached, sanitized most recent output line (never the whole log). */
	lastLine: string;
}

export interface StartOptions {
	command: string;
	cwd?: string;
	label?: string;
	wake?: boolean;
	detached?: boolean;
	/** Give the child a stdin pipe, so `send` can write to it while it runs. */
	stdin?: boolean;
	/** Auto-kill the job after this many milliseconds (SIGTERM, escalating to SIGKILL). */
	timeoutMs?: number;
}

/** A `wait` the cap shortened: the block it asked for and the one it got. */
export interface WaitCap {
	askedMs: number;
	usedMs: number;
}

export interface WaitResult {
	job: JobRecord;
	timedOut: boolean;
	cancelled: boolean;
	/** Present when the timeout won after the block was capped. */
	capped?: WaitCap;
}

/** A job's log as `logs` returns it: the model-facing render plus the raw tail. */
export interface LogResult {
	job: JobRecord;
	/** Model-facing render of the tail, including status header/truncation note. */
	text: string;
	/** Sanitized tail lines, for the `/jobs` log pane. */
	lines: string[];
	truncated: boolean;
	/** True when earlier log lines exist beyond the returned window. */
	more: boolean;
}

export interface SendOptions {
	/** Text written to the job's stdin. */
	input?: string;
	/** Append a newline to `input`; defaults to true. */
	newline?: boolean;
	/** End the job's stdin after writing, so the child sees EOF. */
	eof?: boolean;
}

export interface SendResult {
	job: JobRecord;
	/** Characters of `input` written, excluding any newline this call added. */
	sent: number;
	/** True when this call ended the job's stdin. */
	closed: boolean;
}

/** What a `kill` answered: the row as it reads now, and whether a signal went out. */
export interface KillResult {
	job: JobRecord;
	/** False when the row was already settled or only adopted, so no signal was sent. */
	signalled: boolean;
	/** Signal sent, present only when one was sent. */
	signal?: KillSignal;
}

/** What a `clear` answered: how many rows left, or the sentence saying why not. */
export interface ClearResult {
	cleared: number;
	refused?: string;
}

/** Structured result carried in the tool's `details`. */
export interface JobDetails {
	action: JobAction;
	/** Jobs relevant to the call; `list` returns all, others usually one. */
	jobs?: JobRecord[];
	job?: JobRecord;
	/** Sanitized tail of the log, for `logs`. */
	logs?: string;
	/** Whether `logs` was truncated to a tail. */
	truncated?: boolean;
	/** Number of jobs removed by `clear`. */
	cleared?: number;
	/** True when `kill` actually sent a signal; false when the row was already settled or only adopted. */
	signalled?: boolean;
	/** Signal sent by `kill`; defaults to SIGTERM. */
	signal?: KillSignal;
	/** Characters of `input` written by `send`, excluding the added newline. */
	sent?: number;
	/** True when `send` ended the job's stdin (EOF). */
	stdinClosed?: boolean;
	/** True when `wait` hit its timeout. */
	timedOut?: boolean;
	/** True when `wait` was cancelled by the tool's abort signal. */
	cancelled?: boolean;
	/** What a capped `wait` asked for and what it used, when the timeout won. */
	capped?: WaitCap;
	/** Session that made the call, so a transcript can mark another session's rows. */
	sessionId?: string;
	/** Model-readable validation message when the call was rejected. */
	error?: string;
}

/** What a claim answered: the row this session now owns, or the sentence saying why not. */
export interface ClaimResult {
	/** Present when this session now owns the job. */
	job?: JobRecord;
	/** The daemon's refusal, when it would not move the address. */
	refused?: string;
}

/** Session-scoped listeners for job outcomes. */
export interface JobListeners {
	/** Called when a `wake` job finishes; the index triggers one turn. */
	onFinish?(): void;
	/**
	 * Called when any job reaches a terminal state, however it settled. The index bridges it to
	 * the event bus; the runtime itself never reaches for a listener.
	 */
	onComplete?(job: JobRecord): void;
}

/** The rows and session id every job surface reads from the cache. */
export interface JobReads {
	/** This session's id, so a caller can tell its own records from a peer's. */
	readonly sessionId: string;
	list(): JobRecord[];
	get(id: string): JobRecord | undefined;
}

/** Every operation the job surfaces call, whether answered from the cache or over the socket. */
export interface JobActions {
	ready(): Promise<void>;
	start(options: StartOptions, ctx: ExtensionContext): Promise<JobRecord>;
	logs(id: string, lines?: number): Promise<LogResult | undefined>;
	/**
	 * Write to a running job's stdin. Rejects with a model-readable error when the job is
	 * gone, was started without `stdin: true`, or belongs to another session.
	 */
	send(id: string, options: SendOptions): Promise<SendResult>;
	kill(id: string, signal?: KillSignal): Promise<KillResult>;
	/**
	 * Take a held or detached job for this session. The daemon compares the claim against the
	 * store, so an owner that still holds a lease is refused; the reply carries the row, which is
	 * the delivery, and that is why a claim never reaches the pending line.
	 */
	claim(id: string): Promise<ClaimResult>;
	wait(
		id: string,
		timeoutMs: number | undefined,
		signal: AbortSignal | undefined,
		onUpdate?: () => void,
	): Promise<WaitResult | undefined>;
	clear(id: string | undefined, all: boolean): Promise<ClearResult>;
}

/** What the model-facing job tool reads and calls. */
export type JobToolRuntime = JobReads &
	Pick<JobActions, "ready" | "start" | "logs" | "send" | "kill" | "wait" | "clear">;

/** What `/jobs` and its screen call. */
export type JobCommandRuntime = JobReads & Pick<JobActions, "ready" | "logs" | "kill" | "claim" | "clear">;

/** The session lifecycle the entry and the pending channel drive. */
export interface JobSession {
	readonly config: JobsConfig;
	/** Prime the cache from the daemon and paint the UI. */
	load(ctx: ExtensionContext): Promise<void>;
	/** Publish the footer status chips. */
	setStatus(ctx: ExtensionContext): void;
	/** Close this session's lease; the daemon applies `detached` to what it held. */
	shutdown(): Promise<void>;
	/** Finished, unreported jobs for this session; does not mark them. */
	pendingCompletions(): JobRecord[];
	/** Mark jobs as reported to the model. */
	markReported(ids: Iterable<string>): void;
	/** Register this session's outcome listeners; returns the unsubscribe for that registration. */
	subscribe(listeners: JobListeners): () => void;
}

/** One session's complete job surface: the client's shape. */
export type JobsRuntime = JobReads & JobActions & JobSession;

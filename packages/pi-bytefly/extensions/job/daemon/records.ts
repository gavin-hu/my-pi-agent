/**
 * The store: one directory per job, and the files that say what a job is and how it ended.
 *
 * `meta.json` holds the facts fixed when the job started, `exit` holds how it ended, `owner` is
 * the claim that moves the address, and `report/<hash>` marks the address already told. Keeping
 * them apart is what makes the read path cheap and honest: a job is settled exactly when `exit`
 * is there, so nothing has to merge two writers' views or guess from a heartbeat, and a
 * `meta.json` that does not parse is a record a newer build wrote rather than a job to invent.
 *
 * `meta.json` and `exit` are each written once — `meta` by the daemon that started the job,
 * `exit` by the one that reaped it — so a later reader never has to reconcile a second write.
 * Neither is rewritten on a prune or a report: the directories only ever leave whole.
 */

import { access, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DIR_MODE, publishNew, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { sessionHash } from "../paths.ts";
import { jobDir, jobIdNumber, reserveJobId } from "./ids.ts";

/** The ways a job can end; `running` is not one a store says. */
export const SETTLED_STATUSES = ["exited", "failed", "killed", "unknown"] as const;

/** A settled job's status: `running` is not one a store says. */
export type SettledStatus = (typeof SETTLED_STATUSES)[number];

/** The facts about a job that are fixed when it starts: `meta.json`, written once. */
export interface JobFacts {
	id: string;
	/** The command exactly as given, for display and re-running. */
	command: string;
	cwd: string;
	/** Sanitized one-line display label. */
	label: string;
	startedAt: number;
	/** Process id once the spawn landed; null while one is still to be assigned. */
	pid: number | null;
	/** Best-effort OS start-time token, so a reused pid is not mistaken for this job. */
	startToken: string | null;
	detached: boolean;
	wake: boolean;
	stdin: boolean;
	/** Session that asked for the job, and the one its lease closed for. */
	sessionId: string;
	/** Epoch ms at which the daemon escalates the job; null when it has no deadline. */
	deadlineAt: number | null;
}

/** How a job ended: `exit`, written once by the daemon that reaped it. */
export interface JobExit {
	status: SettledStatus;
	/** Exit code for `exited`/`failed`; null otherwise. */
	code: number | null;
	/** Signal name for `killed`; null otherwise. */
	signal: string | null;
	finishedAt: number;
}

/** One job directory as a reader sees it: what it is, how it ended, and who it is addressed to. */
export interface StoredJob {
	facts: JobFacts;
	exit: JobExit | null;
	/**
	 * The session this job's outcome is addressed to: the facts' session, unless a claim moved it.
	 * Only `claim` writes that file, so no reader can take an outcome by asking for one.
	 */
	owner: string;
	/** Whether the addressed session has been told: one marker, named by the address's hash. */
	acked: boolean;
}

/** Absolute path of a job's facts file. */
export function metaPath(dir: string, id: string): string {
	return join(jobDir(dir, id), "meta.json");
}

/** Absolute path of a job's settled marker. */
export function exitPath(dir: string, id: string): string {
	return join(jobDir(dir, id), "exit");
}

/** Absolute path of a job's claim, which supersedes the facts' session as the address. */
export function ownerPath(dir: string, id: string): string {
	return join(jobDir(dir, id), "owner");
}

/** Absolute path of a job's report markers, one per session already told. */
export function reportDir(dir: string, id: string): string {
	return join(jobDir(dir, id), "report");
}

/** The one marker a job can hold: the address's hash, never a reader's. */
export function reportMarker(sessionId: string): string {
	return sessionHash(sessionId);
}

/** Absolute path of the marker naming one session as the job's address. */
export function markerPath(dir: string, id: string, sessionId: string): string {
	return join(reportDir(dir, id), reportMarker(sessionId));
}

/** A claim: the session that now owns the outcome, and when it took it. */
interface JobOwner {
	sessionId: string;
	at: number;
}

/** The claim a job records, or undefined when nobody has claimed it. */
function parseOwner(raw: Record<string, unknown> | undefined): JobOwner | undefined {
	if (raw === undefined) return undefined;
	const { sessionId, at } = raw;
	if (typeof sessionId !== "string" || sessionId === "") return undefined;
	if (typeof at !== "number" || !Number.isFinite(at)) return undefined;
	return { sessionId, at };
}

/** The facts a `meta.json` states, or undefined when it is not one this build can read. */
function parseFacts(raw: Record<string, unknown> | undefined): JobFacts | undefined {
	if (raw === undefined) return undefined;
	const { id, command, cwd, label, startedAt, pid, startToken, sessionId, deadlineAt } = raw;
	if (typeof id !== "string" || jobIdNumber(id) === undefined) return undefined;
	if (typeof command !== "string" || typeof cwd !== "string" || typeof label !== "string") return undefined;
	if (typeof sessionId !== "string") return undefined;
	if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return undefined;
	if (pid !== null && typeof pid !== "number") return undefined;
	if (startToken !== null && typeof startToken !== "string") return undefined;
	if (typeof raw.detached !== "boolean" || typeof raw.wake !== "boolean" || typeof raw.stdin !== "boolean") {
		return undefined;
	}
	if (deadlineAt !== null && typeof deadlineAt !== "number") return undefined;
	return {
		id,
		command,
		cwd,
		label,
		startedAt,
		pid,
		startToken,
		detached: raw.detached,
		wake: raw.wake,
		stdin: raw.stdin,
		sessionId,
		deadlineAt,
	};
}

/** How a job ended, or undefined when `exit` is absent or not this build's shape. */
function parseExit(raw: Record<string, unknown> | undefined): JobExit | undefined {
	if (raw === undefined) return undefined;
	const { status, code, signal, finishedAt } = raw;
	const settled = SETTLED_STATUSES.find((candidate) => candidate === status);
	if (settled === undefined) return undefined;
	if (code !== null && typeof code !== "number") return undefined;
	if (settled === "unknown" && code !== null) return undefined;
	if (signal !== null && typeof signal !== "string") return undefined;
	if (typeof finishedAt !== "number" || !Number.isFinite(finishedAt)) return undefined;
	return { status: settled, code, signal, finishedAt };
}

export interface JobRecords {
	/** The store directory these records live under. */
	readonly dir: string;
	/** Reserve the next free id, creating its directory. */
	reserve(): Promise<string>;
	/** Publish a job's facts; called once, after its spawn landed. */
	writeMeta(facts: JobFacts): Promise<void>;
	/** Every job whose `meta.json` parses, oldest first. */
	list(): Promise<StoredJob[]>;
	/** One job, or undefined when its directory or `meta.json` is not there. */
	read(id: string): Promise<StoredJob | undefined>;
	/** Write `exit` once; false when the job was already settled or its directory is gone. */
	settle(id: string, exit: JobExit): Promise<boolean>;
	/**
	 * Mark the address as told; false when `sessionId` is not it. The daemon is the only caller, and
	 * this guard is what keeps a peer from writing another session's ack.
	 */
	markReported(id: string, sessionId: string): Promise<boolean>;
	/** Address the job to `sessionId`; false when it is already theirs or another claim won. */
	claim(id: string, sessionId: string): Promise<boolean>;
	/** Drop settled jobs past `maxJobs`, oldest first; answers the ids removed. */
	prune(maxJobs: number): Promise<string[]>;
	/** Remove one job directory and everything in it. */
	remove(id: string): Promise<void>;
	/** One job's directory, for the log's own paths and a spawn's cwd-independent files. */
	pathOf(id: string): string;
}

/** One JSON object from disk, or undefined when it is absent, unreadable, or not an object. */
async function readJsonFile(path: string): Promise<Record<string, unknown> | undefined> {
	try {
		const parsed: unknown = JSON.parse(await readFile(path, "utf-8"));
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
		return parsed as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

/** Whether a path is there, without blocking the daemon's event loop. */
async function pathExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

export function createRecords(dir: string): JobRecords {
	const read = async (id: string): Promise<StoredJob | undefined> => {
		if (jobIdNumber(id) === undefined) return undefined;
		const [rawFacts, rawOwner, rawExit] = await Promise.all([
			readJsonFile(metaPath(dir, id)),
			readJsonFile(ownerPath(dir, id)),
			readJsonFile(exitPath(dir, id)),
		]);
		const facts = parseFacts(rawFacts);
		// The directory name is the id, so a `meta.json` naming another job is not this
		// directory's record: it is a file to leave alone, not facts to relabel.
		if (facts === undefined || facts.id !== id) return undefined;
		const owner = parseOwner(rawOwner)?.sessionId ?? facts.sessionId;
		const exit = parseExit(rawExit) ?? null;
		return { facts, exit, owner, acked: await pathExists(markerPath(dir, id, owner)) };
	};

	const list = async (): Promise<StoredJob[]> => {
		const names = await readdir(dir).catch(() => []);
		const jobs = (await Promise.all(names.map((name) => read(name)))).filter(
			(job): job is StoredJob => job !== undefined,
		);
		return jobs.sort((left, right) => left.facts.startedAt - right.facts.startedAt);
	};

	return {
		dir,
		reserve: () => reserveJobId(dir),
		writeMeta: (facts) => writeJsonAtomic(metaPath(dir, facts.id), facts),
		list,
		read,
		settle: async (id, exit) => {
			// A settle for a job that is not there must not create its directory: `publishNew`
			// makes the parent, so the guard is the job's own facts file.
			if (!(await pathExists(metaPath(dir, id)))) return false;
			return publishNew(exitPath(dir, id), exit);
		},
		markReported: async (id, sessionId) => {
			const stored = await read(id);
			if (stored === undefined || stored.owner !== sessionId) return false;
			await mkdir(reportDir(dir, id), { recursive: true, mode: DIR_MODE });
			await writeFile(markerPath(dir, id, sessionId), "", { flag: "a" });
			return true;
		},
		claim: async (id, sessionId) => {
			const stored = await read(id);
			if (stored === undefined || stored.owner === sessionId) return false;
			return publishNew(ownerPath(dir, id), { sessionId, at: Date.now() } satisfies JobOwner);
		},
		prune: async (maxJobs) => {
			const settled = (await list()).filter((job) => job.exit !== null);
			const removed: string[] = [];
			for (const job of settled.slice(0, Math.max(0, settled.length - maxJobs))) {
				await rm(jobDir(dir, job.facts.id), { recursive: true, force: true });
				removed.push(job.facts.id);
			}
			return removed;
		},
		remove: async (id) => {
			await rm(jobDir(dir, id), { recursive: true, force: true });
		},
		pathOf: (id) => jobDir(dir, id),
	};
}

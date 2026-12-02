/**
 * The one-shot import: a registry-era store, taken across into one directory per job.
 *
 * Before this build a session's jobs lived in `registry-<hash>.json` — the counter, the records, and
 * `jN.log` beside it — and a store's whole history was those files merged on every load. The store
 * is a directory per job now, so each record becomes `jobs/<id>/meta.json`, its log moves in beside
 * it, and a record that has already ended gets `jobs/<id>/exit`. The id is kept rather than reserved
 * again: the directory create is the reservation either way, and keeping it is what leaves `j7` a
 * person wrote down still `j7`.
 *
 * It runs once and says so on disk. A file read whole is renamed beside itself to
 * `registry-<hash>.imported`, so the next daemon finds nothing to import and a rollback build still
 * has the records in the shape it wrote; the owner's `session-<hash>.json` marker goes with it,
 * because the lease it stood for is the connection now. A file whose own shape does not parse is
 * left exactly where it was and named in the answer, never half imported: nothing is written until
 * the document has parsed, and the file is only renamed once every record it lists has landed.
 *
 * A re-run is a no-op rather than a rewrite. `meta.json` and `exit` are published create-once, and a
 * directory a crashed run left behind is merged into: its facts stay as they are, and only the files
 * it is missing are added. That is also what makes a log or a status file move safe — the target is
 * only written when nothing is there.
 *
 * Two legacy facts read differently here. The old record's `detached` is the store's own word for
 * the same question — `meta.json` carries `detached`, and `server.ts`'s `release` is what keeps such
 * a job when its session's lease closes — so it carries over as itself, not inverted into a
 * `keepOnSessionEnd` this build does not have. And `statusPath`, the EXIT-trap file a dead pid's code
 * was recovered from, has no field in the new record (`rows.ts` words it as null for every job), so
 * its code is recovered once at import and the file itself is dropped.
 */

import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DIR_MODE, JSON_SUFFIX, publishNew, readJsonResult } from "../../../lib/core/files.ts";
import { sanitizeUntrustedLine } from "../../../lib/core/text.ts";
import { isPidAlive, type LivenessFn } from "../../../lib/host/spawn.ts";
import { sessionMarkerPath, statusPathFor } from "../paths.ts";
import { readExitStatus } from "../status.ts";
import { JOB_STATUSES, type JobStatus } from "../types.ts";
import { jobDir, jobIdNumber } from "./ids.ts";
import { LOG_NAME } from "./logs.ts";
import { metaPath, type JobExit, type JobFacts, type JobRecords, type SettledStatus } from "./records.ts";

/** The session a file that names none is filed under: the shared file belongs to no session. */
export const LEGACY_SESSION = "legacy";

/** What a registry file is renamed to once its records are in the store. */
const IMPORTED = ".imported";

/** `registry-<hash>.json`: one session's file, the shape every session wrote. */
const SESSION_FILE = /^registry-.+\.json$/;

/** `registry.json`: the one shared file, written before a session had a file of its own. */
const SHARED_FILE = "registry.json";

/** A file the import would not read, as it is named in the store, and why not. */
export interface ImportRefusal {
	file: string;
	reason: string;
}

/** What one run of the import did, for the daemon's log and for `doctor` to read. */
export interface ImportResult {
	/** Ids this run wrote into the store, in file and record order. */
	imported: string[];
	/**
	 * Ids left alone: one whose directory already had its facts, or a legacy entry this build does
	 * not read. An entry that names no job id has nothing to be listed by, and stays in the
	 * `.imported` copy.
	 */
	skipped: string[];
	/** Files left exactly where they were, with the reason nothing was taken from them. */
	refused: ImportRefusal[];
}

/** What an import needs: the store, the store's writer, and the two seams a suite doubles. */
export interface ImportOptions {
	/** The store directory the daemon owns. */
	dir: string;
	/** The store's own writer, so the exit is settled by the rule every reaper uses. */
	records: JobRecords;
	/** Whether a legacy pid still runs; the daemon's seam, and a real probe by default. */
	alive?: LivenessFn;
	/** The clock a record that never saw its own ending is settled at. */
	now?: number;
}

/** One record as its legacy file stated it, in the fields this import carries over. */
interface LegacyRecord {
	id: string;
	command: string;
	cwd: string;
	label: string;
	startedAt: number;
	pid: number | null;
	startToken: string | null;
	detached: boolean;
	wake: boolean;
	stdin: boolean;
	status: JobStatus;
	/** Exit code for `exited`/`failed`; null otherwise. */
	code: number | null;
	/** Signal name for `killed`; null otherwise. */
	signal: string | null;
	finishedAt: number | null;
	/** The log the record names, if it named one. */
	logPath: string | null;
	/** The EXIT-trap file the old build recovered a dead pid's code from. */
	statusPath: string | null;
	/** Session that asked for the job, from the record or the file it sits in. */
	sessionId: string;
}

/**
 * One text field of a legacy document: the string it states, or null when it states nothing.
 *
 * A registry file is a boundary, so every field arrives as `unknown`, and an absent field and an
 * empty one are the same answer — the record wrote nothing there. Null rather than undefined, so a
 * default and a stated value are the only two cases the mapping below has to tell apart.
 */
function legacyText(value: unknown): string | null {
	if (typeof value !== "string") return null;
	return value.length === 0 ? null : value;
}

/** A finite number, or the fallback this record's field falls back to. */
function numberOr(value: unknown, fallback: number | null): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** The id a raw entry names, so a record this build will not read can still be reported. */
function idOf(raw: unknown): string | undefined {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	return legacyText((raw as { id?: unknown }).id) ?? undefined;
}

/**
 * One legacy entry as this import reads it, or undefined when it is not a record to carry over.
 *
 * The fields checked are the ones the facts need: an id the store will take, a command and a cwd to
 * show and re-run, a start time to order by, and a status this build knows. Everything else has a
 * stated default, because a record from an older build simply does not have it.
 */
function legacyRecordOf(raw: unknown, sessionId: string): LegacyRecord | undefined {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const job = raw as Record<string, unknown>;
	const id = legacyText(job.id);
	const command = legacyText(job.command);
	const cwd = legacyText(job.cwd);
	const status = JOB_STATUSES.find((candidate) => candidate === job.status);
	const startedAt = numberOr(job.startedAt, null);
	if (id === null || jobIdNumber(id) === undefined) return undefined;
	if (command === null || cwd === null || status === undefined) return undefined;
	if (startedAt === null) return undefined;
	return {
		id,
		command,
		cwd,
		label: sanitizeUntrustedLine(legacyText(job.label) ?? command),
		startedAt,
		pid: typeof job.pid === "number" ? job.pid : null,
		startToken: legacyText(job.startToken),
		// The old file's booleans are the new record's, one for one: a record written before a flag
		// existed says nothing about it, and nothing is what it was.
		detached: job.detached === true,
		wake: job.wake === true,
		stdin: job.stdin === true,
		status,
		code: numberOr(job.exitCode, null),
		signal: legacyText(job.signal),
		finishedAt: numberOr(job.finishedAt, null),
		logPath: legacyText(job.logPath),
		statusPath: legacyText(job.statusPath),
		sessionId: legacyText(job.sessionId) ?? sessionId,
	};
}

/**
 * The facts a legacy record states, in the shape `meta.json` takes.
 *
 * `detached` is carried, not inverted: it is the same field under the same name, and the daemon's
 * session-end policy is what reads it. A deadline does not carry: the old runtime timed a job out
 * from a timer in memory, so no file named one, and this import invents none.
 */
function factsOf(record: LegacyRecord): JobFacts {
	return {
		id: record.id,
		command: record.command,
		cwd: record.cwd,
		label: record.label,
		startedAt: record.startedAt,
		pid: record.pid,
		startToken: record.startToken,
		detached: record.detached,
		wake: record.wake,
		stdin: record.stdin,
		sessionId: record.sessionId,
		deadlineAt: null,
	};
}

/** The three statuses a store says a job ended in; `running` and `unknown` are not among them. */
const SETTLED_OF: Partial<Record<JobStatus, SettledStatus>> = {
	exited: "exited",
	failed: "failed",
	killed: "killed",
};

/**
 * How a legacy record ended, or null while it still runs.
 *
 * A running record with a live pid keeps running: nothing is signalled and no handle is adopted, so
 * the pid and token the old build recorded are the row's own facts. A pid that is gone is a job that
 * ended unwatched — its code is recovered from the EXIT-trap file while that file still says one, and
 * a job whose code cannot be recovered reads as `failed`, because the store's three settled statuses
 * have no `unknown` to spend on it.
 */
function exitOf(record: LegacyRecord, alive: LivenessFn, now: number, statusFile: string): JobExit | null {
	if (record.status === "running") {
		if (record.pid !== null && alive(record.pid)) return null;
		const code = readExitStatus(statusFile);
		if (code === undefined) return { status: "failed", code: null, signal: null, finishedAt: now };
		return { status: code === 0 ? "exited" : "failed", code, signal: null, finishedAt: now };
	}
	const settled = SETTLED_OF[record.status] ?? "failed";
	return { status: settled, code: record.code, signal: record.signal, finishedAt: record.finishedAt ?? now };
}

/**
 * A path a legacy record names, resolved, when it is a file of the store's own.
 *
 * A path in a JSON field is data a document supplied, not a place this build may write or delete: a
 * record can name any absolute path, so only the store's own directory is taken, and the field is
 * ignored — and the derived name used — for anything else.
 */
function inStore(dir: string, named: string | null): string | undefined {
	if (named === null) return undefined;
	const resolved = resolve(dir, named);
	return dirname(resolved) === resolve(dir) ? resolved : undefined;
}

/** The EXIT-trap file a record's dead pid may have written, from the record or from its id. */
function statusPathOf(record: LegacyRecord, dir: string): string {
	return inStore(dir, record.statusPath) ?? statusPathFor(dir, record.id);
}

/** The legacy log's path: `jN.log` beside the registry, or the path the record names in the store. */
function logSourceOf(record: LegacyRecord, dir: string): string | undefined {
	const beside = join(dir, `${record.id}.log`);
	if (existsSync(beside)) return beside;
	return inStore(dir, record.logPath);
}

/** Move a legacy log into the job's directory, unless the store already has one there. */
async function moveLog(record: LegacyRecord, dir: string): Promise<void> {
	const from = logSourceOf(record, dir);
	if (from === undefined || !existsSync(from)) return;
	const to = join(jobDir(dir, record.id), LOG_NAME);
	// The directory's own log is this store's: a re-run adds the legacy one nowhere.
	if (existsSync(to)) return;
	await rename(from, to);
}

/**
 * One record into its job directory, merging with whatever a previous run left there.
 *
 * The directory create reserves the id, `meta.json` is published create-once so its facts are never
 * rewritten, and the exit is written only where the store can read the record it settles. Answers
 * whether this run was the one that published the facts.
 */
async function importRecord(
	record: LegacyRecord,
	options: ImportOptions,
	alive: LivenessFn,
	now: number,
): Promise<boolean> {
	const dir = options.dir;
	await mkdir(jobDir(dir, record.id), { recursive: true, mode: DIR_MODE });
	const fresh = await publishNew(metaPath(dir, record.id), factsOf(record));
	// A directory whose facts are not a record this build reads is not one to settle: the `exit`
	// would be the only thing in it, and `list()` would never show the job it names.
	if ((await options.records.read(record.id)) !== undefined) {
		const statusFile = statusPathOf(record, dir);
		const exit = exitOf(record, alive, now, statusFile);
		if (exit !== null) {
			await options.records.settle(record.id, exit);
			// The store carries the code now. The old shell's file has no field in the new record —
			// `rows.ts` words every row's `statusPath` as null — so it is read once and dropped.
			await rm(statusFile, { force: true });
		}
	}
	await moveLog(record, dir);
	return fresh;
}

/** The registry files in a store, oldest naming first, as names rather than paths. */
async function legacyFiles(dir: string): Promise<string[]> {
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.filter((name) => name === SHARED_FILE || SESSION_FILE.test(name))
		.sort();
}

/** The name a read registry file is kept under: the same file, with `.json` swapped for `.imported`. */
function importedNameOf(file: string): string {
	return `${file.slice(0, -JSON_SUFFIX.length)}${IMPORTED}`;
}

/**
 * Take every legacy registry file in `options.dir` across into job directories, once.
 *
 * The answer is data rather than a sentence: what landed, what was already there, and what was left
 * alone with the reason. Nothing here throws — one unreadable file is one refusal, not a store the
 * daemon cannot bind over.
 */
export async function importLegacy(options: ImportOptions): Promise<ImportResult> {
	const alive = options.alive ?? isPidAlive;
	const now = options.now ?? Date.now();
	const dir = options.dir;
	const result: ImportResult = { imported: [], skipped: [], refused: [] };
	for (const file of await legacyFiles(dir)) {
		const source = join(dir, file);
		const parsed = readJsonResult(source);
		if (parsed.state !== "ok") {
			result.refused.push({ file, reason: parsed.state === "absent" ? "the file went away" : parsed.error });
			continue;
		}
		const listed = parsed.value.jobs;
		if (!Array.isArray(listed)) {
			result.refused.push({ file, reason: "no `jobs` array: not a registry file" });
			continue;
		}
		// The shared file belongs to no session, so it is read under the sentinel a reader of it
		// always used; a session's own file names its owner, and its name is the fallback.
		const sessionId = file === SHARED_FILE ? LEGACY_SESSION : (legacyText(parsed.value.sessionId) ?? LEGACY_SESSION);
		try {
			for (const raw of listed) {
				const record = legacyRecordOf(raw, sessionId);
				if (record === undefined) {
					const id = idOf(raw);
					if (id !== undefined) result.skipped.push(id);
					continue;
				}
				const fresh = await importRecord(record, options, alive, now);
				if (fresh) result.imported.push(record.id);
				else result.skipped.push(record.id);
			}
			// The rename is the whole file's receipt: every record it listed is in the store, so the
			// next daemon finds no file to read and a rollback build still has its records.
			await rename(source, join(dir, importedNameOf(file)));
			await rm(sessionMarkerPath(dir, sessionId), { force: true });
		} catch (error) {
			result.refused.push({ file, reason: error instanceof Error ? error.message : String(error) });
		}
	}
	return result;
}

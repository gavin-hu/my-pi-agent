/**
 * The bus as this machine reads it off the disk: one pass, one answer, nothing cached.
 *
 * Split out of `roster.ts` (#1286): that module is the rule — who is on the bus, what state a record
 * is in, which record a name addresses — and this is the I/O the rule is asked of. The two are
 * separate because a caller that only asks `rosterStateOf` should not pay for the reader: 40-odd
 * files import the facts, and eleven read the disk.
 *
 * A record's `pid` is read only when it is the shape a pid has, a missing directory is an answer
 * rather than an error (no session ever joined reads differently from an empty bus), and a field
 * this reader does not trust is dropped rather than passed on. The liveness rule itself is not
 * here — `recordFacts` and `rosterStateOf` are the facts half's — so this module reads and shapes,
 * and `roster.ts` decides.
 */

import { join } from "node:path";
import { formatAge } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { SessionDetails } from "./details.ts";
import type { HostRecord } from "./hosts.ts";
import type { OverdueAsks, WaitingPage } from "./ledger.ts";
import { recordFacts, rosterStateOf, type RosterSession } from "./roster.ts";

/** A record's pid, read only when it is the shape a pid has. */
function pidOf(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** One record as this reader parsed it, before the ledger turns it into a row. */
interface RecordedSession {
	id: string;
	label: string;
	mode: string;
	startedAt?: number;
	lastSeen: number;
	/** The message ids its cursor names, which is what its inbox count subtracts. */
	told: string[];
	pid?: number;
	startToken?: string;
	turnAt?: number;
	watching?: { armed: boolean; wake: boolean };
	/** The machine the record named, when it named one. */
	host?: string;
	/** The extensions' block, carried and never interpreted. */
	details?: SessionDetails;
}

/** The bus as the page draws it: who is on it, what is waiting on it, and the machines behind both. */
export interface TeamRead {
	/** `undefined` when the bus has never been used in this repository. */
	roster: RosterSession[] | undefined;
	/** The mail that same read found, so a page pays no second pass for it. */
	waiting: WaitingPage;
	/**
	 * The machine entries under `hosts/`: every machine that has written here, this one included.
	 *
	 * Carried beside the rows because a machine is a different fact from a session — it outlives
	 * every record it wrote, which is what lets a page say "last seen 3h ago" about a peer whose
	 * sessions have all been pruned.
	 */
	hosts?: HostRecord[];
}

/** What one read of the bus needs beyond the directory. */
export interface TeamReadOptions {
	/**
	 * This machine's host id, so a record's machine can be judged at the read.
	 *
	 * Absent is a caller that cannot name its own machine: every record that names a host is then
	 * foreign to it, because a record it cannot vouch for must not be judged by a local pid.
	 */
	host?: string;
}

/**
 * Every session the bus has recorded for one repository, or `undefined` when the bus
 * has never been used here.
 *
 * One file that does not parse is skipped rather than thrown: a roster with three
 * good sessions is worth more than an error about the fourth.
 *
 * The mail number comes from the ledger in `session-mail.ts`, the one reader of "written and not
 * told", so a row, a chip and a queue cannot count one inbox differently.
 */
export async function readRoster(dir: string, options: TeamReadOptions = {}): Promise<RosterSession[] | undefined> {
	return (await readTeam(dir, options)).roster;
}

/**
 * The roster and the waiting queue from one pass over the bus.
 *
 * A page draws both every second, and both come from the same inboxes: reading the records here
 * and then walking every inbox twice is what this shape exists to stop. The mail module is loaded
 * by the call rather than by the import, because every entry that shows a teammate also imports
 * this file, and the ledger is only needed once one is drawn.
 */
export async function readTeam(dir: string, options: TeamReadOptions = {}): Promise<TeamRead> {
	const records = await readRecords(dir);
	if (records === undefined) return { roster: undefined, waiting: { messages: [], replies: new Set<string>() } };
	const ledgerFiles = await import("./ledger.ts");
	const { readHosts } = await import("./hosts.ts");
	const [ledger, hosts] = await Promise.all([
		ledgerFiles.readMailLedger(
			dir,
			records.map((record) => ({ id: record.id, label: record.label, told: record.told })),
		),
		// The machines come from the same pass as the rows a page draws: one directory read, and a
		// host that arrived since the last frame is part of the frame that draws it.
		readHosts(dir),
	]);
	const now = Date.now();
	const until = now - ledgerFiles.ASK_BOUND_MS;
	// The askers an answer could still reach: a record the bus holds and its process has not taken. A
	// `quiet` session counts — it may read its inbox at its next turn — and a `gone` one does not.
	const alive = new Set(
		records
			.filter((record) => rosterStateOf(recordFacts(record, options.host), now) !== "gone")
			.map((record) => record.id),
	);
	return {
		roster: records
			.map((record) =>
				rosterRow(
					record,
					ledgerFiles.untoldIn(ledger, record.id),
					ledgerFiles.refusedIn(ledger, record.id),
					ledgerFiles.overdue(ledger, record.id, until, alive),
					recordFacts(record, options.host).foreign === true,
					now,
				),
			)
			.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)),
		waiting: ledgerFiles.mailOf(ledger),
		...(hosts.length === 0 ? {} : { hosts }),
	};
}

/**
 * Every record on disk, parsed once, or `undefined` when the bus has never recorded one.
 *
 * `undefined` and `[]` are different answers — a machine where the bus was never used, and a bus
 * whose sessions have all gone — so the walk reports a directory that is not there, and the
 * distinction survives the shared parser.
 *
 * This reader requires what the bus requires: since #992 one writer holds the record, so a file
 * missing `pid`, `cwd`, `repoRoot` or `startedAt` is not one this build wrote. A row it cannot
 * read is not drawn, which is the same answer the bus gives — the two readers agreeing about
 * which files are sessions is the point of them sharing this walk.
 */
async function readRecords(dir: string): Promise<RecordedSession[] | undefined> {
	const { MEMBERS_DIR_NAME } = await import("./layout.ts");
	const { parseSessionRecord, seenOf } = await import("./record.ts");
	const { watchingOf } = await import("./mail.ts");
	const { readDocuments } = await import("@gavin-hu/pi-bytefly/lib/host/files.ts");
	const { records, missing } = await readDocuments(join(dir, MEMBERS_DIR_NAME), parseSessionRecord);
	if (missing) return undefined;
	return records.map((record) => {
		const watching = watchingOf(record.watching);
		const pid = pidOf(record.pid);
		return {
			id: record.id,
			label: record.label,
			mode: record.mode,
			startedAt: record.startedAt,
			lastSeen: record.lastSeen,
			told: seenOf(record.seenMail) ?? [],
			...(pid === undefined ? {} : { pid }),
			...(record.startToken === undefined || record.startToken === "" ? {} : { startToken: record.startToken }),
			...(typeof record.turnAt === "number" && Number.isFinite(record.turnAt) ? { turnAt: record.turnAt } : {}),
			...(watching === undefined ? {} : { watching }),
			...(record.host === undefined || record.host === "" ? {} : { host: record.host }),
			...(record.details === undefined ? {} : { details: record.details }),
		};
	});
}

/** One record as the page's row: what it says, how much mail it is owed, and what it cannot read. */
function rosterRow(
	record: RecordedSession,
	mail: number,
	refused: readonly string[],
	overdue: OverdueAsks | undefined,
	foreign: boolean,
	now: number,
): RosterSession {
	return {
		id: record.id,
		label: record.label,
		mode: record.mode,
		startedAt: record.startedAt,
		lastSeen: record.lastSeen,
		mail,
		...(overdue === undefined
			? {}
			: {
					overdue: {
						count: overdue.count,
						age: formatAge(now, overdue.since),
						...(overdue.gone === 0 ? {} : { gone: overdue.gone }),
					},
				}),
		...(record.host === undefined ? {} : { host: record.host }),
		...(foreign ? { foreign: true as const } : {}),
		...(refused.length === 0 ? {} : { refused }),
		...(record.pid === undefined ? {} : { pid: record.pid }),
		...(record.startToken === undefined ? {} : { startToken: record.startToken }),
		...(record.turnAt === undefined ? {} : { turnAt: record.turnAt }),
		...(record.watching === undefined ? {} : { watching: record.watching }),
		...(record.details === undefined ? {} : { details: record.details }),
	};
}

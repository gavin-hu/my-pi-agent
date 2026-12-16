/**
 * The team's half of the session document: which pane a record names, and the claims a reader draws.
 *
 * `lib/record/session/record.ts` holds the shared seam every bus reader needs — the record's own
 * shape and parser. A pane belongs to a record, and a claim belongs to a session, but only the team
 * extension asks which process a record names or who owns a claim, so those shapes and their
 * projections live here beside the doors that read them (#1825).
 *
 * Value-only: a parser answers a record or `undefined`, and no reader here opens a file.
 */

import type { SessionRecord } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";

/**
 * Who owns a record: the process that wrote it.
 *
 * A record belongs to a *pane* — one Pi process in one terminal — not to the transcript it was
 * filed under. The transcript is replaced inside a process by a `/new`, the extension runtime is
 * replaced inside it by a `/reload`, and neither is a different pane: the row's id, its name, its
 * claims and its inbox stay that process's. Only a process's death ends it.
 *
 * The three fields are the row's own, so a record already on disk needs no migration to answer
 * this: `pid` is required, and `host` and `startToken` are read when the build that wrote them
 * could name one. The bus writes them at a join and judges every later start by them.
 */
export interface Pane {
	pid: number;
	/** The machine that wrote the row; absent is a build that had one notion of "here". */
	host?: string;
	/** The process's start time, when the platform can answer it: the one fact a reused pid cannot fake. */
	startToken?: string;
}

/** The pane a record names as its own. */
export function paneOf(record: Pick<SessionRecord, "pid" | "host" | "startToken">): Pane {
	return {
		pid: record.pid,
		...(record.host === undefined ? {} : { host: record.host }),
		...(record.startToken === undefined ? {} : { startToken: record.startToken }),
	};
}

/**
 * Whether two panes are the same process — the question a start asks of a row before it adopts one.
 *
 * Three facts, and the two optional ones are evidence only where both sides can answer: a machine
 * names both rows it wrote, and a platform that cannot read a start time leaves it out. A side
 * with no evidence is not a difference, so an absent `host` or `startToken` is skipped rather than
 * failed — the pid still has to match, which is the same trust `unregister` puts in a row it is
 * about to remove. A host or a token that *is* present on both sides and differs is decisive: that
 * row is another process's, and adopting it would hand one pane another's mail, claims and card.
 */
export function samePane(left: Pane, right: Pane): boolean {
	if (left.pid !== right.pid) return false;
	if (left.host !== undefined && right.host !== undefined && left.host !== right.host) return false;
	return left.startToken === undefined || right.startToken === undefined || left.startToken === right.startToken;
}

/** One path claimed by one session. */
export interface ClaimRecord {
	path: string;
	owner: string;
	ownerLabel: string;
	at: number;
	/** The machine that made it, and what tells a foreign claim from one to hold someone to. */
	host?: string;
}

/** One claim, parsed the same way: four fields required, the machine dropped when it is not one. */
export function parseClaimRecord(value: unknown): ClaimRecord | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const entry = value as Record<string, unknown>;
	const { path, owner, ownerLabel, at } = entry;
	if (
		typeof path !== "string" ||
		typeof owner !== "string" ||
		typeof ownerLabel !== "string" ||
		typeof at !== "number"
	) {
		return undefined;
	}
	return { path, owner, ownerLabel, at, ...(typeof entry.host === "string" ? { host: entry.host } : {}) };
}

/**
 * Claims as a reader draws them: each ownerLabel is the label its owner's record holds now,
 * falling back to the one the claim captured when no record names that id — the offline reader's
 * only name, which is why the file keeps it.
 */
export function claimsWithLiveLabels<T extends { owner: string; ownerLabel: string }>(
	claims: readonly T[],
	records: readonly Pick<SessionRecord, "id" | "label">[],
): T[] {
	const labels = new Map(records.map((record) => [record.id, record.label]));
	return claims.map((claim) => {
		const label = labels.get(claim.owner);
		return label === undefined || label === claim.ownerLabel ? claim : { ...claim, ownerLabel: label };
	});
}

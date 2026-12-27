/**
 * Snapshot storage: metadata encoding, ref-backed listing, and the sweep that
 * keeps the namespace to what this build can read.
 *
 * Each snapshot is a commit under `refs/pi/rewind/<id>`. The metadata line in
 * the commit body is the source of truth; a malformed message is skipped rather
 * than trusted, so one bad object cannot break the list. A skipped ref is not
 * lost, though: the sweep deletes it, because a ref nothing can list is a ref
 * nothing else will ever collect.
 */

import { commitMessages, deleteRef, listRefs, type RunGit } from "./git.ts";
import type { Snapshot, SnapshotReason } from "../types.ts";

/** Prefix of the metadata line in a snapshot commit body. */
export const META_MARKER = "pi-rewind: ";

/**
 * Metadata schema version. Any change to the shape below bumps it: a ref of
 * another version is not listed, and one of an older version is swept.
 */
export const META_VERSION = 3;

const REASONS: readonly SnapshotReason[] = ["auto", "pre-restore"];

/** Full ref name for a snapshot id. */
export function refFor(namespace: string, id: string): string {
	return `${namespace}/${id}`;
}

/** Id encoded in a ref name under `namespace`, or undefined when it is not one. */
export function idFromRef(namespace: string, ref: string): string | undefined {
	const prefix = `${namespace}/`;
	return ref.startsWith(prefix) && ref.length > prefix.length ? ref.slice(prefix.length) : undefined;
}

/**
 * Whether a snapshot was taken from `root`. `refs/pi/rewind/*` lives in the
 * shared git directory, so every worktree's snapshots are listed together and
 * must be filtered back to the current root before they are offered or used.
 */
export function belongsToRoot(snapshot: Pick<Snapshot, "root">, root: string): boolean {
	return snapshot.root === root;
}

/** The metadata stored in the commit body (everything except derived ref/commit). */
export type SnapshotMeta = Omit<Snapshot, "ref" | "commit"> & { v: number };

/** Commit message for a snapshot: a short subject plus the metadata line. */
export function encodeMessage(snapshot: SnapshotMeta): string {
	return [`snapshot ${snapshot.id}`, "", META_MARKER + JSON.stringify(snapshot)].join("\n");
}

/** What one commit body holds: a snapshot this build can use, or a reason it cannot. */
type ParsedMessage =
	| { verdict: "current"; meta: SnapshotMeta }
	| { verdict: "older" | "newer" }
	| { verdict: "malformed" }
	| { verdict: "unmarked" };

function readMessage(message: string): ParsedMessage {
	const line = message.split("\n").find((candidate) => candidate.startsWith(META_MARKER));
	// A commit without the marker is not a rewind snapshot: keep it even under a
	// namespace that overlaps someone else's refs. Only a marked body can be stale.
	if (!line) return { verdict: "unmarked" };
	let raw: unknown;
	try {
		raw = JSON.parse(line.slice(META_MARKER.length));
	} catch {
		return { verdict: "malformed" };
	}
	if (!raw || typeof raw !== "object") return { verdict: "malformed" };
	const version = (raw as { v?: unknown }).v;
	if (typeof version !== "number") return { verdict: "malformed" };
	if (version !== META_VERSION) return { verdict: version < META_VERSION ? "older" : "newer" };
	return isMeta(raw) ? { verdict: "current", meta: raw } : { verdict: "malformed" };
}

/** The metadata line from a commit body, or undefined unless this build can use it. */
export function parseMessage(message: string): SnapshotMeta | undefined {
	const parsed = readMessage(message);
	return parsed.verdict === "current" ? parsed.meta : undefined;
}

function isMeta(value: unknown): value is SnapshotMeta {
	if (!value || typeof value !== "object") return false;
	const meta = value as Partial<SnapshotMeta>;
	return (
		typeof meta.id === "string" &&
		meta.id.length > 0 &&
		typeof meta.head === "string" &&
		typeof meta.root === "string" &&
		typeof meta.timestamp === "number" &&
		typeof meta.clean === "boolean" &&
		typeof meta.includeUntracked === "boolean" &&
		typeof meta.sessionId === "string" &&
		(meta.entryId === null || typeof meta.entryId === "string") &&
		(meta.prompt === undefined || typeof meta.prompt === "string") &&
		REASONS.includes(meta.reason as SnapshotReason)
	);
}

/** What this build makes of one ref under the namespace. */
export type RefVerdict = "current" | "older" | "newer" | "malformed" | "unmarked" | "unread";

/** One ref under the namespace, with what this build can make of it. */
export type StoredRef = { ref: string; commit: string } & (
	| { verdict: "current"; snapshot: Snapshot }
	| { verdict: Exclude<RefVerdict, "current"> }
);

export interface ListOptions {
	/** Only return snapshots whose recorded root matches. */
	root?: string;
}

/**
 * Every ref under `namespace`, each with what this build can make of it.
 *
 * The one read of the namespace: the listing and the sweep both filter this, so
 * a ref the listing forgives is a ref the sweep knows about. A commit whose
 * message could not be read at all is `unread` rather than `malformed`, because
 * one unreadable object fails the whole batch and is not evidence of a bad
 * message. A body with no marker line is `unmarked` and never swept.
 */
export async function readStoredRefs(runGit: RunGit, cwd: string, namespace: string): Promise<StoredRef[]> {
	const refs = await listRefs(runGit, cwd, namespace);
	if (refs.size === 0) return [];

	const entries = [...refs.entries()].map(([ref, commit]) => ({ ref, commit }));
	const messages = await commitMessages(
		runGit,
		cwd,
		entries.map((entry) => entry.commit),
	);

	return entries.map((entry): StoredRef => {
		const message = messages.get(entry.commit);
		if (message === undefined) return { ...entry, verdict: "unread" };
		const parsed = readMessage(message);
		if (parsed.verdict !== "current") return { ...entry, verdict: parsed.verdict };
		// Trust the ref for identity, so a rewritten message cannot alias another ref.
		const id = idFromRef(namespace, entry.ref) ?? parsed.meta.id;
		return { ...entry, verdict: "current", snapshot: { ...parsed.meta, id, ref: entry.ref, commit: entry.commit } };
	});
}

/** All valid snapshots under `namespace`, newest first. */
export async function listSnapshots(
	runGit: RunGit,
	cwd: string,
	namespace: string,
	options: ListOptions = {},
): Promise<Snapshot[]> {
	const snapshots: Snapshot[] = [];
	for (const record of await readStoredRefs(runGit, cwd, namespace)) {
		if (record.verdict !== "current") continue;
		if (options.root !== undefined && !belongsToRoot(record.snapshot, options.root)) continue;
		snapshots.push(record.snapshot);
	}
	snapshots.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id));
	return snapshots;
}

/** Delete the given refs. Failures are reported as a count, not thrown. */
export async function deleteRefs(runGit: RunGit, cwd: string, refs: readonly string[]): Promise<number> {
	let removed = 0;
	for (const ref of refs) {
		try {
			await deleteRef(runGit, cwd, ref);
			removed += 1;
		} catch {
			// A ref deleted by a concurrent session is fine to ignore.
		}
	}
	return removed;
}

/** Delete the given snapshots' refs; a count, not a throw. */
export function deleteSnapshots(runGit: RunGit, cwd: string, snapshots: Snapshot[]): Promise<number> {
	return deleteRefs(
		runGit,
		cwd,
		snapshots.map((snapshot) => snapshot.ref),
	);
}

/**
 * The verdicts a sweep deletes. A ref a newer rewind wrote is kept, so a
 * downgrade cannot destroy it; `unread` is kept, because a failed read is not a
 * failed message; `unmarked` is kept, because a commit without the marker is
 * not one of ours at all.
 */
const STALE_VERDICTS: ReadonlySet<RefVerdict> = new Set(["older", "malformed"]);

/** Delete only marked stale rewind refs; returns the count. */
export async function sweepStaleRefs(runGit: RunGit, cwd: string, namespace: string): Promise<number> {
	const stale = (await readStoredRefs(runGit, cwd, namespace)).filter((record) => STALE_VERDICTS.has(record.verdict));
	return deleteRefs(
		runGit,
		cwd,
		stale.map((record) => record.ref),
	);
}

/** Delete the oldest snapshots for `root` beyond `max`; returns the count. */
export async function pruneSnapshots(
	runGit: RunGit,
	cwd: string,
	namespace: string,
	max: number,
	root: string,
): Promise<number> {
	const snapshots = await listSnapshots(runGit, cwd, namespace, { root });
	if (snapshots.length <= max) return 0;
	return deleteSnapshots(runGit, cwd, snapshots.slice(max));
}

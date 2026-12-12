/**
 * Live status for the browse pages.
 *
 * A page that stays open holds one event stream; this module builds the snapshot it
 * is sent, and the registry in `lib/surface/stream` sends it on the cadence the mount
 * asks for. A tick costs one `git status` and one `git diff --stat`: the providers'
 * 2 s memo only coalesces a tick with a page render in the same window, so the
 * cadence is what bounds the reads. Every read failure degrades to `null`: a status
 * feed must never be able to fail a page or the server that serves it.
 *
 * Nothing here opens a socket or keeps a clock: a snapshot is a value, so the whole
 * feed is tested without either.
 */

import { changeDirs } from "@gavin-hu/pi-bytefly/lib/surface/diff/status.ts";
import type { DiffList, GitDiffProvider, GitStatus, GitStatusProvider } from "../../diff/repo.ts";
import { changeRevision } from "./rev.ts";

/**
 * The changed-path index the pages render from: the totals the changes chip
 * prints and the paths the tree and listing mark.
 */
export interface ChangeIndex {
	/** Changed paths in the scope. */
	count: number;
	/** Added lines in the scope. */
	insertions: number;
	/** Removed lines in the scope. */
	deletions: number;
	/** Changed files, root-relative. */
	files: ReadonlySet<string>;
	/** Directories that contain a changed file. */
	dirs: ReadonlySet<string>;
}

/** The marker/totals index a change list yields. */
export function changeIndexOf(list: DiffList): ChangeIndex {
	return {
		count: list.files.length,
		insertions: list.insertions,
		deletions: list.deletions,
		files: new Set(list.files.map((file) => file.rel)),
		dirs: changeDirs(list.files),
	};
}

/** A change index as it goes over the wire: sets become ordered lists. */
export interface LiveChanges {
	count: number;
	insertions: number;
	deletions: number;
	files: string[];
	dirs: string[];
	/**
	 * Identity of this change set, counts included. A page that painted the same
	 * revision repaints nothing when the next frame arrives.
	 */
	rev: string;
}

/** A change index as it goes over the wire, with its revision. */
function changesOf(index: ChangeIndex): LiveChanges {
	const changes = {
		count: index.count,
		insertions: index.insertions,
		deletions: index.deletions,
		files: [...index.files].sort(),
		dirs: [...index.dirs].sort(),
	};
	return { ...changes, rev: changeRevision(changes) };
}

/** One status frame's payload. */
export interface LiveSnapshot {
	/** How long the server has been listening, in ms. */
	uptimeMs: number;
	/** Requests the server has answered so far, this one included. */
	requests: number;
	/** Branch or detached head, or `null` outside a repository. */
	git: GitStatus | null;
	/** Uncommitted changes against `HEAD`, or `null` when unavailable. */
	changes: LiveChanges | null;
}

/** The snapshot a streamed frame is built from. */
export interface LiveStatusSource {
	snapshot(): Promise<LiveSnapshot>;
}

export interface LiveStatusOptions {
	/** Read-only git context; omitted when the page has none. */
	git?: GitStatusProvider;
	/** Read-only change list; omitted when the change chrome is off. */
	diff?: GitDiffProvider;
	/** When the server started listening, in ms. */
	startedAt: number;
	/** Requests answered so far, read per snapshot. */
	requests: () => number;
	/** Wall-clock seam; defaults to the real clock. */
	now?: () => number;
}

/** Read a provider, turning a rejection or an absent value into `null`. */
async function settled<T>(read: () => Promise<T | undefined>): Promise<T | null> {
	try {
		return (await read()) ?? null;
	} catch {
		return null;
	}
}

/**
 * Build the status source for one server. `snapshot` never rejects: a
 * non-repository, a failed git call, or a timeout simply leaves that field
 * `null`, and the page keeps whatever it last showed.
 */
export function createLiveStatus(options: LiveStatusOptions): LiveStatusSource {
	const now = options.now ?? (() => Date.now());
	const diff = options.diff;
	return {
		async snapshot() {
			const at = now();
			const git = options.git ? await settled(options.git) : null;
			const list = diff ? await settled(() => diff.list("head")) : null;
			const index = list ? changeIndexOf(list) : null;
			return {
				at,
				uptimeMs: Math.max(0, at - options.startedAt),
				requests: options.requests(),
				git,
				changes: index ? changesOf(index) : null,
			};
		},
	};
}

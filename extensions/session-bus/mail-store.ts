/**
 * The bus's mail, as files: paging an inbox, discarding what a person clears, and ending what the
 * message TTL has taken. Counting is not here — `lib/shared/session/mail.ts`'s ledger is the one reader of
 * "written and not told", so a number and the queue it describes agree.
 *
 * Split out of `store.ts` when that module reached the line bar, and reached through a deferred
 * import rather than a static one — that entry has exactly the static module budget it is allowed,
 * and one more evaluation fails `test/dependencies.test.ts`. Nothing here imports a module of this
 * extension: the layout and the writes come from `lib/shared/session/layout.ts` and `lib/kernel/core/files.ts`, which
 * the entry loads anyway, so this file is loaded only when the first read needs it.
 *
 * Pure I/O over one directory, as the store is: no state of its own, and no clock but the one a
 * caller passes in.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeLine } from "../../lib/kernel/core/text.ts";
import { busPaths, storedName } from "../../lib/shared/session/layout.ts";
import { dropIfEmpty, JSON_SUFFIX, listJson, readJsonAs } from "../../lib/kernel/core/files.ts";
import { type BusMessage, isBusMessage, listMessages } from "../../lib/shared/session/mail.ts";
import type { BusStore } from "./store.ts";
import type { CursorSource, DiscardResult, KeptMail, PeekOptions } from "./types.ts";

/**
 * The message id a file name holds.
 *
 * It lives here, beside its only caller, rather than with the readers in `lib/shared/session/mail.ts`
 * where it started: this is the one use of the bus's suffix that is synchronous, so a static
 * import of `lib/shared/session/layout.ts` would keep the whole file layer in the registration graph of
 * every entry that loads the mail readers — which is the edge that module's deferral removes.
 * Do not move it back for tidiness: the module it would return to cannot defer the constant.
 */
export const idOfFile = (name: string): string => name.slice(0, -JSON_SUFFIX.length);

/** The half of the store that owns the inboxes. */
export type MailStore = Pick<BusStore, "peek"> & {
	/**
	 * End the mail past its TTL, in this session's inbox and in the ones no record holds — with the
	 * held inboxes given, because the records are the store's to read and this module never loads it.
	 */
	pruneMail(input: { now: number; messageTtlMs: number; own: string }, held: ReadonlySet<string>): Promise<void>;
	/**
	 * Remove the mail `ids` name from this session's inbox and from the inboxes no record holds — with
	 * the holders given, because the records are the store's to read and this module never loads
	 * `store.ts`.
	 *
	 * `own` is the inbox this session reads, absent for a pane that has only read the bus: it has no
	 * mail of its own to clear, and the copies nobody holds are not a member's to be unable to end.
	 */
	discard(input: { ids: readonly string[]; own?: string }, held: ReadonlyMap<string, string>): Promise<DiscardResult>;
};

/** The sweep that clears the temp files a crashed writer leaves, which the store owns the one
 * `import()` of: this file defers no module of its own, so the entry has one literal per target (#1211). */
export type TempSweep = () => Promise<typeof import("../../lib/shared/session/temps.ts")>;

/** Create the mail family over one repository's bus directory. */
export function createMailStore(dir: string, tempSweep: TempSweep): MailStore {
	const paths = busPaths(dir);
	const inboxRoot = paths.inbox;
	const inboxDir = paths.inboxOf;

	/**
	 * Where a page starts: one past the first cursor the inbox still holds, and which one that was.
	 *
	 * The ids are compared against file names, so a candidate costs no read. A cursor nobody holds is
	 * a stale position rather than a failure — the mail moved: a person's `x`, the TTL, or an id that
	 * names a copy filed in another session's inbox — so the answer is the front, and the caller
	 * decides what to say about it.
	 */
	function locate(
		names: readonly string[],
		candidates: readonly (readonly ["after" | "resume", string | undefined])[],
	): { from: number; cursor: CursorSource } {
		for (const [cursor, candidate] of candidates) {
			if (candidate === undefined) continue;
			const at = names.findIndex((name) => idOfFile(name) === candidate);
			if (at >= 0) return { from: at + 1, cursor };
		}
		return { from: 0, cursor: "front" };
	}

	/**
	 * Up to `limit` messages from a recipient's inbox, oldest first, from `after` when it is given.
	 *
	 * The front is the queue, not a detail: with no cursor a page starts there, and the caller names
	 * the ids it already has (`known`) to read on past them. An `after` is a cursor instead of a set
	 * — the id the last page ended on, found in `locate`'s scan — so a backlog is reachable one page
	 * at a time however deep it is. The order is when the mail arrived, not the clock the sender
	 * stamped it with, so no peer's clock decides where its mail sits. A file name holds the id, so
	 * both the skip and the cursor cost no read.
	 *
	 * A cursor the inbox no longer holds is a fact, not a failure: the mail it named moved out from
	 * under the caller — a person's `x`, the TTL, or an id naming a copy filed in another session's
	 * inbox — so the walk tries `resumeFrom` next, which is the row the caller's own last page
	 * printed, and starts at the front when neither resolves. The answer says which one it used, and
	 * the door says so in one line: refusing here costs the caller the page it should have had.
	 *
	 * Three questions, one each: where the page starts ({@link locate}), what it holds ({@link walk}),
	 * and how much is left ({@link count}) — the last being the number the tail prints. Nothing here
	 * deletes: a read keeps every file, so a second read shows them again.
	 */
	async function readMessages(
		directory: string,
		names: readonly string[],
		options: PeekOptions,
	): Promise<{ messages: BusMessage[]; unreadable: string[]; remaining: number; cursor: CursorSource }> {
		const { limit, known, after, resumeFrom } = options;
		const { from, cursor } = locate(names, [
			["after", after],
			["resume", resumeFrom],
		]);
		const { messages, unreadable, last } = await walk(directory, names, from, limit, known);
		return { messages, unreadable, remaining: count(names, last, { known, unreadable }), cursor };
	}

	/**
	 * The page itself: up to `limit` readable messages from `from`, and the names it could not read.
	 *
	 * `last` is the position the walk stopped at, and it starts one *before* the first candidate — so a
	 * page that returned nothing is an ordinary position rather than a sentinel, and {@link count} never
	 * has to ask where the walk began. In the order it walked: the page a read shows is the front of the
	 * inbox, and a message's own `at` cannot reorder it after the fact.
	 *
	 * The walk stops at `limit` messages, so the names it reports are the ones it reached: a refusal
	 * behind a full page is named once the caller pages past the front. Reading every name to find
	 * one would cost the whole backlog on every poll, which is the read this store exists to page. A
	 * limit of zero walks nothing: the page is decided before the front is read, not after it.
	 *
	 * Nothing is removed, and a file this build cannot validate is named back to the caller instead: it
	 * may be mail a newer build can read — a renamed field, a stricter guard — and destroying it on the
	 * way past is how one build's parser silently eats another's message. The message TTL ends it
	 * through its mtime, so nothing it cannot read accumulates.
	 */
	async function walk(
		directory: string,
		names: readonly string[],
		from: number,
		limit: number,
		known: ReadonlySet<string> | undefined,
	): Promise<{ messages: BusMessage[]; unreadable: string[]; last: number }> {
		const messages: BusMessage[] = [];
		const unreadable: string[] = [];
		// The last file the page returned, by position: the files after it are what is left. A page that
		// returned nothing stopped where it began, which `from - 1` says without a sentinel of its own.
		let last = from - 1;
		for (let index = from; index < names.length; index += 1) {
			if (messages.length >= limit) break;
			const name = names[index] as string;
			if (known?.has(idOfFile(name))) continue;
			const path = join(directory, name);
			const message = readJsonAs(path, isBusMessage);
			if (!message) {
				// Flattened at the read: the name is a peer's file, and the sentence that prints it
				// is the one body the page splices, so it may not sanitise for itself.
				unreadable.push(sanitizeLine(name));
				continue;
			}
			messages.push(message);
			last = index;
		}
		return { messages, unreadable, last };
	}

	/**
	 * The mail left after the last file the page reached, as a later call can still show it.
	 *
	 * The walk's {@link walk} `last` is a position and nothing else, so a page that returned nothing has
	 * one too — `from - 1` — and no path needs a branch. Two kinds of name stop counting: the ids the
	 * caller already has, which the walk skipped and would skip again, and the ones this page could not
	 * read, which it already named and no later page can show. Counting either promises a page that
	 * paging cannot deliver (#1316).
	 *
	 * Names cost no read: this is the list `listMessages` already produced. A file the walk never reached
	 * still counts, because whether it can be read is only knowable by opening it — and the whole-backlog
	 * read is the one cost this store exists to avoid. The comparison flattens each name the way the walk
	 * stored its own, since `sanitizeLine` is idempotent.
	 */
	function count(
		names: readonly string[],
		last: number,
		left: { known?: ReadonlySet<string>; unreadable: readonly string[] },
	): number {
		const refused = new Set(left.unreadable);
		let remaining = 0;
		for (let index = last + 1; index < names.length; index += 1) {
			const name = names[index] as string;
			if (left.known?.has(idOfFile(name)) || refused.has(sanitizeLine(name))) continue;
			remaining += 1;
		}
		return remaining;
	}

	/**
	 * End the mail in one inbox that is older than `cutoffMs`, and answer how many files went.
	 *
	 * One body for both doors that remove mail by age: the heartbeat's TTL sweep, over this session's
	 * inbox and every inbox no record holds, and `clean`, which takes one inbox and a cutoff a person
	 * chose. A file with no readable `at` has no clock of its own, so its mtime is the one it gets:
	 * the cutoff still ends mail this build cannot read instead of keeping it forever.
	 */
	async function sweepInbox(directory: string, at: number, cutoffMs: number): Promise<number> {
		let removed = 0;
		for (const file of await listJson(directory)) {
			const path = join(directory, file);
			const message = readJsonAs(path, isBusMessage);
			const written = message
				? message.at
				: await stat(path).then(
						(info) => info.mtimeMs,
						() => at,
					);
			if (at - written <= cutoffMs) continue;
			await rm(path, { force: true });
			removed++;
		}
		// The sweep is the store's to load: it hands this family the thunk rather than a literal (#1211).
		await (await tempSweep()).dropStaleTemps(directory);
		await dropIfEmpty(directory);
		return removed;
	}

	return {
		async peek(id, options) {
			const directory = inboxDir(id);
			const names = await listMessages(directory);
			const { messages, unreadable, remaining, cursor } = await readMessages(directory, names, options);
			return { mail: messages, unread: new Set(names.map(idOfFile)), unreadable, remaining, cursor };
		},

		/**
		 * Discard the mail `ids` name: this session's own, and the copies no record holds.
		 *
		 * Attribution is the store's own: an inbox is filed under the hash of its recipient's id, so
		 * hashing each record's id is the whole answer to "does anybody hold this mail" — no field a
		 * message could lie about, and no need to invert the hash of a directory's name. It is read
		 * by the caller at the delete rather than by the one that listed the mail: a session that
		 * resumed in between holds its mail again, and a listing is stale the moment its person reads
		 * it.
		 *
		 * Another record's inbox is refused and handed back with its holder's label. That is the one
		 * guard this door needs, because a mistaken id would otherwise destroy mail its session can
		 * still read; nothing else on the bus is this destructive and irreversible. This session's own
		 * inbox is not "another record's": it is the mail the person is looking at.
		 */
		async discard(
			{ ids, own }: { ids: readonly string[]; own?: string },
			held: ReadonlyMap<string, string>,
		): Promise<DiscardResult> {
			const wanted = new Set(ids);
			const discarded: string[] = [];
			const kept: KeptMail[] = [];
			if (wanted.size === 0) return { discarded, kept };
			// No `own` is a caller that reads the bus without being on it: its own inbox is nobody's yet,
			// and every inbox is then judged by its holder, which is the guard the rest of this needs.
			const mine = own === undefined ? undefined : storedName(own);
			const holders = new Map([...held].map(([id, label]) => [storedName(id), label]));
			for (const name of await readdir(inboxRoot).catch(() => [] as string[])) {
				const directory = join(inboxRoot, name);
				const holder = name === mine ? undefined : holders.get(name);
				let removed = false;
				for (const file of await listJson(directory)) {
					const id = idOfFile(file);
					if (!wanted.has(id)) continue;
					if (holder !== undefined) {
						if (!kept.some((entry) => entry.id === id)) kept.push({ id, reason: "held", holder });
						continue;
					}
					await rm(join(directory, file), { force: true });
					removed = true;
					if (!discarded.includes(id)) discarded.push(id);
				}
				// An inbox a discard emptied is gone, rather than kept as one empty directory per dead id.
				if (removed) await dropIfEmpty(directory);
			}
			for (const id of wanted) {
				if (!discarded.includes(id) && !kept.some((entry) => entry.id === id)) kept.push({ id, reason: "missing" });
			}
			return { discarded: discarded.sort(), kept: kept.sort((a, b) => a.id.localeCompare(b.id)) };
		},

		async pruneMail(
			{ now: at, messageTtlMs, own }: { now: number; messageTtlMs: number; own: string },
			held: ReadonlySet<string>,
		) {
			const mine = storedName(own);
			for (const name of await readdir(inboxRoot).catch(() => [] as string[])) {
				// This session's inbox, and every inbox no record holds: a live peer's is its own to
				// sweep, which is the ledger's "unheld" rule applied to the clock.
				if (name !== mine && held.has(name)) continue;
				await sweepInbox(join(inboxRoot, name), at, messageTtlMs);
			}
		},
	};
}

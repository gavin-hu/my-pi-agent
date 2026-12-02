/**
 * The bus's mail, as files: paging an inbox, discarding what a person clears, and ending what the
 * message TTL has taken. Counting is not here — `lib/session/mail.ts`'s ledger is the one reader of
 * "written and not told", so a number and the queue it describes agree.
 *
 * Split out of `store.ts` when that module reached the line bar, and reached through a deferred
 * import rather than a static one — that entry has exactly the static module budget it is allowed,
 * and one more evaluation fails `test/dependencies.test.ts`. Nothing here imports a module of this
 * extension: the layout and the writes come from `lib/session/layout.ts` and `lib/core/files.ts`, which
 * the entry loads anyway, so this file is loaded only when the first read needs it.
 *
 * Pure I/O over one directory, as the store is: no state of its own, and no clock but the one a
 * caller passes in.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeLine } from "../../lib/core/text.ts";
import { busPaths, storedName } from "../../lib/session/layout.ts";
import { dropIfEmpty, JSON_SUFFIX, listJson, readJsonAs } from "../../lib/core/files.ts";
import { type BusMessage, isBusMessage, listMessages } from "../../lib/session/mail.ts";
import type { BusStore } from "./store.ts";
import type { CleanResult, DiscardResult, KeptMail, MailScope } from "./types.ts";

/**
 * The message id a file name holds.
 *
 * It lives here, beside its only caller, rather than with the readers in `lib/session/mail.ts`
 * where it started: this is the one use of the bus's suffix that is synchronous, so a static
 * import of `lib/session/layout.ts` would keep the whole file layer in the registration graph of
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
	 * End the mail past the message TTL in the inboxes one scope names.
	 *
	 * `inbox` is this session's own and `unaccounted` is every inbox no record holds — the two halves
	 * the heartbeat sweeps together, on a person's word instead of on the clock.
	 */
	clean(
		input: { now: number; messageTtlMs: number; own: string; scope: MailScope },
		held: ReadonlySet<string>,
	): Promise<CleanResult>;
	/**
	 * Remove the mail `ids` name from this session's inbox and from the inboxes no record holds — with
	 * the holders given, because the records are the store's to read and this module never loads
	 * `store.ts`.
	 */
	discard(input: { ids: readonly string[]; own: string }, held: ReadonlyMap<string, string>): Promise<DiscardResult>;
};

/** Create the mail family over one repository's bus directory. */
export function createMailStore(dir: string): MailStore {
	const paths = busPaths(dir);
	const inboxRoot = paths.inbox;
	const inboxDir = paths.inboxOf;

	/**
	 * Up to `limit` messages from a recipient's inbox, oldest first, from `after` when it is given.
	 *
	 * The front is the queue, not a detail: with no cursor a page starts there, and the caller names
	 * the ids it already has (`known`) to read on past them. An `after` is a cursor instead of a set
	 * — the id the last page ended on, found in this same walk — so a backlog is reachable one page at
	 * a time however deep it is. The order is when the mail arrived, not the clock the sender stamped
	 * it with, so no peer's clock decides where its mail sits. A file name holds the id, so both the
	 * skip and the cursor cost no read.
	 *
	 * A cursor the inbox no longer holds is refused rather than silently read as the front — the page
	 * it would show is the one the caller already has — and refused before anything is marked told,
	 * so a rejected read leaves every cursor where it was. The `remaining` count is the walk's own:
	 * the files strictly after the last message the page returned, which is what a call carrying this
	 * page's cursor reaches and the number the tail prints.
	 *
	 * Nothing here deletes: a read keeps every file, so a second read shows them again. A file this
	 * build cannot validate is named back to the caller instead of being removed: it may be mail a
	 * newer build can read — a renamed field, a stricter guard — and destroying it on the way past
	 * is how one build's parser silently eats another's message. The message TTL ends it through its
	 * mtime, so nothing it cannot read accumulates.
	 *
	 * The walk stops at `limit` messages, so the names it reports are the ones it reached: a refusal
	 * behind a full page is named once the caller pages past the front. Reading every name to find
	 * one would cost the whole backlog on every poll, which is the read this store exists to page. A
	 * limit of zero walks nothing: the page is decided before the front is read, not after it.
	 */
	async function readMessages(
		directory: string,
		names: readonly string[],
		options: { limit: number; known?: ReadonlySet<string>; after?: string },
	): Promise<{ messages: BusMessage[]; unreadable: string[]; remaining: number }> {
		const { limit, known, after } = options;
		const messages: BusMessage[] = [];
		const unreadable: string[] = [];
		const found = after === undefined ? -1 : names.findIndex((name) => idOfFile(name) === after);
		if (after !== undefined && found < 0) {
			throw new Error(
				`the inbox no longer holds ${sanitizeLine(after)}, so there is no page after it — run \`read\` without \`after\` for the front`,
			);
		}
		// The last file the page returned, by position: the files after it are what is left.
		let last = -1;
		for (let index = found + 1; index < names.length; index += 1) {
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
		// In the order it walked: the page a read shows is the front of the inbox, and a message's own
		// `at` cannot reorder it after the fact.
		return { messages, unreadable, remaining: last < 0 ? names.length - found - 1 : names.length - 1 - last };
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
		// Deferred for the same reason `store.ts` defers it: a sweep is not on the registration path.
		await (await import("../../lib/session/temps.ts")).dropStaleTemps(directory);
		await dropIfEmpty(directory);
		return removed;
	}

	return {
		async peek(id, options) {
			const directory = inboxDir(id);
			const names = await listMessages(directory);
			const { messages, unreadable, remaining } = await readMessages(directory, names, options);
			return { mail: messages, unread: new Set(names.map(idOfFile)), unreadable, remaining };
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
			{ ids, own }: { ids: readonly string[]; own: string },
			held: ReadonlyMap<string, string>,
		): Promise<DiscardResult> {
			const wanted = new Set(ids);
			const discarded: string[] = [];
			const kept: KeptMail[] = [];
			if (wanted.size === 0) return { discarded, kept };
			const mine = storedName(own);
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

		/**
		 * End the mail past the message TTL in the inboxes one scope stands for.
		 *
		 * `inbox` is this session's own; `unaccounted` is every inbox no record holds, which is the
		 * other half of what the heartbeat's `pruneMail` sweeps. The count left is read from the files
		 * that stayed, so the sentence a person reads is the next state rather than an echo.
		 */
		async clean(
			{ now: at, messageTtlMs, own, scope }: { now: number; messageTtlMs: number; own: string; scope: MailScope },
			held: ReadonlySet<string>,
		): Promise<CleanResult> {
			const directories =
				scope === "inbox"
					? [inboxDir(own)]
					: (await readdir(inboxRoot).catch(() => [] as string[]))
							.filter((name) => !held.has(name))
							.map((name) => join(inboxRoot, name));
			let removed = 0;
			let left = 0;
			for (const directory of directories) {
				removed += await sweepInbox(directory, at, messageTtlMs);
				left += (await listJson(directory).catch(() => [] as string[])).length;
			}
			return { removed, left };
		},
	};
}

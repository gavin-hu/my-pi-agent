/**
 * The bus's mail, as files: paging an inbox, discarding what a person clears, ending the notes a read
 * told when the section says so, and ending what the message TTL has taken. Counting is not here —
 * `extensions/team/session/mail.ts`'s ledger is the one reader of "written and not told", so a number and the
 * queue it describes agree.
 *
 * The mail store sits beside the bus store under `store/`: this module owns paging and sweeping
 * one inbox, and `bus.ts` owns the session records and the public store facade. The facade loads
 * this module with `import()` because only a read that needs mail pays for it, and nothing here
 * imports a sibling mail module: the layout and the writes come from `extensions/team/session/layout.ts`
 * and `lib/host/files.ts`, which the entry loads anyway.
 *
 * Pure I/O over one directory, as the store is: no state of its own, and no clock but the one a
 * caller passes in.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { busPaths, storedName } from "../../session/layout.ts";
import { JSON_SUFFIX, listJson, readJsonAs } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { dropIfEmpty } from "../../empty-dir.ts";
import { type BusMessage, isBusMessage, listMessages } from "../../session/mail.ts";
import { discardHuman, pruneHuman } from "../../human/human-queue.ts";
import type { MailStore } from "./types.ts";
import type { CursorSource, Direction, DiscardResult, KeptMail, PeekOptions } from "../types.ts";

export type { MailStore } from "./types.ts";

/**
 * The message id a file name holds.
 *
 * It lives here, beside its only caller, rather than with the readers in `extensions/team/session/mail.ts`
 * where it started: this is the one use of the bus's suffix that is synchronous, so a static
 * import of `extensions/team/session/layout.ts` would keep the whole file layer in the registration graph of
 * every entry that loads the mail readers — which is the edge that module's deferral removes.
 * Do not move it back for tidiness: the module it would return to cannot defer the constant.
 */
export const idOfFile = (name: string): string => name.slice(0, -JSON_SUFFIX.length);

/** The sweep that clears the temp files a crashed writer leaves, which the store owns the one
 * `import()` of: this file defers no module of its own, so the entry has one literal per target (#1211). */
export type TempSweep = () => Promise<typeof import("../../session/temps.ts")>;

/** Create the mail family over one repository's bus directory. */
export function createMailStore(dir: string, tempSweep: TempSweep): MailStore {
	const paths = busPaths(dir);
	const inboxRoot = paths.mail;
	const inboxDir = paths.inboxOf;
	const unheldOf = paths.unheldOf;

	/**
	 * The clocks one inbox is swept by: the message TTL, and — for an inbox no record holds — the
	 * grace its mail gets after the death, counted from `diedAt` rather than from when a file landed.
	 */
	interface InboxClock {
		ttlMs: number;
		graceMs: number;
		/** When the record that could read this inbox died; absent while a record still holds it. */
		diedAt?: number;
	}

	/**
	 * Whether one file has waited past its end.
	 *
	 * A `message` and an `event` are a note, so the grace takes them: an hour after the death is enough
	 * for a `/resume` that is coming. An `ask` is a debt and a `handoff` is work, and a file this build
	 * cannot parse might be either — all three wait for the message TTL, because the sweep can decide
	 * an age and not what it is ending.
	 */
	function expired(clock: InboxClock, message: BusMessage | undefined, at: number, written: number): boolean {
		if (at - written > clock.ttlMs) return true;
		if (clock.diedAt === undefined || message === undefined) return false;
		if (message.kind !== "message" && message.kind !== "event") return false;
		return at - clock.diedAt > clock.graceMs;
	}

	/** One inbox's marker: when the record that could read it died, as `markUnheld` wrote it. */
	function isUnheldMarker(value: unknown): value is { at: number } {
		const record = asRecord(value);
		return record !== undefined && typeof record.at === "number" && Number.isFinite(record.at);
	}

	/** One page's start: the field it walks from, and the index it begins at. */
	interface Start {
		field: "after" | "before";
		from: number;
	}

	/**
	 * Where a page starts, which way it walks, and which cursor got it there.
	 *
	 * The cursor the caller named wins, then this session's own position; a cursor nobody holds is a
	 * stale position rather than a failure — the mail moved: a person's `x`, the TTL, or an id that
	 * names a copy filed in another session's inbox. What is left is the newest page, which is also
	 * what a bare read asks for: the tail of the inbox, walked backwards from its last file. That is
	 * the page a session that fell behind needs, and the one this store walked away from before #1392.
	 */
	function locate(names: readonly string[], options: PeekOptions): { start: Start; cursor: CursorSource } {
		const tries: Array<[CursorSource, PeekOptions["cursor"]]> = [
			[options.cursor?.field ?? "after", options.cursor],
			["resume", options.resume],
		];
		for (const [word, candidate] of tries) {
			if (candidate === undefined) continue;
			const at = names.findIndex((name) => idOfFile(name) === candidate.id);
			if (at < 0) continue;
			// `after` starts one past the cursor and walks up; `before` starts one below it and walks down.
			const from = candidate.field === "after" ? at + 1 : at - 1;
			return { start: { field: candidate.field, from }, cursor: word };
		}
		return { start: { field: "before", from: names.length - 1 }, cursor: "newest" };
	}

	/**
	 * Up to `limit` messages from a recipient's inbox, printed from the page's cursor outward.
	 *
	 * A page prints from its cursor away, so the rows nearest the caller are the ones they see: the
	 * newest page is newest-first, an `after` page is oldest-first, and the two are one rule read from
	 * opposite ends. A bare read is the newest page, which is what the pending line asks a session to
	 * answer — an inbox is mostly the session's own history (an ask is written before the act that
	 * answers it), so a page that started at the front returned what was already answered.
	 *
	 * The order is when the mail arrived, not the clock the sender stamped it with, so no peer's
	 * clock decides where its mail sits. A file name holds the id, so the skip and the cursor cost
	 * no read.
	 *
	 * Three questions, one each: where the page starts ({@link locate}), what it holds ({@link walk}),
	 * and how much is left on the side it walked ({@link count}) — the last being the number the tail
	 * prints. Nothing here deletes, so a second read shows the same page; ending what a read told is
	 * `clear`'s, which the door calls once this walk has answered.
	 */
	async function readMessages(
		directory: string,
		names: readonly string[],
		options: PeekOptions,
	): Promise<{
		messages: BusMessage[];
		unreadable: string[];
		remaining: number;
		cursor: CursorSource;
		direction: Direction;
	}> {
		const { limit, known } = options;
		const { start, cursor } = locate(names, options);
		const { messages, unreadable, pending } = await walk(directory, names, start, limit, known);
		return {
			messages,
			unreadable,
			remaining: count(names, pending, { known, unreadable }),
			cursor,
			direction: start.field === "after" ? "newer" : "older",
		};
	}

	/**
	 * The page itself: up to `limit` readable messages from the start, in the direction it walks, and
	 * the names it could not read.
	 *
	 * `pending` is the mail a page the same way has not covered: the files above the walk for an
	 * `after` page, the ones below it for a page that walked back. It is a range rather than a
	 * position, so a page that returned nothing needs no sentinel — the walk stopped where it began.
	 *
	 * The walk stops at `limit` messages, so the names it reports are the ones it reached: a refusal
	 * behind a full page is named once the caller pages past the near end. Reading every name to find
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
		start: Start,
		limit: number,
		known: ReadonlySet<string> | undefined,
	): Promise<{ messages: BusMessage[]; unreadable: string[]; pending: { from: number; to: number } }> {
		const messages: BusMessage[] = [];
		const unreadable: string[] = [];
		const step = start.field === "after" ? 1 : -1;
		// The last file the walk covered; one step behind the start is a walk that covered none.
		let walked = start.from - step;
		for (let index = start.from; index >= 0 && index < names.length; index += step) {
			if (messages.length >= limit) break;
			walked = index;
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
		}
		const pending = step === 1 ? { from: walked + 1, to: names.length } : { from: 0, to: walked };
		return { messages, unreadable, pending };
	}

	/**
	 * The mail left on the page's own side: the files a call that walks the same way can still show.
	 *
	 * Two kinds of name stop counting: the ids the caller already has, which the walk skipped and would
	 * skip again, and the ones this page could not read, which it already named and no later page can
	 * show. Counting either promises a page that paging cannot deliver (#1316).
	 *
	 * Names cost no read: this is the list `listMessages` already produced. A file the walk never reached
	 * still counts, because whether it can be read is only knowable by opening it — and the whole-backlog
	 * read is the one cost this store exists to avoid. The comparison flattens each name the way the walk
	 * stored its own, since `sanitizeLine` is idempotent.
	 */
	function count(
		names: readonly string[],
		range: { from: number; to: number },
		left: { known?: ReadonlySet<string>; unreadable: readonly string[] },
	): number {
		const refused = new Set(left.unreadable);
		let remaining = 0;
		for (let index = Math.max(0, range.from); index < Math.min(range.to, names.length); index += 1) {
			const name = names[index] as string;
			if (left.known?.has(idOfFile(name)) || refused.has(sanitizeLine(name))) continue;
			remaining += 1;
		}
		return remaining;
	}

	/**
	 * End the mail in one inbox that has waited past its clock, and answer how many files went.
	 *
	 * The one body behind both carriers of the sweep — the heartbeat's, for this session's inbox, and the
	 * standing walk a pane runs on the doors it prunes at: an inbox no
	 * record holds at its grace as well, and a file with no readable `at` aged by its mtime — so the
	 * sweep ends mail this build cannot read instead of keeping it forever. The marker goes with the
	 * last message: it is the inbox's lifetime, not a file's, and an inbox left holding one would never
	 * be empty enough for `dropIfEmpty`.
	 */
	async function sweepInbox(directory: string, at: number, clock: InboxClock): Promise<number> {
		let removed = 0;
		let remaining = 0;
		for (const file of await listJson(directory)) {
			const path = join(directory, file);
			const message = readJsonAs(path, isBusMessage);
			const written = message
				? message.at
				: await stat(path).then(
						(info) => info.mtimeMs,
						() => at,
					);
			if (!expired(clock, message, at, written)) {
				remaining += 1;
				continue;
			}
			await rm(path, { force: true });
			removed++;
		}
		if (clock.diedAt !== undefined && remaining === 0) await rm(unheldOf(directory), { force: true });
		// The sweep is the store's to load: it hands this family the thunk rather than a literal (#1211).
		await (await tempSweep()).dropStaleTemps(directory);
		await dropIfEmpty(directory);
		return removed;
	}

	return {
		async peek(id, options) {
			const directory = inboxDir(id);
			const names = await listMessages(directory);
			const { messages, unreadable, remaining, cursor, direction } = await readMessages(directory, names, options);
			return { mail: messages, unread: new Set(names.map(idOfFile)), unreadable, remaining, cursor, direction };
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
			// The shared human queue is nobody's inbox, so every person-addressed copy is the person's to end.
			for (const id of await discardHuman(dir, [...wanted])) {
				if (!discarded.includes(id)) discarded.push(id);
			}
			for (const id of wanted) {
				if (!discarded.includes(id) && !kept.some((entry) => entry.id === id)) kept.push({ id, reason: "missing" });
			}
			return { discarded: discarded.sort(), kept: kept.sort((a, b) => a.id.localeCompare(b.id)) };
		},

		/**
		 * End the notes a read told, in this session's own inbox: {@link MailStore.clear}'s body.
		 */
		async clear({ ids, own }: { ids: readonly string[]; own: string }): Promise<readonly string[]> {
			const directory = inboxDir(own);
			const wanted = new Set(ids);
			const ended: string[] = [];
			// The file name is the id, so the path this deletes is built from one the directory listed and never
			// from a message's own field: a file written by hand cannot point the delete at a peer's inbox.
			for (const file of await listJson(directory)) {
				const id = idOfFile(file);
				if (!wanted.has(id)) continue;
				const message = readJsonAs(join(directory, file), isBusMessage);
				if (message === undefined) continue;
				if (message.kind !== "message" && message.kind !== "event") continue;
				await rm(join(directory, file), { force: true });
				ended.push(id);
			}
			// An inbox a clear emptied is gone, rather than kept as one empty directory per dead id.
			if (ended.length > 0) await dropIfEmpty(directory);
			return ended.sort();
		},

		/**
		 * End an ask this session sent, on the copies no live record can read.
		 *
		 * The two facts that make it safe are read here, at the write: the file's own `from` — the asker,
		 * never a claim the caller makes — and each holder's liveness, so a session that came back keeps
		 * its mail and one that stopped does not. A different rule from `discard`'s, which is why it is a
		 * second function rather than a mode: that one guards a *record*, this one guards a *reader*.
		 */
		async withdrawAsk(
			{ id, from, live }: { id: string; from: string; live: ReadonlySet<string> },
			held: ReadonlyMap<string, string>,
		): Promise<DiscardResult> {
			const holders = new Map([...held].map(([holder, label]) => [storedName(holder), label]));
			// An inbox is filed under the hash of its recipient's id, so the liveness the caller read by id is
			// matched against the directory the same way `discard` matches a holder.
			const alive = new Set([...live].map((holder) => storedName(holder)));
			const kept: KeptMail[] = [];
			let found = false;
			let removed = false;
			for (const name of await readdir(inboxRoot).catch(() => [] as string[])) {
				const directory = join(inboxRoot, name);
				const path = join(directory, `${id}${JSON_SUFFIX}`);
				const message = readJsonAs(path, isBusMessage);
				if (message === undefined) continue;
				found = true;
				if (message.from !== from)
					throw new Error("that ask was not sent by this session, so it is not this session's to withdraw.");
				if (alive.has(name)) {
					kept.push({ id, reason: "held", holder: holders.get(name) ?? name });
					continue;
				}
				await rm(path, { force: true });
				removed = true;
				await dropIfEmpty(directory);
			}
			if (!found)
				throw new Error(
					`no ask "${sanitizeLine(id)}" is on this bus: it may have expired, or a person may have cleared it.`,
				);
			return { discarded: removed ? [id] : [], kept };
		},

		async pruneMail(
			{ now: at, ttl, own }: { now: number; ttl: { messageTtlMs: number; unheldTtlMs: number }; own?: string },
			held: ReadonlySet<string>,
		) {
			// No `own` is a caller on no record's behalf: nothing is this pane's to keep, so every inbox a
			// record still holds is left, and the copies nobody holds are the whole of what this walk ends.
			const mine = own === undefined ? undefined : storedName(own);
			for (const name of await readdir(inboxRoot).catch(() => [] as string[])) {
				const directory = join(inboxRoot, name);
				// This session's inbox at the message TTL, and every inbox no record holds at its grace as
				// well: a live peer's is its own to sweep, which is the ledger's "unheld" rule applied to
				// the clock. An inbox an older build left, with no marker to say when its record died, has
				// no grace to measure: its mail ends at the TTL that build promised it.
				if (name !== mine && held.has(name)) continue;
				const marker = name === mine ? undefined : readJsonAs(unheldOf(directory), isUnheldMarker);
				await sweepInbox(directory, at, {
					ttlMs: ttl.messageTtlMs,
					graceMs: ttl.unheldTtlMs,
					...(marker === undefined ? {} : { diedAt: marker.at }),
				});
			}
			await pruneHuman(dir, at, ttl.messageTtlMs);
		},
	};
}

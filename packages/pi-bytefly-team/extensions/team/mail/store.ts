/**
 * The file-backed store for one repository's session bus.
 *
 * Every session writes its own record, every message is its own file, and every
 * claim is an exclusive-create file. That keeps concurrent Pi processes off one
 * shared lock while still making the common operations atomic. The store knows
 * nothing about models or UI; it only reads and writes validated JSON.
 */

import { rm, stat } from "node:fs/promises";
import {
	dropIfEmpty,
	ensureDir,
	JSON_SUFFIX,
	listJson,
	publishNew,
	type ReadDocuments,
	readDocument,
	readDocuments,
	replaceJson,
	writeJsonAtomic,
} from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { busPaths, storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { deferredLoad, moduleGone } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { type HostIdentity, type HostRecord } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import { type BusMessage, holdsMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import type { ClaimsStore } from "./claims-store.ts";
import type { MailStore } from "./mail-store.ts";
import { MESSAGE_TTL_MS, UNHELD_GRACE_MS } from "./protocol.ts";
import type {
	ClaimConflict,
	ClaimRecord,
	DeliveryFailure,
	DiscardResult,
	InboxPeek,
	LapsedClaims,
	PeekOptions,
	SessionRecord,
} from "./types.ts";

/** When this store last ran the standing walk: one a minute, which is what keeps it off every call. */
const STANDING_SWEEP_MS = 60_000;

/**
 * The three `lib/` modules this entry defers: one `import()` literal each, so every site awaits one
 * load. This file is the entry's one statically-loaded module with room for them — `open.ts` and
 * `status.ts` reach the thunks, and the mail family is handed the sweep (#1211).
 *
 * A load the tree no longer has answers in words rather than as a bare specifier: a pane that started
 * before a landing moved a module holds the path, not the file, and `/reload` is its whole repair
 * (#1728).
 */
export const recordTypes = () => deferredLoad(import("@gavin-hu/pi-bytefly/lib/record/session/record.ts"));
export const hostTypes = () => deferredLoad(import("@gavin-hu/pi-bytefly/lib/record/session/hosts.ts"));
export const tempSweep = () => sweepsOnly(import("../session/temps.ts"));

/**
 * The temp sweep, or the no-op a pane older than a landing gets.
 *
 * A sweep is maintenance — the rule this store already states for `sweepStanding`: the door that
 * pruned still answers. So a pane whose bundle names a sweep module the tree no longer has must not
 * lose the mail to it: the sweep is skipped, the temps it would have taken keep until the next one,
 * and the pane's `/reload` sweeps them. Anything that is not a gone module is rethrown, because a
 * sweep that fails for its own reason is still a failure worth hearing.
 */
export async function sweepsOnly(load: Promise<typeof import("../session/temps.ts")>) {
	return load.catch((error: unknown) => {
		if (!moduleGone(error)) throw error;
		return { dropStaleTemps: async (): Promise<void> => undefined };
	});
}

export interface BusStoreOptions {
	/** The repository bus directory, e.g. `<agent-dir>/repos/<id>/session-bus`. */
	dir: string;
	/**
	 * This machine's host id, stamped on every claim the store publishes.
	 *
	 * It is also what tells a claim of this machine's from one that arrived from the other machine
	 * through a sync client: the first lapses on its owner's record here, the second only when that
	 * machine's heartbeat ages out. Absent is a store built without an identity (a suite's), which
	 * writes claims an older build would have written.
	 */
	host?: string;
	/**
	 * Test seam: the mail family's module, so a suite can fail the load once and watch the next call
	 * ask again — `BoardSessionOptions.open`'s shape. The product supplies nothing.
	 */
	openMailStore?: () => Promise<typeof import("./mail-store.ts")>;
	/**
	 * The section a start read: the two ages the mail is swept at, and whether a read ends what it told.
	 *
	 * The store is what holds it because it is what sweeps and what clears: a caller may override an age
	 * per call (a suite's short one), and the constants are the last fallback — so a bus started outside
	 * this package's entry still ends its mail on the same clock as one that was not.
	 */
	config?: { messageTtlMs: number; unheldGraceMs: number; clearOnRead?: boolean };
}

export interface BusStore {
	readonly dir: string;
	ensure(): Promise<void>;
	/**
	 * Write a session's row, creating it.
	 *
	 * The join is this call's one caller (`register`): a row's existence *is* a membership, so every
	 * other write replaces one the bus already holds ({@link replaceSession}).
	 */
	writeSession(record: SessionRecord): Promise<void>;
	/**
	 * Replace a row the bus already holds, and answer whether it still held one.
	 *
	 * The beat's write, and every door's: a row a peer's prune took is a membership that ended, and its
	 * claims and its inbox's grace went with it — so a write in flight must not put the row back
	 * without them. One `stat` is the presence read, and a create is `writeSession`'s.
	 */
	replaceSession(record: SessionRecord): Promise<boolean>;
	sessions(): Promise<SessionRecord[]>;
	/** One session's record, or undefined when it is not on disk. */
	session(id: string): Promise<SessionRecord | undefined>;
	removeSession(id: string): Promise<void>;
	writeMessage(target: string, message: BusMessage): Promise<void>;
	/**
	 * Write one message for each recipient, and answer with those written and those a
	 * file could not be made for.
	 *
	 * A send is one file per inbox, not one transaction over several, so a failure part-way
	 * through leaves the recipients before it holding the message. Nothing here can make the
	 * set atomic — splitting the report from the write is the point — so the caller decides
	 * what a partial delivery means.
	 */
	writeTo(
		recipients: readonly { id: string; label: string }[],
		fields: Omit<BusMessage, "to" | "toLabel">,
	): Promise<{ delivered: string[]; failed: DeliveryFailure[] }>;
	/**
	 * Read up to `limit` messages from a recipient's inbox, skipping the ids the caller already has and
	 * keeping every file, with every id still unread.
	 *
	 * `after` names the message the last page ended on, so a backlog is reachable a page at a time. A
	 * cursor the inbox does not hold is not refused: `resumeFrom` is tried next, and the answer says which.
	 */
	peek(id: string, options: PeekOptions): Promise<InboxPeek>;
	/**
	 * Remove the mail `ids` name from this session's inbox and the inboxes no record holds, and name
	 * what stayed: another record's copy stays where its reader can return it.
	 */
	discard(input: { ids: readonly string[]; own?: string }): Promise<DiscardResult>;
	/** End the copies of an ask this session sent that no live record can read; the rest are named. */
	withdrawAsk(input: { id: string; from: string; live: ReadonlySet<string> }): Promise<DiscardResult>;
	claims(): Promise<ClaimRecord[]>;
	/** Every machine that has written here, this one included. */
	hosts(): Promise<HostRecord[]>;
	/**
	 * Refresh this machine's own entry, creating it once.
	 *
	 * `publishNew` is the create, so two sessions starting at once agree on one file; after that the
	 * write is an ordinary atomic replacement of a file only this machine writes.
	 */
	writeHost(identity: HostIdentity, at: number): Promise<void>;
	claimAll(
		paths: readonly string[],
		owner: string,
		ownerLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }>;
	release(path: string, owner: string): Promise<boolean>;
	releaseAll(owner: string): Promise<string[]>;
	/**
	 * Move one owner's claims to another, without a moment when a path is unowned (#835).
	 *
	 * `release` then `claim` is two passes with a gap, and a third claimer wins it. Each path is
	 * replaced in one step ({@link replaceJson}), and a path this owner does not hold comes back in
	 * `notHeld` — a transfer moves claims that exist, never one nobody made.
	 */
	transfer(
		paths: readonly string[],
		from: string,
		to: string,
		toLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ moved: string[]; notHeld: string[] }>;
	/**
	 * Remove the records the TTL has taken and the temp files a crashed writer left, and answer the claims
	 * it took. Cheap by design — two small directory reads — because an action runs it; the mail a death
	 * leaves behind is the sweep's.
	 */
	pruneRecords(input: {
		now: number;
		/** The sessions known to be live when the caller read the bus. */
		activeIds: ReadonlySet<string>;
		/**
		 * Records whose process the caller found gone: they keep their row until their
		 * heartbeat ages out, and own no path and no mail in the meantime.
		 */
		goneIds?: ReadonlySet<string>;
		sessionTtlMs: number;
	}): Promise<LapsedClaims>;
	/**
	 * Remove the mail past its TTL from this session's inbox and from every inbox no record holds.
	 *
	 * The one call here whose cost grows with the mail on the bus, so it is spent on a clock: the heartbeat
	 * calls it every ten seconds with its own inbox, {@link sweepStanding} a minute apart with no `own` at
	 * all, and an inbox a live record holds is that session's to sweep — the ledger's "unheld" rule, so no
	 * session walks a peer's mail while mail nobody owns finds its way out.
	 */
	pruneMail(input: { now: number; ttl?: MailTtl; own?: string }): Promise<void>;
	/**
	 * The standing walk: {@link pruneMail} with no `own`, at most once a minute, from the door a pane that
	 * never joined passes: mail whose reader is gone ages out on a bus nobody is beating.
	 */
	sweepStanding(input: { now: number; ttl?: MailTtl }): Promise<void>;
	/** End the notes a read told, when the section clears on read: `mail-store.ts` decides which kinds. */
	clearTold(input: { ids: readonly string[]; own: string }): Promise<readonly string[]>;
}

/**
 * The two ages a sweep spends, in milliseconds: the message TTL, and the grace mail gets after the
 * record that could read it dies.
 *
 * Both optional, because a caller states only what it overrides: the store fills the rest from the
 * section a start read, and the constants are the last answer — so the order is stated once, in the
 * sweep that spends them.
 */
export interface MailTtl {
	messageTtlMs?: number;
	unheldTtlMs?: number;
}

/** The seam a claim batch offers a suite: where inside the batch a rival can be put. */
export interface ClaimSeams {
	/**
	 * Runs once, after the pre-check and before the first publish.
	 *
	 * The one place a suite can put a rival batch in the window the pre-check cannot see: a batch
	 * that is still checking has published nothing, so nothing tells the rival to stop.
	 */
	afterCheck?: () => Promise<void>;
	/** Runs after each path is published: the window between two creates of one batch. */
	afterClaim?: (path: string) => Promise<void>;
	/** Runs after each path a {@link BusStore.transfer} moved: the window between two moves. */
	afterMove?: (path: string) => Promise<void>;
}

/**
 * Release each path through `release`, reporting the ones this session did not
 * hold. One copy, because `release` and `leave` answer the same two lists, and a
 * second loop is how the two answers drift.
 */
export async function releaseClaimed(
	paths: readonly string[],
	release: (path: string) => Promise<boolean>,
): Promise<{ released: string[]; notOwned: string[] }> {
	const released: string[] = [];
	const notOwned: string[] = [];
	for (const path of paths) {
		if (await release(path)) released.push(path);
		else notOwned.push(path);
	}
	return { released, notOwned };
}

/** Create a store rooted at one repository's bus directory. */
export function createBusStore(options: BusStoreOptions): BusStore {
	const paths = busPaths(options.dir);
	const { dir, members: sessionsDir, claims: claimsDir, hosts: hostsDir } = paths;
	const host = options.host;
	const sessionFile = paths.recordOf;
	const inboxDir = paths.inboxOf;
	const claimFile = paths.claimOf;

	/**
	 * One message file in one inbox, created where it is not there yet.
	 *
	 * A local function rather than a method, because two entries of the store write through
	 * it and `this` is not a receiver a destructured caller keeps.
	 */
	async function writeMessageFile(target: string, message: BusMessage): Promise<void> {
		const directory = inboxDir(target);
		if (await holdsMessage(directory, message)) return;
		await writeJsonAtomic(paths.messageOf(target, message.id), message);
	}

	/**
	 * Record the moment an inbox stopped being anybody's, before its record file goes.
	 *
	 * The grace the sweep measures runs from here and not from the record's `lastSeen`, because a
	 * message that landed while the pane was alive was still its pane's to read on a `/resume`. An
	 * inbox with no mail left needs no marker: there is nothing to age, and the directory goes with
	 * the record. A stale marker is harmless — the sweep reads it only while the inbox is unheld, and
	 * the next death overwrites it.
	 */
	async function markUnheld(id: string, at: number): Promise<void> {
		const directory = inboxDir(id);
		if ((await listJson(directory)).length === 0) {
			await rm(paths.unheldOf(directory), { force: true });
			return;
		}
		await writeJsonAtomic(paths.unheldOf(directory), { at });
	}

	/**
	 * Every record this build can read, newest heartbeat first.
	 *
	 * The refused names are kept by {@link readSessionFiles} for `pruneRecords`, which is the one
	 * caller with somewhere to say them: a `sessions()` row has no room for "and one file I could
	 * not parse", and a bus that cannot read a record must not pass it off as absent.
	 */
	async function readSessions(): Promise<SessionRecord[]> {
		const { records } = await readSessionFiles();
		return records.sort((a, b) => b.lastSeen - a.lastSeen || a.label.localeCompare(b.label));
	}

	/** The same walk, kept whole: the records and the names the guard refused. */
	async function readSessionFiles(): Promise<ReadDocuments<SessionRecord>> {
		const { parseSessionRecord } = await recordTypes();
		return readDocuments(sessionsDir, parseSessionRecord);
	}

	/**
	 * Claim every path for one owner, or nothing.
	 *
	 * The pre-check reads the claims once and reports every blocking owner, so a
	 * batch that cannot be satisfied touches no file. One owner blocking one
	 * requested path is one conflict, however many of its claims reach under that
	 * path: the sentence a caller prints is per conflict, and a second copy of it is
	 * not a second blocker. A create that loses a race after the pre-check gives back
	 * only what this batch published: a path the owner already held carries an older
	 * `at` and is not this batch's to release.
	 *
	 * The pre-check cannot decide *overlapping* paths, because those are two different files: `link`
	 * is exclusive per name, so `src` and `src/api` claimed at once both publish. So a batch that
	 * published re-reads once and settles — {@link keepsOverlap} picks the keeper, and the loser gives
	 * back the whole batch and names the winner. A pair may hold overlapping paths for the length of
	 * one batch, and never keep them.
	 */
	async function transfer(
		paths: readonly string[],
		from: string,
		to: string,
		toLabel: string,
		at: number,
		seams: ClaimSeams = {},
	): Promise<{ moved: string[]; notHeld: string[] }> {
		const moved: string[] = [];
		const notHeld: string[] = [];
		for (const path of paths) {
			const file = claimFile(path);
			const { parseClaimRecord } = await recordTypes();
			const existing = readDocument(file, parseClaimRecord);
			if (!existing || existing.owner !== from) {
				notHeld.push(path);
				continue;
			}
			const next: ClaimRecord = { ...existing, owner: to, ownerLabel: toLabel, at };
			await replaceJson(file, host === undefined ? next : { ...next, host });
			moved.push(path);
			if (seams.afterMove) await seams.afterMove(path);
		}
		return { moved, notHeld };
	}

	/**
	 * Whether a claim still holds, which is a question about a machine before it is about an owner.
	 *
	 * This machine's claim (or one an older build wrote, which could only have been made here) is the
	 * owner's record: a session whose heartbeat aged out owns nothing, and one whose process is gone
	 * owns nothing sooner than that. Another machine's claim is that machine's heartbeat — the one
	 * clock a peer cannot read for itself, measured by the same `SESSION_TTL_MS` the roster applies —
	 * falling back to the claim's own `at` when no row for that machine is here at all, because a claim
	 * with no evidence behind it is the debris that window is for.
	 */
	function claimHolds(
		claim: ClaimRecord,
		live: ReadonlySet<string>,
		beats: ReadonlyMap<string, number>,
		at: number,
		ttlMs: number,
	): boolean {
		if (claim.host === undefined || claim.host === host) return live.has(claim.owner);
		return at - (beats.get(claim.host) ?? claim.at) <= ttlMs;
	}

	/**
	 * The claim family, loaded on the first call that needs it — and a failure that is not kept.
	 *
	 * The same deferral the mail family below pays for, and for the same reason: this entry's static
	 * module budget is exactly full. The record layer arrives as this module's own thunk, so a claim
	 * batch parses session files without a second `import()` of them (#1211).
	 */
	let claimLoad: Promise<ClaimsStore> | undefined;
	const claimsStore = (): Promise<ClaimsStore> =>
		(claimLoad ??= import("./claims-store.ts")
			.then((module) => module.createClaimsStore(dir, host, recordTypes))
			.catch((error: unknown) => {
				// This attempt's entry, written only when absent: the rule `mailStore` below keeps.
				claimLoad = undefined;
				throw error;
			}));

	/** Every claim on the bus, for the claim door and the lapse loop `pruneRecords` runs. */
	const claimFiles = async (): Promise<ClaimRecord[]> => (await claimsStore()).claims();

	/**
	 * The mail family, loaded on the first call that needs it — and a failure that is not kept.
	 *
	 * A deferral rather than a preference: this entry's budget is exactly full, and `lib/lazy.ts` is a
	 * module it does not otherwise load, so the promise is kept here — and kept only when it settles,
	 * which is the half `??=` alone gets wrong: a rejected load is this attempt's, so the next call
	 * asks again instead of replaying one failure for the life of the process (#1217).
	 */
	const load = options.openMailStore ?? (() => import("./mail-store.ts"));
	let mail: Promise<MailStore> | undefined;
	const mailStore = (): Promise<MailStore> =>
		(mail ??= load()
			.then((module) => module.createMailStore(dir, tempSweep))
			.catch((error: unknown) => {
				// This attempt's entry: the key is written only when absent, so clearing it cannot drop a
				// newer load somebody else started.
				mail = undefined;
				throw error;
			}));

	/** {@link BusStore.pruneMail}'s body, shared with the standing walk that passes no `own`. */
	async function pruneMailAt(input: { now: number; ttl?: MailTtl; own?: string }): Promise<void> {
		// Who holds an inbox, read at the sweep: a record pruned a moment ago leaves its mail
		// unheld, and an inbox nobody holds is what this session may end. A record this build cannot
		// parse holds one too — its file name is already the inbox's name, so the digest settles it
		// without reading a word — because a newer build's peer may be alive behind that file.
		const { records, refused } = await readSessionFiles();
		const held = new Set([
			...records.map((session) => storedName(session.id)),
			...refused.map((name) => name.slice(0, -JSON_SUFFIX.length)),
		]);
		const messageTtlMs = input.ttl?.messageTtlMs ?? options.config?.messageTtlMs ?? MESSAGE_TTL_MS;
		const unheldTtlMs = input.ttl?.unheldTtlMs ?? options.config?.unheldGraceMs ?? UNHELD_GRACE_MS;
		const ttl = { messageTtlMs, unheldTtlMs };
		return (await mailStore()).pruneMail({ now: input.now, ttl, own: input.own }, held);
	}

	let sweptAt: number | undefined;

	return {
		dir,
		async ensure() {
			await Promise.all([ensureDir(sessionsDir), ensureDir(paths.mail), ensureDir(claimsDir)]);
		},

		async writeSession(record) {
			await writeJsonAtomic(sessionFile(record.id), record);
		},

		async replaceSession(record) {
			const file = sessionFile(record.id);
			// Presence first: `writeJsonAtomic` creates the row a peer's prune took, and a create is the join's.
			// What is left is the one syscall between this read and the rename.
			const held = await stat(file).then(
				() => true,
				() => false,
			);
			if (!held) return false;
			await writeJsonAtomic(file, record);
			return true;
		},

		sessions: readSessions,

		session: async (id) => {
			const { parseSessionRecord } = await recordTypes();
			return readDocument(sessionFile(id), parseSessionRecord);
		},

		async removeSession(id) {
			await rm(sessionFile(id), { force: true });
			await dropIfEmpty(inboxDir(id));
		},

		writeMessage: writeMessageFile,

		async writeTo(recipients, fields) {
			const delivered: string[] = [];
			const failed: DeliveryFailure[] = [];
			for (const recipient of recipients) {
				try {
					await writeMessageFile(recipient.id, { ...fields, to: recipient.id, toLabel: recipient.label });
					delivered.push(recipient.label);
				} catch (error) {
					// The recipient's own sentence, kept as it came: it is the reason a caller
					// prints, and a filesystem refusal means nothing once it is rewritten.
					failed.push({ label: recipient.label, error: error instanceof Error ? error.message : String(error) });
				}
			}
			return { delivered, failed };
		},

		/**
		 * Remove the mail `ids` name from the inboxes no record holds.
		 *
		 * Attribution is the store's own: an inbox is filed under the hash of its recipient's id, so
		 * hashing each record's id is the whole answer to "does anybody hold this mail" — no field a
		 * message could lie about, and no need to invert the hash of a directory's name. It is read
		 * here, at the delete, rather than by the caller that listed the mail: a session that resumed
		 * in between holds its mail again, and a listing is stale the moment its person reads it.
		 *
		 * An id a held inbox carries is refused and handed back with its holder's label. That is the
		 * one guard this door needs, because a mistaken id would otherwise destroy mail its session
		 * can still read; nothing else on the bus is this destructive and irreversible.
		 */
		// The mail family, delegated to the module that owns it: loaded on the first call that needs
		// it, because this entry's static module budget is exactly full (see `mailStore`).
		async peek(id, options) {
			return (await mailStore()).peek(id, options);
		},

		async discard({ ids, own }) {
			// The holders, read at the delete: a session that resumed in between holds its inbox again.
			const held = new Map((await readSessions()).map((session) => [session.id, session.label]));
			return (await mailStore()).discard({ ids, own }, held);
		},

		async withdrawAsk({ id, from, live }) {
			const held = new Map((await readSessions()).map((session) => [session.id, session.label]));
			return (await mailStore()).withdrawAsk({ id, from, live }, held);
		},

		claims: claimFiles,

		hosts: async () => {
			const { readHosts } = await hostTypes();
			return readHosts(dir);
		},

		async writeHost(identity, at) {
			const record: HostRecord = { host: identity.id, name: identity.name, lastSeen: at };
			await ensureDir(hostsDir);
			// The create is exclusive so two sessions of one machine cannot each make its row; after
			// that every write is this machine's own, which is what keeps the file one file.
			if (await publishNew(paths.hostOf(identity.id), record)) return;
			await writeJsonAtomic(paths.hostOf(identity.id), record);
		},

		async claimAll(paths, owner, ownerLabel, at, seams) {
			return (await claimsStore()).claimAll(paths, owner, ownerLabel, at, seams);
		},

		async release(path, owner) {
			return (await claimsStore()).release(path, owner);
		},

		transfer,

		async releaseAll(owner) {
			return (await claimsStore()).releaseAll(owner);
		},

		async pruneRecords({ now: at, activeIds, goneIds, sessionTtlMs }) {
			// The caller's set can lag, so this read only adds to it rather than deciding who
			// survives — except for a record whose process is gone, which the caller knows and the
			// file cannot: it keeps its row until the heartbeat ages out, and owns nothing.
			//
			// An id the caller declares active is spared the age test too: that set is who the caller
			// knows is alive — itself by definition, and every row it read as live — while the TTL is how
			// it judges the rows it cannot vouch for. Without this a pane whose own beat has not landed
			// yet would delete its own row on the first door it opened.
			const live = new Set(activeIds);
			const gone = new Set(goneIds ?? []);
			const lapsed: ClaimRecord[] = [];
			// The names the guard refused, reported rather than discarded — and never deleted: an older
			// build must not destroy a newer build's record, so a file this build cannot read is left
			// where it is and said out loud, which is the rule `session-mail.ts` keeps for a message.
			const { records, refused } = await readSessionFiles();
			for (const session of records) {
				if (at - session.lastSeen > sessionTtlMs && !live.has(session.id)) {
					// The death is this deletion rather than the row's last beat, so the grace an unheld
					// inbox's mail is measured against starts here — written while the record still names it.
					await markUnheld(session.id, at);
					await rm(sessionFile(session.id), { force: true });
					await dropIfEmpty(inboxDir(session.id));
					live.delete(session.id);
				} else if (gone.has(session.id)) {
					live.delete(session.id);
				} else {
					live.add(session.id);
				}
			}
			// A claim lapses on the owner's record only where that record is *here*; another machine's
			// is judged by that machine's heartbeat, because a local pid says nothing about it.
			const { readHosts } = await hostTypes();
			const beats = new Map((await readHosts(dir)).map((entry) => [entry.host, entry.lastSeen]));
			for (const claim of await claimFiles()) {
				if (claimHolds(claim, live, beats, at, sessionTtlMs)) continue;
				await rm(claimFile(claim.path), { force: true });
				lapsed.push(claim);
			}
			// Deferred: a sweep is maintenance, not something this entry needs before its first call.
			const { dropStaleTemps } = await tempSweep();
			await dropStaleTemps(sessionsDir);
			await dropStaleTemps(claimsDir);
			return { claims: lapsed, refused };
		},

		pruneMail: pruneMailAt,

		async sweepStanding({ now: at, ttl }) {
			if (sweptAt !== undefined && at - sweptAt < STANDING_SWEEP_MS) return;
			sweptAt = at;
			// Maintenance, not the read's to fail: the door that pruned still answers.
			await pruneMailAt({ now: at, ttl }).catch(() => {});
		},

		async clearTold({ ids, own }) {
			if (options.config?.clearOnRead !== true) return [];
			return (await mailStore()).clear({ ids, own });
		},
	};
}

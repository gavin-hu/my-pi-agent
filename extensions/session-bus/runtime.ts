/**
 * Session-bus lifecycle and operations: one started session, the record it keeps, and what it
 * answers. Reading never joins; the watch itself — queue and reported set — is `mail-watch.ts`.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { HostIdentity } from "../../lib/shared/session/hosts.ts";
import { messageId, rememberAsks, type ShownAsk } from "../../lib/shared/session/mail.ts";
import {
	peerRowOf,
	type RosterSeams,
	type RosterState,
	recordFacts,
	rosterStateOf,
	SESSION_TTL_MS,
} from "../../lib/shared/session/roster.ts";
import { isPidAlive, startTokenOf } from "../../lib/kernel/host/spawn.ts";
import { defaultInterval } from "../../lib/kernel/core/timer.ts";
import type { SessionBus, SessionBusOptions } from "./api.ts";
import { createMailWatch, recordWatch, storedWatchMode, type WatchingState } from "./mail-watch.ts";
import { continues, mintRecord, type PaneFacts } from "./own-record.ts";
import {
	lapsedOwners,
	lapseNotice,
	MAX_LIMIT,
	MESSAGE_TTL_MS,
	NOT_ON_BUS,
	normalizeLimit,
	normalizePaths,
	resolveRecipients,
	settleReadCursor,
	settleSend,
	type ReadCursor,
	shortId,
	unaskedReply,
} from "./protocol.ts";
import type { RecordWriter } from "./record.ts";
import { type BusStore, recordTypes, releaseClaimed } from "./store.ts";
import type { InboxPeek, LapsedClaims, SessionRecord, SessionStatus } from "./types.ts";

export type { SessionBus, SessionBusOptions };

const DEFAULT_HEARTBEAT_MS = 10_000;
const NO_MAIL: InboxPeek = {
	mail: [],
	unread: new Set(),
	unreadable: [],
	remaining: 0,
	cursor: "newest",
	direction: "newer",
};
const DEFAULT_WATCH_MS = 2_000;

export function createSessionBus(pi: ExtensionAPI, options: SessionBusOptions = {}): SessionBus {
	const now = options.now ?? Date.now;
	const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
	const watchMs = options.watchMs ?? DEFAULT_WATCH_MS;
	const interval = options.interval ?? defaultInterval;
	const pid = options.pid ?? process.pid;
	const seams: RosterSeams = { alive: options.alive ?? isPidAlive, token: options.startTokenFn ?? startTokenOf };

	/**
	 * What one record says about its session.
	 *
	 * The rule is the roster's, not a copy: the bus writes these records and the page
	 * reads them, and a second copy of the heartbeat rule is how a dead session keeps its
	 * label and its claims while the screen already says it is gone.
	 */
	function stateOf(session: SessionRecord, at = now()): RosterState {
		// Facts first: whether this machine may judge the pid is settled at the read.
		return rosterStateOf(recordFacts(session, host), at, sessionTtlMs, seams);
	}
	const sessionTtlMs = options.sessionTtlMs ?? SESSION_TTL_MS;
	const messageTtlMs = options.messageTtlMs ?? MESSAGE_TTL_MS;

	let host: string | undefined;
	let identity: HostIdentity | undefined;
	/**
	 * The steps this start skipped, in the words a footer draws — empty unless the identity or the start
	 * token was not there to have. A reader's payload, and reset with the rest of the start.
	 */
	let degraded: readonly string[] = [];
	let store: BusStore | undefined;
	/**
	 * The row this pane owns, or nothing while it is a reader — and this pointer is the membership: a
	 * door refuses on `undefined`, and the only writers that maintain it are a join, a leave, and the
	 * start that adopted it. No flag sits beside it, because two facts that can disagree were the bug.
	 */
	let record: SessionRecord | undefined;
	/** Who this pane is: the owner a row is looked up by, and what a join mints one from. */
	let self: PaneFacts | undefined;
	let stopHeartbeat: (() => void) | undefined;
	let starting: Promise<void> | undefined;
	/**
	 * The asks this session's own reads handed over, and the record id they were read as.
	 *
	 * `send` answers a reply from this when the inbox no longer holds the ask — a person's `x` or
	 * the TTL — and the id is part of the record because a session that rejoined under another one
	 * inherits nothing it did not read as itself.
	 */
	let shown: { id: string; asks: ShownAsk[] } = { id: "", asks: [] };

	/** The asks this session may answer beyond its inbox, or none when the record names another. */
	const shownFor = (id: string): ShownAsk[] => (shown.id === id ? shown.asks : []);

	/**
	 * The position this session's own read put in front of the model, and the record it was read as.
	 *
	 * A cursor the model passes back is a hint, never the truth: the next read continues from what was
	 * shown, walking the way that page walked. Scoped to the record like `shown`, and written nowhere.
	 */
	let lastPage: { id: string; cursor?: ReadCursor } = { id: "" };

	/** The position this session's last page printed, or nothing when the record answering is another. */
	const pageFor = (id: string): ReadCursor | undefined => (lastPage.id === id ? lastPage.cursor : undefined);

	/** Move the position to the page's cursor, or to nothing when the page showed the model no row. */
	const remember = (cursor: ReadCursor | undefined): void => {
		if (record !== undefined) lastPage = { id: record.id, ...(cursor === undefined ? {} : { cursor }) };
	};

	/**
	 * The record's one writer, and the rows a reader draws: both load when something needs them.
	 *
	 * A session that never joins pays nothing for either, and the seams below read through
	 * getters — empty until the start has run — so the watch and the status read cannot be
	 * handed a half-built writer.
	 */
	let writer: RecordWriter | undefined;
	const mailWatch = createMailWatch({
		peek: async (known): Promise<InboxPeek> =>
			store && record ? store.peek(record.id, { limit: MAX_LIMIT, known }) : NO_MAIL,
		told: () => writer?.ids() ?? [],
		onTold: (ids) => writer?.told(ids),
		interval,
		watchMs,
	});
	/**
	 * The bus as a reader sees it — `session status`, and the board's snapshot.
	 *
	 * The module loads with the read that needs it: registration pays nothing for rows nobody has
	 * asked for, which is the rule `test/dependencies.test.ts` holds the graph to.
	 */
	async function readStatus(
		me: { id: string; label: string; onBus: boolean },
		liveOnly: boolean,
	): Promise<SessionStatus> {
		const { createStatusReader } = await import("./status.ts");
		return createStatusReader({
			store: () => store,
			record: () => record,
			stateOf,
			now,
			watching: () => mailWatch.state(),
			degraded: () => degraded,
			recordTypes,
		}).read(me, liveOnly);
	}

	const ensureStarted = async (context: ExtensionContext): Promise<void> => {
		if (starting) return starting;
		starting = (async () => {
			// The steps a start takes, and what it may do without: `open.ts` owns both, so what is left
			// here is the membership the sequence sometimes finds rather than the sequence itself.
			const opened = await (await import("./open.ts")).openBus({ pi, context, options, seams, pid, now });
			store = opened.store;
			self = opened.self;
			identity = opened.identity;
			host = opened.host;
			degraded = opened.degraded;
			record = opened.record;
			// A reader is not a member, and a start is not a join: nothing is written here.
			if (record === undefined) return;
			// A row that outlived a runtime still says what that session was told, and a resumed pane is
			// that session: adopting its cursor keeps its old mail out of the count.
			writer = await newWriter();
			await writer.adopt();
			await mailWatch.restore(storedWatchMode(record));
			// A row this pane owns is a membership — the one a `/new` or a `/reload` goes on serving — so the
			// start re-arms the beat: that is what keeps a peer's prune off the row, and the claims a card is
			// worked under. Nothing is written to the transcript: the title is the owner's (card #1057).
			armHeartbeat();
		})();
		try {
			await starting;
		} catch (error) {
			starting = undefined;
			throw error;
		}
	};

	/** The start this session is running or ran; only `start` starts one. */
	function ensureReady(): Promise<void> {
		return starting ?? Promise.resolve();
	}

	/**
	 * One writer per membership: made when this pane has a row, retired when it does not.
	 *
	 * A membership is one writer because it is one chain of writes — a leave closes it and a join makes
	 * another, so a flush still queued at a leave cannot land in the next membership.
	 */
	async function newWriter(): Promise<RecordWriter> {
		const { createRecordWriter } = await import("./record.ts");
		return createRecordWriter({ store: () => store, record: () => record }, options.stderr);
	}

	/** Start the heartbeat once: a join arms it, and an adopted row re-arms it at start. */
	function armHeartbeat(): void {
		if (heartbeatMs <= 0 || stopHeartbeat) return;
		stopHeartbeat = writer?.startBeat(heartbeatMs, interval, async () => {
			if (!record || !store || !writer) return;
			record.lastSeen = now();
			// The cursor names mail the inbox may have lost since the last poll, and a session that
			// stopped listening polls nothing: this write is where that set is trimmed, so it cannot
			// grow with every message the session ever read.
			await writer.trim();
			await writer.save();
			// The machine's row beats with the session: a claim lapses on it.
			if (identity) await store.writeHost(identity, now());
			// The one prune that opens inbox files rides the clock the message TTL is measured in, so no
			// action pays for mail nobody waits on; a peer's inbox is that peer's to end.
			await store.pruneMail({ now: now(), messageTtlMs, own: record.id });
		});
	}

	/**
	 * What a prune must keep, and what it must let go.
	 *
	 * `live` is who can still answer, and this session is active by definition. `gone` is
	 * who cannot: their rows survive on the heartbeat's clock, but the paths they held are
	 * nobody's, which is the half a lead waits for.
	 */
	async function pruneSets(): Promise<{ live: Set<string>; gone: Set<string> }> {
		if (!store) throw new Error("session bus is not started.");
		const at = now();
		const live = new Set<string>();
		const gone = new Set<string>();
		for (const session of await store.sessions()) {
			const state = stateOf(session, at);
			if (state === "live") live.add(session.id);
			else if (state === "gone") gone.add(session.id);
		}
		if (record) live.add(record.id);
		return { live, gone };
	}

	/**
	 * Forget the sessions the TTL has taken, so a label and the row holding it leave together.
	 *
	 * A label is reserved for the window this keeps, so the claim and the prune are one call:
	 * the prune runs with the fetch that refuses a pane with no row, which is what leaves a name
	 * free and its row gone at the same moment.
	 *
	 * Records and claims only: this runs before every action, and the inbox sweep is the one part
	 * of the prune whose cost is the whole bus, so the heartbeat carries that half instead. A read
	 * here writes nothing: the beat is what keeps a member's row alive.
	 */
	async function prune(): Promise<void> {
		if (!store) throw new Error("session bus is not started.");
		const sets = await pruneSets();
		const lapsed = await store.pruneRecords({
			now: now(),
			activeIds: sets.live,
			goneIds: sets.gone,
			sessionTtlMs,
		});
		await reportLapses(lapsed).catch(() => {});
	}

	/**
	 * Tell each owner whose claims a prune took, once, in the inbox it already reads. A notice that
	 * fails costs the sentence, not the action: the paths have lapsed either way.
	 */
	async function reportLapses(lapsed: LapsedClaims): Promise<void> {
		if (!store || !record) return;
		const at = now();
		for (const [owner, claims] of lapsedOwners(lapsed.claims, { host, self: record.id })) {
			await store.writeMessage(owner, {
				id: messageId(at),
				from: record.id,
				fromLabel: record.label,
				to: owner,
				toLabel: claims[0].ownerLabel,
				kind: "message",
				text: lapseNotice(claims.map((claim) => claim.path)),
				at,
			});
		}
	}

	/** The one watch write both doors make: the mode, the record, then the save. */
	async function applyWatch(me: SessionRecord, input: { wake?: boolean; stop?: boolean }): Promise<WatchingState> {
		if (!writer) throw new Error("session bus is not started.");
		const watching = await mailWatch.watch(input);
		recordWatch(me, watching);
		// `armed: false` is what `team` reports as "not listening", so the record is written on every path.
		await writer.save();
		return watching;
	}

	/** Who this pane is, as a status line reads it: the row's address when it has one. */
	function me(): { id: string; label: string; onBus: boolean } {
		if (self === undefined) throw new Error("session bus is not started.");
		const mine = record;
		// A reader prints its own id's tail: nothing named it, so nothing else could have.
		return { id: mine?.id ?? self.id, label: mine?.label ?? shortId(self.id), onBus: mine !== undefined };
	}

	/**
	 * The row, and this pane on the bus: a verb that writes must not be what joins.
	 *
	 * Asked before the row is fetched, so a refused verb leaves nothing behind on its way to refusing:
	 * a pane with no row is refused, never served by a read of its own.
	 */
	async function member(): Promise<SessionRecord> {
		await ensureReady();
		if (record === undefined) throw new Error(NOT_ON_BUS);
		await prune();
		return record;
	}

	async function storedPaths(me: SessionRecord, raw: unknown): Promise<string[]> {
		const { claimPathMessage, resolveClaimPaths } = await import("./resolve.ts");
		const normalized = normalizePaths(me.repoRoot, me.cwd, raw);
		if ("error" in normalized) throw new Error(normalized.error);
		const keyed = resolveClaimPaths(me.repoRoot, normalized.paths);
		if ("error" in keyed) throw new Error(claimPathMessage(keyed.error));
		return keyed.paths;
	}

	/** The store, for a closure that cannot see the check its caller made. */
	function requireStore(): BusStore {
		if (store === undefined) throw new Error("session bus is not started.");
		return store;
	}

	return {
		async start(context) {
			await ensureStarted(context);
		},

		async stop(event) {
			stopHeartbeat?.();
			stopHeartbeat = undefined;
			mailWatch.stop();
			const mine = record;
			// No edge may be admitted while the row is going, and a write still queued when a removal
			// starts would re-create it: the writer closes first, so its chain drains before the file goes.
			// A membership ends with its writer, and the next join makes another.
			await writer?.close();
			if (store && mine && !continues(event?.reason)) {
				// A quit ends the pane and a `/resume` or a `/fork` hands it to another session, so the row it
				// held — and the claims, and the card worked under them — are not the next one's to keep. A
				// `/reload` and a `/new` write nothing: the pane goes on serving the same row.
				await store.releaseAll(mine.id).catch(() => {});
				await store.removeSession(mine.id).catch(() => {});
			}
			starting = undefined;
			writer = undefined;
			store = undefined;
			record = undefined;
			self = undefined;
			degraded = [];
		},

		// Join, and listen as one act: the answers are the row this pane owns and the watch it wrote,
		// because a door reports what happened rather than choosing a word (#1098).
		async register(input) {
			await ensureReady();
			if (!store || !self) throw new Error("session bus is not started.");
			// The prune that leaves a name free and its row gone at the same moment rides the join, the way
			// it rode the fetch that used to refuse an unjoined session: a peer that died must free the
			// paths it held by the time the next session asks for one.
			await prune();
			// A pane with no row mints one here — this door is the only join — and takes over the row a
			// dead process left under the same id: its age, name and state, so a dead owner's id comes back.
			const prior = await store.session(self.id);
			const target =
				record ?? mintRecord(self, prior === undefined ? undefined : { record: prior, state: stateOf(prior) });
			// The block is merged and measured before anything is written, so a refusal is a record that
			// never changed — and before the join, so a caller that sent a block past the limit is not put
			// on the bus on its way to being told.
			// Deferred: a block is merged on the first register, and the entry pays nothing for it at load.
			const { withDetails } =
				input.details === undefined ? { withDetails: undefined } : await import("../../lib/shared/session/details.ts");
			const merged =
				input.details === undefined || withDetails === undefined
					? undefined
					: withDetails(target.details, input.details);
			if (merged !== undefined && !merged.ok) throw new Error(merged.error);
			// Applied before the watch's save, so one write carries both: a row that wrote the details and
			// failed to write the watch would be a session on the bus no peer can wake. The record's own
			// word follows the block, because a name and the bus's label for a session are one word since
			// #1099 — and the module that owns a key answers it, so the bus interprets nothing.
			if (merged !== undefined) {
				target.details = merged.details;
				const { labelOf } = await import("../../lib/shared/team/teammate.ts");
				target.label = labelOf(target);
			}
			// The row exists from here, and it is this pane's: one write carries the row, its block and its
			// watch, and the beat that follows is what a peer reads as membership.
			record = target;
			if (writer === undefined) {
				writer = await newWriter();
				await writer.adopt();
			}
			target.lastSeen = now();
			await applyWatch(target, input.listen === false ? { stop: true } : { wake: input.wake });
			if (identity) await store.writeHost(identity, now());
			armHeartbeat();
			return target;
		},
		// The page's door onto the mode, not a join: a session with no row is refused, not minted.
		async watchMode(mode) {
			if (!record) throw new Error(NOT_ON_BUS);
			return await applyWatch(record, mode === "off" ? { stop: true } : { wake: mode === "wake" });
		},
		inboxDepth: () => mailWatch.size(),
		wantsWake: () => mailWatch.wantsWake(),
		turnStart: () => writer?.writeTurn(now()) ?? Promise.resolve(),
		turnSettled: () => writer?.writeTurn(undefined) ?? Promise.resolve(),
		poll: () => mailWatch.poll(),
		pending: () => mailWatch.pending(),
		markReported: (ids) => mailWatch.markReported(ids),
		set onWake(callback: (() => void) | undefined) {
			mailWatch.onWake = callback;
		},

		// A leave: the row, its claims and the watch that would speak for it all go — while the start and
		// its store stay, so the next join re-adds the same id (a card is owned by it) rather than
		// minting a stranger's.
		async unregister() {
			await ensureReady();
			if (!store || record === undefined) return { removed: false as const, released: [] };
			const mine = record;
			// The heartbeat goes first because it is the one writer that would put the row back between the
			// two calls below; `close()` then drains what either it or the watch already queued, so a
			// removal cannot be undone by a write that was still in flight.
			stopHeartbeat?.();
			stopHeartbeat = undefined;
			await writer?.close();
			writer = undefined;
			record = undefined;
			let released: string[];
			try {
				released = await store.releaseAll(mine.id);
				await store.removeSession(mine.id);
			} catch (error) {
				// A failed leave leaves the membership as it was rather than as a row nobody beats.
				record = mine;
				writer = await newWriter();
				armHeartbeat();
				throw error;
			}
			// The watch stops only once the row is gone: across the removal there is no row and no writer,
			// so a poll writes nothing, and a disarm taken before it would hand back a session on the bus
			// whose mail nothing polls.
			mailWatch.stop();
			return { removed: true as const, record: mine, released };
		},

		async status() {
			if (!store || !self) throw new Error("session bus is not started.");
			// A reader does not join: it prunes and reads, and is not listed by looking.
			await prune();
			return readStatus(me(), false);
		},

		async snapshot() {
			if (!store || !self) throw new Error("session bus is not started.");
			return readStatus(me(), true);
		},

		async peek() {
			if (!store || !self) throw new Error("session bus is not started.");
			// The inbox is the id's, not the row's: a pane that is not a member still has the mail waiting
			// under the id it would join as, which is what a `/resume` reads before it rejoins.
			return store.peek(record?.id ?? self.id, { limit: MAX_LIMIT });
		},
		/** Discard mail by id: this session's inbox, and the copies no record holds. */
		async discard(ids) {
			if (!store) throw new Error("session bus is not started.");
			// No record is a pane that only read the bus: the copies nobody holds are still its to end, and
			// the store's holder rule — not this condition — is what keeps a live peer's mail.
			const result = await store.discard({ ids, ...(record === undefined ? {} : { own: record.id }) });
			// A discarded file may be one this session's own watch still counts, so the depth it reports
			// is read again rather than left to the next poll.
			await mailWatch.refresh();
			return result;
		},
		/**
		 * Release a claim by its stored path.
		 *
		 * No normalization: a claim is stored relative to the repo root of the
		 * session that took it, and resolving it again against a cwd below that root
		 * would rewrite the target (`src/api` becomes `src/src/api`). The path comes
		 * from the store and `releaseOne` still refuses a claim owned by someone
		 * else, so this cannot touch a peer's claim.
		 */
		async releaseStored(path) {
			if (!store || !record) throw new Error("session bus is not started.");
			return store.release(path, record.id);
		},

		async send(input) {
			const me = await member();
			if (!store) throw new Error("session bus is not started.");
			// The send's own words are the protocol's: settled in one place, so the refusals keep their
			// order and their sentences whatever door the send came through.
			const settled = settleSend(input);
			if ("error" in settled) throw new Error(settled.error);
			const { text, kind, key, replyTo, about } = settled.fields;
			// A reply is answered by the mail it answers, so that question is asked of the replier's own
			// inbox, read without consuming it: a refused send leaves every cursor where it was.
			if (replyTo !== undefined) {
				const mine = await store.peek(me.id, { limit: MAX_LIMIT });
				const refused = unaskedReply(mine.mail, replyTo, shownFor(me.id));
				if (refused !== undefined) throw new Error(refused);
			}
			// Which records mail reaches is `resolveRecipients`'s rule, over rows carrying their own
			// state: the gone exclusion and the sender's own record are read there, once, rather than
			// pre-filtered here and read again beside the wording.
			const at = now();
			const rows = (await store.sessions()).map((session) => peerRowOf(recordFacts(session, host), at, seams));
			const resolved = resolveRecipients(rows, input.to, me.id);
			if ("error" in resolved) throw new Error(resolved.error);
			let paths: string[] | undefined;
			if (input.paths !== undefined) paths = await storedPaths(me, input.paths);
			const id = messageId(now());
			// One file per inbox, so the peers written before a failure keep the message: the store
			// answers with both lists and the caller decides what a partial delivery means.
			const { delivered, failed } = await store.writeTo(resolved.recipients, {
				id,
				from: me.id,
				fromLabel: me.label,
				kind,
				text,
				...(key === undefined ? {} : { key }),
				...(replyTo === undefined ? {} : { replyTo }),
				...(about === undefined ? {} : { about }),
				...(paths ? { paths } : {}),
				at: now(),
			});
			return { delivered, failed, messageId: id };
		},

		/** End an ask this session sent, on the copies no live record can read. */
		async withdraw(id) {
			const me = await member();
			if (!store) throw new Error("session bus is not started.");
			const records = await store.sessions();
			// Liveness and labels come from the one read, taken here at the write: a peer that came back
			// holds its copy again, so this door and the seat's `peer gone` line cannot disagree.
			const live = new Set(records.filter((session) => stateOf(session) !== "gone").map((session) => session.id));
			const result = await store.withdrawAsk({ id, from: me.id, live });
			// A copy this session's own watch still counts may have gone, so the depth is read again.
			await mailWatch.refresh();
			return result;
		},
		/** Remove a record whose process is gone, and nobody else's: `remove.ts` holds the rule. */
		async removeRecord(id) {
			if (!store || !record) throw new Error("session bus is not started.");
			const { removeRecordOf } = await import("./remove.ts");
			return removeRecordOf({ store, self: record, stateOf: (session) => stateOf(session) }, id);
		},

		/**
		 * Show the mail without deleting it, and count it told.
		 *
		 * A read is a telling, so the number a peer draws falls and the files stay.
		 */
		async read(limit, after, before) {
			const me = await member();
			if (!store) throw new Error("session bus is not started.");
			const settled = settleReadCursor({ after, before });
			if ("error" in settled) throw new Error(settled.error);
			// The remembered position rescues a cursor that named nothing; a bare read is the newest page.
			const resume = after === undefined && before === undefined ? undefined : pageFor(me.id);
			const page = await store.peek(me.id, {
				limit: normalizeLimit(limit),
				...(settled.cursor === undefined ? {} : { cursor: settled.cursor }),
				...(resume === undefined ? {} : { resume }),
			});
			// The position, before the door refines it to the row it printed: only the formatter knows
			// which row the byte budget left the model with.
			const row = page.mail.at(-1)?.id;
			remember(row === undefined ? undefined : { field: page.direction === "newer" ? "after" : "before", id: row });
			// The page is what this session may answer from: the files stay until a person ends them.
			shown = { id: me.id, asks: rememberAsks(shownFor(me.id), page.mail) };
			mailWatch.markReported(page.mail.map((message) => message.id));
			return page;
		},

		/** The cursor the page this caller printed ended on, so a later cursor it cannot use continues there. */
		rememberPage(cursor) {
			remember(cursor);
		},

		async claim(rawPaths) {
			const me = await member();
			return requireStore().claimAll(await storedPaths(me, rawPaths), me.id, me.label, now());
		},

		async release(rawPaths) {
			const me = await member();
			return releaseClaimed(await storedPaths(me, rawPaths), (path) => requireStore().release(path, me.id));
		},
	};
}

/**
 * The started bus's call surface: the watch, status, mail doors, claims and sends over the
 * lifecycle's state. The runtime owns start, stop, registration and the heartbeat; this module
 * composes the `SessionBus` methods that operate over what the start installed.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ShownAsk } from "../inbox/mail.ts";
import type { RosterSeams, RosterState } from "../session/roster.ts";
import type { SessionBus, Unregistration } from "./bus-types.ts";
import type { MailDoors } from "./mail-doors.ts";
import type { MailWatch, WatchingState } from "./mail-watch.ts";
import type { PaneFacts } from "./own-record.ts";
import { MAX_LIMIT, NOT_ON_BUS, type ReadCursor } from "./protocol.ts";
import type { RecordWriter } from "./record.ts";
import { type BusStore, recordTypes, releaseClaimed } from "./store/bus.ts";
import type { SessionRecord, SessionStatus } from "./types.ts";

/** The lifecycle methods the runtime passes into the composed surface. */
export interface BusLifecycle {
	start(ctx: ExtensionContext): Promise<void>;
	stop(event?: Parameters<SessionBus["stop"]>[0]): Promise<void>;
	register(input: Parameters<SessionBus["register"]>[0]): Promise<SessionRecord>;
	unregister(): Promise<Unregistration>;
}

/** What the operations read from the runtime's lifecycle state, every one a getter. */
export interface BusOperationsSeams {
	store(): BusStore | undefined;
	record(): SessionRecord | undefined;
	self(): PaneFacts | undefined;
	host(): string | undefined;
	rosterSeams: RosterSeams;
	now(): number;
	member(): Promise<SessionRecord>;
	storedPaths(me: SessionRecord, raw: unknown): Promise<string[]>;
	stateOf(session: SessionRecord): RosterState;
	prune(): Promise<void>;
	applyWatch(me: SessionRecord, input: { wake?: boolean; stop?: boolean }): Promise<WatchingState>;
	me(): { id: string; label: string; onBus: boolean };
	requireStore(): BusStore;
	writer(): RecordWriter | undefined;
	watch: MailWatch;
	degraded(): readonly string[];
	remember(cursor: ReadCursor | undefined): void;
	pageFor(id: string): ReadCursor | undefined;
	shownFor(id: string): ShownAsk[];
	rememberAsks(id: string, asks: ShownAsk[]): void;
	remove(): Promise<typeof import("./remove.ts")>;
}

/** The bus as a reader sees it — `team status`, and the board's snapshot. */
async function readStatus(
	seams: BusOperationsSeams,
	me: { id: string; label: string; onBus: boolean },
	liveOnly: boolean,
): Promise<SessionStatus> {
	const { createStatusReader } = await import("./status.ts");
	return createStatusReader({
		store: () => seams.store(),
		record: () => seams.record(),
		stateOf: seams.stateOf,
		now: seams.now,
		watching: () => seams.watch.state(),
		degraded: seams.degraded,
		recordTypes,
	}).read(me, liveOnly);
}

export function createBusOperations(seams: BusOperationsSeams, lifecycle: BusLifecycle): SessionBus {
	/** The four mail doors, loaded at the first call that needs one: a failure is not kept. */
	let doorLoad: Promise<MailDoors> | undefined;
	const mailDoors = (): Promise<MailDoors> =>
		(doorLoad ??= import("./mail-doors.ts")
			.then(({ createMailDoors }) =>
				createMailDoors(
					{
						store: () => seams.store(),
						record: () => seams.record(),
						self: () => seams.self(),
						member: () => seams.member(),
						stateOf: (session) => seams.stateOf(session),
						pageFor: (id) => seams.pageFor(id),
						remember: (cursor) => seams.remember(cursor),
						shownFor: (id) => seams.shownFor(id),
						rememberAsks: (id, asks) => seams.rememberAsks(id, asks),
						refresh: () => seams.watch.refresh(),
						markReported: (ids) => seams.watch.markReported(ids),
						remove: () => seams.remove(),
					},
					MAX_LIMIT,
				),
			)
			.catch((error: unknown) => {
				doorLoad = undefined;
				throw error;
			}));

	return {
		start: lifecycle.start,
		stop: lifecycle.stop,
		register: lifecycle.register,
		unregister: lifecycle.unregister,

		// The page's door onto the mode, not a join: a session with no row is refused, not minted.
		async watchMode(mode) {
			const record = seams.record();
			if (record === undefined) throw new Error(NOT_ON_BUS);
			return await seams.applyWatch(record, mode === "off" ? { stop: true } : { wake: mode === "wake" });
		},
		inboxDepth: () => seams.watch.size(),
		wantsWake: () => seams.watch.wantsWake(),
		turnStart: () => seams.writer()?.writeTurn(seams.now()) ?? Promise.resolve(),
		turnSettled: () => seams.writer()?.writeTurn(undefined) ?? Promise.resolve(),
		poll: () => seams.watch.poll(),
		pending: () => seams.watch.pending(),
		markReported: (ids) => seams.watch.markReported(ids),
		set onWake(callback: (() => void) | undefined) {
			seams.watch.onWake = callback;
		},

		async status() {
			if (!seams.store() || !seams.self()) throw new Error("session bus is not started.");
			// A reader does not join: it prunes and reads, and is not listed by looking.
			await seams.prune();
			return readStatus(seams, seams.me(), false);
		},

		async snapshot() {
			if (!seams.store() || !seams.self()) throw new Error("session bus is not started.");
			return readStatus(seams, seams.me(), true);
		},

		// The four mail doors are bodies over `mail-doors.ts`: they read the store, the row and the watch
		// through the seams below, so what is left here is the load and the call.
		async peek() {
			return (await mailDoors()).peek();
		},

		async discard(ids) {
			return (await mailDoors()).discard(ids);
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
			const store = seams.store();
			const record = seams.record();
			if (!store || !record) throw new Error("session bus is not started.");
			return store.release(path, record.id);
		},

		async send(input) {
			return (await import("./send.ts")).sendMessage(input, {
				store: seams.store,
				host: seams.host,
				rosterSeams: seams.rosterSeams,
				now: seams.now,
				member: seams.member,
				storedPaths: seams.storedPaths,
				stateOf: seams.stateOf,
				shownFor: seams.shownFor,
			});
		},

		async withdraw(id) {
			return (await mailDoors()).withdraw(id);
		},
		/** Remove a record whose process is gone, and nobody else's: `remove.ts` holds the rule. */
		async removeRecord(id) {
			const store = seams.store();
			const record = seams.record();
			if (!store || !record) throw new Error("session bus is not started.");
			const { removeRecordOf } = await seams.remove();
			return removeRecordOf({ store, self: record, stateOf: (session) => seams.stateOf(session) }, id);
		},

		async read(limit, after, before) {
			return (await mailDoors()).read(limit, after, before);
		},

		/** The cursor the page this caller printed ended on, so a later cursor it cannot use continues there. */
		rememberPage(cursor) {
			seams.remember(cursor);
		},

		async claim(rawPaths) {
			const me = await seams.member();
			return seams.requireStore().claimAll(await seams.storedPaths(me, rawPaths), me.id, me.label, seams.now());
		},

		async release(rawPaths) {
			const me = await seams.member();
			return releaseClaimed(await seams.storedPaths(me, rawPaths), (path) => seams.requireStore().release(path, me.id));
		},
	};
}

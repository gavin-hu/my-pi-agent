/**
 * Process-wide registry for workspace pages: data descriptors that outlive a session and the
 * revocable session clients attached to them.
 *
 * A workspace page belongs to a repository or workspace, not to the extension module instance
 * that happens to serve it. The registry keeps the page descriptor, its generation, and the
 * records for which module epoch currently serves it. An extension runtime lives only in the
 * record while that module is live: replacement sessions hand the runtime off (the reference is
 * cleared synchronously, then the old server closes) and install a fresh runtime from the
 * descriptor with their own module. A page's clients are session-owned callbacks that can be
 * revoked without ending the page; finishing a page runs those callbacks once and closes the
 * runtime once.
 *
 * Value-only: the only state is the process slot the caller names.
 */

import { processSlot } from "./process-state.ts";

/** A runtime's close, told why it is ending. Handoff closes the server but keeps the descriptor. */
export type WorkspacePageCloseReason = string;

/** A workspace page implementation, owned by the module epoch that created it. */
export interface WorkspacePageRuntime {
	close(reason: WorkspacePageCloseReason): Promise<unknown> | unknown;
}

/** One runtime installed in a record, together with the module epoch that owns it. */
export interface WorkspaceRuntimeSlot<R extends WorkspacePageRuntime> {
	readonly epoch: string;
	readonly value: R;
}

/** A session's callbacks on one page; every callback is revoked when the session unsubscribes. */
export interface WorkspacePageClient {
	/** The session that owns this client. */
	readonly session: string;
	/** A notice from the page, delivered only while the client is attached. */
	readonly notify?: (line: string, tone?: string) => void;
	/** Called once when the page ends, for the session to clear its local attachment. */
	readonly onEnd?: (reason: string) => void | Promise<void>;
}

/** One registered page: a stable lifetime identity plus its descriptor and current runtime. */
export interface WorkspacePageEntry<D, R extends WorkspacePageRuntime> {
	readonly key: string;
	readonly generation: number;
	readonly descriptor: D;
	readonly runtime: WorkspaceRuntimeSlot<R> | undefined;
}

/** What a handoff took out of the registry, so the old module can await its close. */
export interface WorkspacePageHandoff<R extends WorkspacePageRuntime> {
	readonly entry: WorkspacePageEntry<unknown, R>;
	readonly runtime: WorkspaceRuntimeSlot<R>;
	/** Resolves when the detached runtime's close has settled. */
	readonly closed: Promise<void>;
}

/** The registry's operations; every mutation is guarded by the exact entry it names. */
export interface WorkspacePages<D, R extends WorkspacePageRuntime> {
	get(key: string): WorkspacePageEntry<D, R> | undefined;
	list(): WorkspacePageEntry<D, R>[];
	/** Add an entry unless the key is already live; the new entry gets the next generation. */
	open(key: string, descriptor: D): WorkspacePageEntry<D, R> | undefined;
	/** Install a runtime for `epoch` after any in-flight handoff close settles. */
	install(entry: WorkspacePageEntry<D, R>, epoch: string, runtime: R): Promise<boolean>;
	/** Detach one runtime synchronously and close it; resolves false when it is not the current one. */
	handoff(entry: WorkspacePageEntry<D, R>, epoch: string, reason?: WorkspacePageCloseReason): Promise<boolean>;
	/** Detach every runtime owned by `epoch` synchronously, returning their closes. */
	handoffEpoch(epoch: string, reason?: WorkspacePageCloseReason): Promise<void>;
	/** Wait for any close or handoff already in flight for `entry`'s key. */
	settled(entry: WorkspacePageEntry<D, R>): Promise<void>;
	/** Drop an exact live entry without running its close, clients, or generation checks. */
	remove(entry: WorkspacePageEntry<D, R>): boolean;
	/** Attach a session client; the returned function revokes only this exact registration. */
	subscribe(entry: WorkspacePageEntry<D, R>, client: WorkspacePageClient): () => void;
	/** Remove every client registration `session` holds on any page. */
	dropSession(session: string): void;
	/** Deliver a notice to the page's currently attached clients. */
	notify(entry: WorkspacePageEntry<D, R>, line: string, tone?: string): void;
	/** Remove and close the exact entry once, running its client end callbacks before the close. */
	finish(entry: WorkspacePageEntry<D, R>, reason?: WorkspacePageCloseReason): Promise<boolean>;
	/** Finish every live entry, waiting for closes already in flight. */
	finishAll(reason?: WorkspacePageCloseReason): Promise<void>;
	/** Test seam: empty the registry without waiting on page closes. */
	clear(): void;
}

interface RecordState<D, R extends WorkspacePageRuntime> {
	key: string;
	generation: number;
	descriptor: D;
	runtime: WorkspaceRuntimeSlot<R> | undefined;
	clients: Map<string, WorkspacePageClient>;
}

interface RegistryState<D, R extends WorkspacePageRuntime> {
	records: Map<string, RecordState<D, R>>;
	closing: Map<string, Promise<void>>;
	nextGeneration: number;
}

function publicEntry<D, R extends WorkspacePageRuntime>(record: RecordState<D, R>): WorkspacePageEntry<D, R> {
	return {
		key: record.key,
		generation: record.generation,
		get descriptor() {
			return record.descriptor;
		},
		get runtime() {
			return record.runtime;
		},
	};
}

/**
 * The process-wide registry under `slotKey`.
 *
 * Every extension copy reaches the same records through `processSlot`; a record's descriptor
 * survives a handoff, while its runtime is only ever the object installed for the current module
 * epoch. An entry handle is guarded by the record identity and generation it was minted for.
 */
export function createWorkspacePages<D, R extends WorkspacePageRuntime>(slotKey: string): WorkspacePages<D, R> {
	const state = processSlot<RegistryState<D, R>>(slotKey, () => ({
		records: new Map(),
		closing: new Map(),
		nextGeneration: 1,
	}));

	const current = (entry: WorkspacePageEntry<D, R>): RecordState<D, R> | undefined => {
		const record = state.records.get(entry.key);
		return record !== undefined && record.generation === entry.generation ? record : undefined;
	};

	const waitClosing = async (key: string): Promise<void> => {
		for (;;) {
			const pending = state.closing.get(key);
			if (pending === undefined) return;
			await pending.catch(() => {});
		}
	};

	const track = (key: string, work: Promise<void>): Promise<void> => {
		const done = work
			.catch(() => {})
			.finally(() => {
				if (state.closing.get(key) === done) state.closing.delete(key);
			});
		state.closing.set(key, done);
		return done;
	};

	const closeRuntime = (key: string, runtime: WorkspaceRuntimeSlot<R>, reason: string): Promise<void> => {
		const done = track(
			key,
			Promise.resolve()
				.then(() => runtime.value.close(reason))
				.then(() => undefined),
		);
		return done;
	};

	const finish = async (
		entry: WorkspacePageEntry<D, R>,
		reason: WorkspacePageCloseReason = "stop",
	): Promise<boolean> => {
		const record = current(entry);
		if (record === undefined) {
			await waitClosing(entry.key);
			return false;
		}
		// Remove the record before any await so a second finish sees it gone and a new open cannot
		// adopt a record that is already ending.
		state.records.delete(record.key);
		const runtime = record.runtime;
		record.runtime = undefined;
		const clients = [...record.clients.values()];
		record.clients.clear();
		for (const client of clients) {
			try {
				await client.onEnd?.(reason);
			} catch {
				// One session's cleanup failing must not leave the page open for the next.
			}
		}
		if (runtime !== undefined) await closeRuntime(record.key, runtime, reason);
		else await waitClosing(record.key);
		return true;
	};

	return {
		get(key) {
			const record = state.records.get(key);
			return record === undefined ? undefined : publicEntry(record);
		},
		list() {
			return [...state.records.values()].map(publicEntry);
		},
		open(key, descriptor) {
			if (state.records.has(key)) return undefined;
			const record: RecordState<D, R> = {
				key,
				generation: state.nextGeneration++,
				descriptor,
				runtime: undefined,
				clients: new Map(),
			};
			state.records.set(key, record);
			return publicEntry(record);
		},
		async install(entry, epoch, runtime) {
			for (;;) {
				const pending = state.closing.get(entry.key);
				if (pending === undefined) break;
				await pending.catch(() => {});
			}
			const record = current(entry);
			if (record === undefined || record.runtime !== undefined) return false;
			record.runtime = { epoch, value: runtime };
			return true;
		},
		handoff(entry, epoch, reason = "handoff") {
			const record = current(entry);
			const runtime = record?.runtime;
			if (record === undefined || runtime === undefined || runtime.epoch !== epoch) return Promise.resolve(false);
			record.runtime = undefined;
			void closeRuntime(record.key, runtime, reason);
			return Promise.resolve(true);
		},
		async handoffEpoch(epoch, reason = "handoff") {
			const work: Promise<void>[] = [];
			for (const record of [...state.records.values()]) {
				const runtime = record.runtime;
				if (runtime === undefined || runtime.epoch !== epoch) continue;
				record.runtime = undefined;
				work.push(closeRuntime(record.key, runtime, reason));
			}
			await Promise.all(work);
		},
		settled(entry) {
			return waitClosing(entry.key);
		},
		remove(entry) {
			const record = current(entry);
			if (record === undefined) return false;
			state.records.delete(record.key);
			record.clients.clear();
			return true;
		},
		subscribe(entry, client) {
			const record = current(entry);
			if (record === undefined) return () => undefined;
			record.clients.set(client.session, client);
			return () => {
				const live = state.records.get(entry.key);
				if (live === undefined || live.generation !== entry.generation) return;
				if (live.clients.get(client.session) === client) live.clients.delete(client.session);
			};
		},
		dropSession(session) {
			for (const record of state.records.values()) record.clients.delete(session);
		},
		notify(entry, line, tone) {
			const record = current(entry);
			if (record === undefined) return;
			for (const client of [...record.clients.values()]) {
				try {
					client.notify?.(line, tone);
				} catch {
					// A session that has gone away must not stop the notice for the next reader.
				}
			}
		},
		finish,
		async finishAll(reason) {
			const entries = [...state.records.values()].map(publicEntry);
			await Promise.all(entries.map((entry) => finish(entry, reason)));
		},
		clear() {
			state.records.clear();
			state.closing.clear();
			state.nextGeneration = 1;
		},
	};
}

/**
 * One request that moves a job's address: a person's claim on a held or detached job.
 *
 * The daemon is the only writer, and the store is the arbiter. A claim reads the address, refuses
 * while a connection holds that session's lease, and creates the `owner` file with `publishNew`, so
 * two panes claiming the same job cannot both win. A settled outcome is acknowledged for the
 * claimer in the same answer — the reply carries the row, and the reply *is* the delivery — so a
 * claimed job never appears in a replay afterwards.
 *
 * This module is the claim policy and nothing else: the socket, the connections and the row reader
 * stay in `server.ts`, which owns them. It lives in the daemon script's graph, which no entry
 * budget measures, and it keeps that file under the module bar.
 */

import type { JobRecord } from "../types.ts";
import type { JobRecords, StoredJob } from "./records.ts";

/** What the claim policy may ask of the daemon. */
export interface ClaimDeps {
	records: JobRecords;
	/** Whether a connection here holds this session's lease. */
	leased(sessionId: string): boolean;
	/** One stored job as the wire row a client reads. */
	rowOf(stored: StoredJob): Promise<JobRecord>;
}

/** What one claim answered: the row it moved, or the sentence saying why not. */
export type ClaimOutcome = { ok: true; result: { job: JobRecord } } | { ok: false; refusal: string };

/**
 * Address job `id` to `sessionId`.
 *
 * The refusals are the policy: a connection with no lease, no such job, a job that is already
 * theirs, and an owner still here. The last is what makes this a claim rather than a steal — a
 * session holding a lease will be told its own outcome, so nobody else may take it.
 */
export async function claimJob(deps: ClaimDeps, sessionId: string | null, id: string): Promise<ClaimOutcome> {
	if (sessionId === null) return { ok: false, refusal: "claim needs a session: subscribe first." };
	const stored = await deps.records.read(id);
	if (stored === undefined) return { ok: false, refusal: `no job ${id} in this store.` };
	if (stored.owner === sessionId) return { ok: false, refusal: `${id} is already this session's.` };
	if (deps.leased(stored.owner)) {
		return { ok: false, refusal: `another session is still here; it will be told ${id}.` };
	}
	if (!(await deps.records.claim(id, sessionId))) {
		return { ok: false, refusal: `${id} was claimed by another session first.` };
	}
	// The reply is the delivery, so an outcome already settled is acknowledged here rather than
	// reported again at the claimer's next turn. The claim stands if this write fails, and the
	// one outcome it costs is a replay to its new address.
	if (stored.exit !== null) await deps.records.markReported(id, sessionId);
	const claimed = await deps.records.read(id);
	if (claimed === undefined) return { ok: false, refusal: `no job ${id} in this store.` };
	return { ok: true, result: { job: await deps.rowOf(claimed) } };
}

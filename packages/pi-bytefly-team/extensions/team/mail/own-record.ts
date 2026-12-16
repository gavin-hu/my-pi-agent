/**
 * The row a pane owns: which record a start adopts, and the one a join mints.
 *
 * A record belongs to a pane — one Pi process in one terminal — and not to the transcript it was
 * filed under (`session/record.ts`'s `Pane`). So a start asks one question and takes one answer:
 * is there a row on this bus whose owner is this process? A `/new` and a `/reload` both find the row
 * the pane already has, a restart finds none (its pid is new), and a `/resume` of another pane's row
 * finds none either (that pid is not this one). No lifecycle reason is read here, and no clock: the
 * row is identified by its owner, never guessed by age.
 *
 * A start writes nothing. A row exists because a join wrote it, which is what makes "a row exists"
 * mean "a member" with no inference to get wrong — so a start that finds a row adopts it (the runtime
 * beats it), and a start that finds none is a reader until someone types the door.
 *
 * The one lifecycle word this extension still reads is {@link handsOver}, on the way out: a `/resume`
 * and a `/fork` load a different session into the same pane, so the row it held is not the new one's
 * to work. Every other ending is the process's own — a quit's pid stops being alive, and a `/reload`
 * and a `/new` are not endings at all.
 */

import type { SessionShutdownEvent } from "@earendil-works/pi-coding-agent";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { SessionRecord, SessionMode } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
import { type Pane, paneOf, samePane } from "../session/record.ts";
import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { labelOf } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import type { BusStore } from "./store.ts";

/** What this pane is, and what a row minted for it must carry. */
export interface PaneFacts {
	/** The owner: every row is looked up by it and stamped with it. */
	pane: Pane;
	/** This transcript's id — a minted row's id, and the address a peer sends to until a `/new` moves it. */
	id: string;
	cwd: string;
	repoRoot: string;
	mode: SessionMode;
	now: number;
}

/** The pane a start is working for, from the two facts it read off the host. */
export function factsOf(
	pane: Pane,
	id: string,
	cwd: string,
	repoRoot: string,
	mode: SessionMode,
	now: number,
): PaneFacts {
	return { pane, id, cwd, repoRoot, mode, now };
}

/**
 * The row this pane owns, or nothing.
 *
 * Two reads, cheapest first: the row filed under this transcript's id, which is the one a `/reload`
 * keeps; then the bus, for the row a `/new` left behind, because a `/new` replaces the transcript
 * inside the process and the pane — not the id — is what the row belongs to. A row counts only when
 * `samePane` says its owner is this process, so another process's row under the same id is found and
 * refused rather than adopted: the row is read, never written, and a refusal here costs nothing but
 * the join a person has not typed.
 *
 * The newest match wins when more than one row names this pane. One process is one row by
 * construction, so a second match is a bus written by two builds — and the fresher heartbeat is the
 * one that was still being written.
 */
export async function rowOfPane(store: BusStore, pane: Pane, id: string): Promise<SessionRecord | undefined> {
	const own = await store.session(id);
	if (own !== undefined && samePane(paneOf(own), pane)) return own;
	const mine = (await store.sessions()).filter((row) => row.id !== id && samePane(paneOf(row), pane));
	if (mine.length === 0) return undefined;
	return mine.reduce((newest, row) => (row.lastSeen > newest.lastSeen ? row : newest));
}

/**
 * The row a join writes for a pane that has none.
 *
 * The id is this transcript's, the way it always was — unless another pane already holds it, which a
 * `/resume` in a second terminal does: the id is a row's address, so the second pane takes an id of
 * its own rather than overwriting the first pane's row and stripping the claims a card is worked
 * under. The name, the extensions' block and the age come from `prior` — the row already filed under
 * that id, which a join may be taking over from a process that died — because an id names a session
 * and its clock is the session's, not this join's. A name an older row carries is kept by `labelOf`
 * reading the block, so taking a row back does not lose the word a peer resolves.
 *
 * No watch is carried: a mode is a door's to write, and a minted row that claimed one would say a
 * session listens before anything armed it.
 *
 * The state comes with the row because the mint cannot read it: whether the process that wrote it is
 * still running is the runtime's own judgement (`rosterStateOf` over its liveness seams), and taking
 * a row back from a dead owner is the whole point of handing it in.
 */
export function mintRecord(facts: PaneFacts, prior?: { record: SessionRecord; state: RosterState }): SessionRecord {
	const details = prior?.record.details;
	// The row found under this id: a dead process's is this join's to take over, another pane's that is
	// still running is not, and the id it holds is the one the second pane must not have.
	const heldElsewhere = prior !== undefined && prior.state !== "gone" && !samePane(paneOf(prior.record), facts.pane);
	const id = heldElsewhere
		? `${facts.id}~${storedName(`${facts.pane.pid}:${facts.pane.startToken ?? ""}`).slice(0, 6)}`
		: facts.id;
	return {
		id,
		label: labelOf({ id, ...(details === undefined ? {} : { details }) }),
		pid: facts.pane.pid,
		...(facts.pane.host === undefined ? {} : { host: facts.pane.host }),
		cwd: facts.cwd,
		repoRoot: facts.repoRoot,
		mode: facts.mode,
		startedAt: prior?.record.startedAt ?? facts.now,
		lastSeen: facts.now,
		...(facts.pane.startToken === undefined ? {} : { startToken: facts.pane.startToken }),
		...(details === undefined ? {} : { details }),
	};
}

/**
 * Whether a shutdown leaves this pane serving its row.
 *
 * The one lifecycle word this extension reads, and only on the way out. A `/reload` replaces the
 * runtime inside the process and a `/new` replaces the transcript inside it: the pane goes on, so
 * its row — its name, its claims, its card — goes on with it, and the next start adopts it. Every
 * other end is the pane's own, so the row it held is not the next session's to keep: a quit is a
 * process that is leaving, and a `/resume` and a `/fork` load a different session into the same
 * terminal. The start consults none of this — it adopts the row its pane owns, whatever produced it.
 */
export function continues(reason: SessionShutdownEvent["reason"] | undefined): boolean {
	return reason === "new" || reason === "reload";
}

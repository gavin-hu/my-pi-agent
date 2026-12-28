/**
 * The bus's path claims, as a card's lane says they should be.
 *
 * A card's `paths` are what the plan named, and they are two things at once: the boundary the
 * board's write gate refuses a write outside while the card is in `execute`
 * (`extensions/board/write-gate.ts`), and the bus's claims, which are the ownership a peer reads
 * and reports. So the rule here is one sentence: **a card in `execute` holds its paths, and a card
 * anywhere else does not.** Entering `execute` claims them, leaving it — or finishing, or dropping
 * the card — releases them, and an edit that changes them inside `execute` claims the added ones
 * and releases the removed ones, because the claims have to follow the paths rather than the lane
 * alone. `MutateResult.previous` is the card the store read under its lock, so a write that
 * changes neither lane nor paths costs no bus call at all.
 *
 * Nothing here may cost a card write. A board without `session-bus` is the documented
 * single-session mode, so no bus means silence rather than a clause on every move; a bus
 * that refused is a sentence on the result, like a sign nobody heard (`announce.ts`). A
 * conflict is neither: the card is the session's and the files are another's, and the move
 * stands — refusing it would undo a legitimate write over a fact about paths.
 *
 * The claim is per session, and the bus drops a session's claims when it stops, so a resumed
 * session re-claims its own at the turn start (`reconcileClaims`) rather than on every write.
 *
 * A release frees the writer's claims and nobody else's — `releasePaths` names a session — so a
 * card taken out of `execute` by another one keeps the holder's claims until that holder stops.
 * The clause names them rather than saying nothing, because the new owner's next claim is refused
 * over exactly those paths and only the old holder can free them.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Card } from "../board/card.ts";
import { heldClaimPaths } from "../claim-files.ts";
import type { SessionName } from "../roster/who.ts";
import { cardRef } from "../board/card.ts";
import type { MutateResult } from "./door.ts";
import { plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { sameWord } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import {
	busLoaded,
	type ClaimConflict,
	type ClaimPathsResult,
	claimPaths,
	type ReleasePathsResult,
	releasePaths,
} from "../session/client.ts";

/** What a reconcile needs from the session: who it is and where its bus records sit. */
interface ClaimSession {
	who(ctx: ExtensionContext, cwd: string): Promise<SessionName>;
	busDir(cwd: string): Promise<string>;
}

/** The bus calls this module needs, as one seam a suite can answer. */
export interface Claims {
	/** Whether the round's tool is loaded (`team`): no bus is a silent no-op, not a failure. */
	loaded(): boolean;
	claim(ctx: ExtensionContext, paths: readonly string[]): Promise<ClaimPathsResult>;
	release(ctx: ExtensionContext, paths: readonly string[]): Promise<ReleasePathsResult>;
}

/** The production seam, bound to the extension's `pi`. */
export function busClaims(pi: Pick<ExtensionAPI, "events" | "getAllTools">): Claims {
	return {
		loaded: () => busLoaded(pi),
		claim: (ctx, paths) => claimPaths(pi, ctx, paths),
		release: (ctx, paths) => releasePaths(pi, ctx, paths),
	};
}

/**
 * Make the bus's claims match the lane the write left the card in, and say so when the
 * answer is not simply "held".
 *
 * `undefined` is the ordinary answer: the write stayed in its lane, the card names no paths,
 * or nobody is listening on a bus. The one clause worth a line is a conflict — another
 * session holds a file this card names — and a bus that refused to write.
 */
export async function holdPaths(
	claims: Claims,
	ctx: ExtensionContext,
	result: MutateResult,
): Promise<string | undefined> {
	if (!result.ok || !result.changed) return undefined;
	const before = result.previous;
	if (before === undefined) return undefined;
	const after = result.card;
	const entering = !result.dropped && after.lane === "execute" && before.lane !== "execute";
	const leaving = before.lane === "execute" && (result.dropped || after.lane !== "execute");
	// An edit inside `execute` changes what the card holds without crossing a lane: the comparison is
	// the paths themselves, because a claim that stayed behind a removed hint blocks a peer on a file
	// the card no longer names.
	const editing = !entering && !leaving && !result.dropped && after.lane === "execute" && !samePaths(before, after);
	if (!entering && !leaving && !editing) return undefined;
	if (!claims.loaded()) return undefined;
	if (entering) return await claimedClause(claims, ctx, after);
	if (leaving) return await releasedClause(claims, ctx, result);
	return await editedClause(claims, ctx, before.paths, after.paths);
}

/** Whether two cards name the same paths, in any order: an edit that reorders holds nothing new. */
function samePaths(before: Card, after: Card): boolean {
	const sorted = (card: Card): string => [...card.paths].sort().join("\u0000");
	return sorted(before) === sorted(after);
}

/**
 * Claim the paths of the cards this session already holds in `execute`, and say what was not held.
 *
 * The first turn after a session starts is the one write this module makes without a lane
 * crossing: the bus forgets a session's claims when its process ends, and a session resumed in a
 * new process is holding the same card. (A `/new` is not that: the record keeps its claims, so the
 * reset has nothing to take back.) Best-effort by design — the first turn must not fail on a bus,
 * and the claim it repeats is idempotent — but not silent: a refusal or a conflict is one clause the
 * injected line carries, because a failure nobody hears is what made this re-claim a no-op in the
 * first place. `undefined` is every ordinary answer: no bus, no execute card with paths, or all held.
 */
export async function reclaimHeld(
	claims: Claims,
	ctx: ExtensionContext,
	held: readonly Card[],
): Promise<string | undefined> {
	if (!claims.loaded()) return undefined;
	const failed: string[] = [];
	for (const card of held) {
		if (card.lane !== "execute" || card.paths.length === 0) continue;
		const clause = reclaimClause(await claimWhatWeCan(claims, ctx, card.paths));
		if (clause !== undefined) failed.push(`${cardRef(card.id)}: ${clause}`);
	}
	return failed.length === 0 ? undefined : failed.join("; ");
}

/**
 * The turn start's one write over a session's own claims, in both directions: what it is executing is
 * claimed again, and what it has finished stops claiming.
 *
 * The two halves answer one state each, and both are the record's rather than the bus's. A process
 * that ended with cards in `execute` holds nothing on a new bus, so they are taken back (#1063). A
 * card that left `execute` — the seat landed it, the holder closed it — claims nothing by this
 * module's own rule, but the release that rule asks for is the *writer's*, and the seat that lands a
 * peer's card is not the session that claimed it. So the paths are freed here, by the session that
 * holds the card, at the one moment every session has: its own turn start. Without this the paths
 * wait on the sweep, which a live pane's heartbeat postpones for as long as it runs — the pen blocked
 * the next card in an area it had already landed.
 *
 * `undefined` is the ordinary answer, as it is for the re-claim: no bus, nothing held, nothing to
 * free. The clauses are the failures a reader has to act on, in the order the writes happened.
 */
export async function reconcileClaims(
	claims: Claims,
	ctx: ExtensionContext,
	mine: readonly Card[],
	session?: ClaimSession,
): Promise<string | undefined> {
	const reclaimed = await reclaimHeld(claims, ctx, mine);
	// What this session holds, not only what its cards name: a claim outlives the card that earned it,
	// and the bus keeps a live pane's claims for as long as the pane runs (#1308).
	const held = session === undefined ? undefined : await heldClaimPaths(session, ctx);
	const released = await releaseFinished(claims, ctx, mine, held);
	return [reclaimed, released].filter((clause): clause is string => clause !== undefined).join("; ") || undefined;
}

/**
 * Free the paths this session holds that are not in `execute`, and say nothing else.
 *
 * `held` is the claims this session actually owns, read from the bus's files by the caller; absent,
 * the paths of the cards it owns stand in for it, which is the rule a board with no bus keeps. A
 * claim whose card left this session's set — dropped, archived, handed, reclaimed, landed by a
 * peer — is in `held` and in no card, which is the leak this argument closes (#1308).
 *
 * A path an executing card of the same session still names is kept: two cards may name one area, and
 * a batch that freed it would take away what the other one is working in. `notOwned` is silence
 * rather than a clause, unlike a crossing's tail — there the reader is the peer who is blocked, and
 * here it is the session that just tidied up, for whom "that was never yours" is not news. A bus
 * that refused is the one answer worth carrying.
 */
export async function releaseFinished(
	claims: Claims,
	ctx: ExtensionContext,
	mine: readonly Card[],
	held?: readonly string[],
): Promise<string | undefined> {
	if (!claims.loaded()) return undefined;
	const working = new Set(mine.filter((card) => card.lane === "execute").flatMap((card) => card.paths));
	// What to free is what this session actually holds when the caller could read the bus's claim
	// files, and the paths of the cards it owns when it could not — the rule before a turn start
	// could ask. `working` protects a path either way: two cards may name one area.
	const owned = held ?? mine.filter((card) => card.lane !== "execute").flatMap((card) => card.paths);
	const finished = [...new Set(owned)].filter((path) => !working.has(path));
	if (finished.length === 0) return undefined;
	const answer = await claims.release(ctx, finished).catch(failedClaim);
	return answer.ok ? undefined : `paths not released (${sanitizeLine(answer.error)})`;
}

/** What the two-ask crossing took, and what a peer held. */
interface TakenPaths {
	/** The paths this session now holds, which may be fewer than the card names. */
	claimed: string[];
	/** The card's paths a peer holds, from either ask, each named once. */
	conflicts: ClaimConflict[];
	/** Set when a batch was refused outright: the door words it, because the bus is not there. */
	error?: string;
}

/**
 * Claim what nobody holds: the batch as it stands, then — only when conflicts came back — the rest.
 *
 * A batch is all-or-nothing at the bus, and this asks a second time rather than loosening that: one
 * peer-held path used to void the whole crossing, so a card entered `execute` holding nothing while
 * its row read `execute` and named its paths. The second batch can be refused too, by a peer that
 * took a free path in the window between the two asks, so the answer keeps the union of what was
 * refused and never counts a path the later batch refused as claimed. A clean list still costs one
 * call, and the free set is exact because a conflict names the path the card asked for.
 */
async function claimWhatWeCan(claims: Claims, ctx: ExtensionContext, paths: readonly string[]): Promise<TakenPaths> {
	const first = await claims.claim(ctx, paths).catch(failedClaim);
	if (!first.ok) return { claimed: [], conflicts: [], error: first.error };
	if (first.conflicts.length === 0) return { claimed: first.claimed, conflicts: [] };
	const held = new Set(first.conflicts.map((conflict) => conflict.path));
	const free = paths.filter((path) => !held.has(path));
	if (free.length === 0) return { claimed: [], conflicts: first.conflicts };
	const second = await claims.claim(ctx, free).catch(failedClaim);
	if (!second.ok) return { claimed: [], conflicts: first.conflicts, error: second.error };
	return { claimed: second.claimed, conflicts: [...first.conflicts, ...second.conflicts] };
}

/**
 * What two asks said, in one clause: what the crossing took, and what a peer held.
 *
 * A clean batch answers only the first half. A partial one says both, because "claimed 2 paths" alone
 * would read as the card holding every path it names. `tail` is the door's own addition — the edit,
 * whose removals must not stand beside a refused add.
 */
function tookClause(taken: TakenPaths, tail = ""): string | undefined {
	if (taken.claimed.length === 0) {
		return taken.conflicts.length === 0 ? undefined : nothingClaimed(taken.conflicts, tail);
	}
	const took = `claimed ${plural(taken.claimed.length, "path")}`;
	if (taken.conflicts.length === 0) return took;
	return `${took}, ${plural(taken.conflicts.length, "path")} already held by ${holdersOf(taken.conflicts)}${tail}`;
}

/** A seam that threw, as the answer it would have given: a bus that went away is a refusal. */
function failedClaim(error: unknown): { ok: false; error: string } {
	return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

/**
 * What a re-claim answered with something other than "held": the refusal, or the paths another
 * session has. Shorter than the crossing's clause because the card id it follows is the subject.
 */
function reclaimClause(taken: TakenPaths): string | undefined {
	if (taken.error !== undefined) return `not claimed (${sanitizeLine(taken.error)})`;
	// Silence when it all landed: the first turn after a restart is not the place for a receipt. A
	// shortfall is the one thing worth the line, and it now says what was taken beside it.
	return taken.conflicts.length === 0 ? undefined : tookClause(taken);
}

/**
 * What an edit inside `execute` did to the claims: the added paths taken, then the removed ones freed.
 *
 * The order is the all-or-nothing half. A claim that conflicts leaves the removals alone — a
 * half-applied edit would hand a peer a file the card still names, which is the one thing the claim
 * is for — so the refusal names the holders and says nothing was released. Claiming first is also
 * what keeps the card's own file set whole: the batch either took every added path or none.
 */
async function editedClause(
	claims: Claims,
	ctx: ExtensionContext,
	was: readonly string[],
	now: readonly string[],
): Promise<string | undefined> {
	const added = now.filter((path) => !was.includes(path));
	const removed = was.filter((path) => !now.includes(path));
	const said: string[] = [];
	if (added.length > 0) {
		const taken = await claimWhatWeCan(claims, ctx, added);
		if (taken.error !== undefined) return `paths not claimed (${sanitizeLine(taken.error)})`;
		// A refused added path keeps the removals: a half-applied edit would free a file the card still
		// names, so nothing is released and the clause carries both halves, the refusal last.
		if (taken.conflicts.length > 0) {
			return taken.claimed.length === 0
				? nothingClaimed(taken.conflicts, " or released")
				: tookClause(taken, ", nothing released");
		}
		said.push(`claimed ${plural(taken.claimed.length, "path")}`);
	}
	if (removed.length > 0) {
		const answer = await claims.release(ctx, removed).catch(failedClaim);
		if (!answer.ok) return `paths not released (${sanitizeLine(answer.error)})`;
		if (answer.released.length > 0) said.push(`released ${plural(answer.released.length, "path")}`);
		if (answer.notOwned.length > 0) said.push(`${plural(answer.notOwned.length, "path")} not held to release`);
	}
	return said.length === 0 ? undefined : said.join(", ");
}

/**
 * What a crossing did, as one clause: the paths it took, the ones a peer held, or why not.
 *
 * Both halves when it is partial, because a card in `execute` that named six paths and holds five is
 * a fact a reader needs on the line that moved it.
 */
async function claimedClause(claims: Claims, ctx: ExtensionContext, card: Card): Promise<string | undefined> {
	if (card.paths.length === 0) return undefined;
	const taken = await claimWhatWeCan(claims, ctx, card.paths);
	if (taken.error !== undefined) return `paths not claimed (${sanitizeLine(taken.error)})`;
	return tookClause(taken);
}

/**
 * What a release did: nothing on a clean release, and what stays held when the paths are not the
 * writer's to free.
 *
 * `releasePaths` frees the caller's own claims only, so a card taken out of `execute` by another
 * session — the lead's `reclaim`, or a `drop` — leaves the holder's claims where they were until
 * that session stops. Releasing is otherwise cleanup, and a peer blocked by a finished card's
 * claim is the failure rather than the absence of a confirmation; but the paths it could not
 * free are the reason that peer's next claim is refused, so they are the one thing worth a line.
 */
async function releasedClause(
	claims: Claims,
	ctx: ExtensionContext,
	result: Extract<MutateResult, { ok: true }>,
): Promise<string | undefined> {
	const card = result.card;
	if (card.paths.length === 0) return undefined;
	const answer = await claims.release(ctx, card.paths).catch(failedClaim);
	if (!answer.ok) return `paths not released (${sanitizeLine(answer.error)})`;
	if (answer.notOwned.length === 0) return undefined;
	const holder = result.previous?.owner;
	// A writer taking its own card back is not this: whatever it could not release is a third
	// session's, already named when the card entered. The compare is a label rather than `holds`,
	// so a peer wearing the holder's name reads as the holder and stays silent.
	if (holder === undefined || sameWord(holder.label, card.by)) return undefined;
	const verb = answer.notOwned.length === 1 ? "stays" : "stay";
	// The doors are the fact and the reader's next move is to stop waiting for one that will not open:
	// a holder's own card leaving `execute` releases its paths, an `edit` narrowing them releases the
	// removed ones, and the sweep `SESSION_TTL_MS` past the holder's heartbeat takes them and mails it.
	// No `session` verb is named, because the tool's whole surface is `status | send | inbox | read`
	// (`extensions/session-bus/protocol.ts`) — the old tail named `release`, which no door has had
	// since #1055 took `team`'s claim and release away with the store's only caller of `transfer` (#1071).
	return `${plural(answer.notOwned.length, "path")} ${verb} held by ${sanitizeLine(holder.label)} — freed by its own card leaving \`execute\`, an \`edit\` narrowing its \`paths\`, or the sweep ten minutes past its heartbeat`;
}

/**
 * What a batch that took nothing says: the outcome first, because the all-or-nothing rule means no
 * path moved, and only then the paths another session holds.
 *
 * One body for the three board doors, because the conflict a claim, a re-claim and an edit each meet
 * is the same fact, and a door that named only the clashes read as partial success. The success
 * branch of each opens the same way (`claimed 3 paths`), so the pair reads as one verb with two
 * answers. `tail` is the door's own addition: an edit's claim and release fail together.
 */
function nothingClaimed(conflicts: readonly ClaimConflict[], tail = ""): string {
	return `nothing claimed${tail} — ${plural(conflicts.length, "path")} already held by ${holdersOf(conflicts)}`;
}

/** The sessions holding a conflict, each named once, in the order the bus listed them. */
function holdersOf(conflicts: readonly { ownerLabel: string }[]): string {
	const seen: string[] = [];
	for (const conflict of conflicts) {
		const label = sanitizeLine(conflict.ownerLabel);
		if (!seen.includes(label)) seen.push(label);
	}
	return seen.join(", ");
}

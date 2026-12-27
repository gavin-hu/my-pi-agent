/**
 * The `land` door: the seat's verdicts around the landing verb's fixed argv.
 *
 * Three questions are asked here rather than in the verb, because they are the board's own
 * records and not git's: is this caller a hand that may land — the keyboard's or the seat's — is
 * the card in `execute`, and does its current spot-check name a tree. What is left is git, and the card's own words — the scope and the
 * title its subject is made of — which the verb derives and refuses rather than guesses. A refusal
 * carries the card it left alone, the way every other board refusal does.
 *
 * The door is its own module so `actions.ts` — twelve lines under the module ceiling when this
 * landed — pays five lines for the dispatch instead of a hundred, and it is `import()`ed for the
 * same reason: a session that never lands a card never loads the git seams it would need.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef, holds, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { ARTIFACT_LANDED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { planArtifactLanded } from "../artifact/event.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { isPerson, landOwed, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { type BoardAuthority, effectiveAuthority } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { createExecRunner } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { createDeliver, type Deliver } from "../session/client.ts";
import type { BoardSession } from "./session.ts";
import type { CardOp } from "./answer.ts";
import type { BoardConfig } from "./config.ts";
import type { BoardStore, MutateResult } from "./door.ts";
import type { LandPhase } from "./land.ts";
import type { LandRow } from "./git-call.ts";
import { loadLandingVerb } from "./verb.ts";
import { deliverNotice } from "./notices.ts";
import { resolveLanding } from "./landing.ts";
import { landedChain } from "./proof.ts";
import { missingSign } from "./lead.ts";
import {
	holderText,
	NO_ID_REFUSAL,
	type SeatHolder,
	type SeatNamer,
	type SeatRead,
	seatHolderOf,
	seatState,
} from "./seat-text.ts";

/**
 * The store the door asks: the card it reads, and the one write a landing makes — the record of the
 * tree it was handed, which has to land before the push. A suite answers with the board's own store.
 */
export interface LandStore {
	read(id: string): Promise<Card | undefined>;
	mutate(id: string, op: CardOp, actor: Actor, now: number): Promise<MutateResult>;
	/** The board's settings, when the store can answer them: the card's authority ceiling clamps here too. */
	config?(): BoardConfig;
}

/**
 * The seat as the record keeps it, one clock, and the one way this door spells a holder's id.
 *
 * The holder is this session's own id — {@link seatHolderOf}'s answer, and never a word — so
 * `sameSeat` compares like with like and the sentence that names the holder resolves the word from
 * the roster the same call already read (#1069, #1099).
 */
export interface LandSeat {
	read: SeatRead;
	now: number;
	namer: SeatNamer;
	/**
	 * Keep the office this landing is about to spend, on any board's authority (#1750).
	 *
	 * A lease that lapsed while the review ran still names this holder, and the door that spends it is the
	 * door that renews it — one write, best effort, before the verb. It is not the safety argument: the
	 * fence re-reads the seat immediately before the push, and that is the guard against a peer's take.
	 */
	renew(holder: SeatHolder): Promise<void>;
}

/** What the door is handed: the tool's call, and the session making it. */
export interface LandDoorOptions {
	/** The host, for `pi.exec` — the git seam is `createExecRunner`'s — and the bus seam's own halves. */
	pi: Pick<ExtensionAPI, "exec" | "events" | "getAllTools">;
	/** The session's board: the store, the card `land` reads, and the crossing its close owes. */
	runtime: {
		store(cwd: string): Promise<LandStore>;
		/**
		 * The bus seam every other lane crossing asks (`lib/record/workflow/session.ts`'s `cross`).
		 *
		 * Carried here rather than handed in as its own option because a landing's close is a crossing
		 * by the rule `lib/record/workflow/claims.ts` states — `execute` to `done` — and a seam a caller could
		 * leave out is the defect this card closes: the door mutated the store itself, so the release
		 * never ran and a landed card kept the claims of a working one.
		 */
		cross(ctx: ExtensionContext, result: MutateResult): Promise<string | undefined>;
	};
	/**
	 * The lease, read where it lies. The gate asks this rather than the mode entry: the store is the one
	 * truth about who is the lead, and the mode entry says only that this session's tools are narrowed.
	 */
	seat: () => Promise<LandSeat>;
	/** The call's context: its working directory is the checkout a landing runs in. */
	ctx: { cwd: string };
	/** Who is calling, for the sentence that names this session when the seat is not its. */
	me: Actor;
	/** The card the call named, as the model sent it: a call without one is refused, not defaulted. */
	card: string | undefined;
	/**
	 * Told the phase this landing has reached, and drawn by whoever asked for the call (#1769).
	 *
	 * Handed straight to the verb: the door asks the board's questions and adds none of its own, so the
	 * phases a caller sees are the verb's own four and nothing this layer invented.
	 */
	phase?: (phase: LandPhase) => void;
	/** The bus seam, for the notice the holder gets; the production default is `createDeliver(pi)`. */
	notify?: Deliver;
}

/**
 * The answer the tool wraps: the landing's line, or the sentence that stopped it.
 *
 * A landed answer carries the merge twice over, and each copy is for a different reader: `text` spells
 * the record a transcript keeps, and `merge` is the sha itself, so a caller that only needs the glance
 * does not parse a sentence whose spelling would then be load-bearing. `resumed` is the same fact the
 * line's first word states — the close a crash left — read as a flag for the same reason.
 */
export type LandDoorAnswer =
	| { kind: "landed"; text: string; card: Card; merge: string; resumed: boolean }
	| { kind: "refused"; error: string; card?: Card };

/** What one landing's proof reads like: `lead.ts 41/1 · lib/record/workflow/land.ts 30/9`. */
export function proofText(rows: readonly LandRow[]): string {
	return rows.map((row) => `${row.path} ${row.added}/${row.deleted}`).join(" · ");
}

/** How many modules the clause names before it counts the rest. */
const RELOAD_NAMED = 5;

/**
 * The source modules a merge took out of the tree, as its numstat rows spell them.
 *
 * A pane holds the specifier, not the file: a module this names is one a session that started before
 * the merge can no longer import, and the failure it meets is `Cannot find module` on a path nobody
 * can act on (#1728). Only `packages/` is read — a session imports the packs and nothing else — and a
 * suite is left out, because no product module imports one.
 *
 * Two rows are a removal: a path the merge deleted without adding (`added` 0), and the *old* side of
 * git's rename spelling, which is either braced around the part that changed and the part that did
 * not, or the two paths whole when they share no prefix.
 */
export function movedModules(rows: readonly LandRow[]): string[] {
	const gone: string[] = [];
	for (const row of rows) {
		const moved = renameSides(row.path);
		if (moved !== undefined) {
			if (importable(moved.from)) gone.push(moved.from);
			continue;
		}
		if (row.added > 0 || row.deleted === 0) continue;
		if (importable(row.path)) gone.push(row.path);
	}
	return gone;
}

/** Whether a path is one a running session imports: a pack's own source module, and not a suite. */
function importable(path: string): boolean {
	return path.startsWith("packages/") && path.endsWith(".ts") && !path.endsWith(".test.ts");
}

/** The separator git puts between the two sides of a rename. */
const RENAME = " => ";

/**
 * The two paths git's `old => new` spelling names, or nothing when the path is spelled whole.
 *
 * `{a => b}/c.ts` factors the prefix and the suffix out of the pair, and `a/x.ts => b/y.ts` spells
 * both sides when there is nothing to factor. A row git could not pair is two rows — a deletion and
 * an addition — which {@link movedModules} already reads as the deletion it is.
 */
function renameSides(path: string): { from: string; to: string } | undefined {
	const at = path.indexOf(RENAME);
	if (at < 0) return undefined;
	const open = path.lastIndexOf("{", at);
	const close = path.indexOf("}", at);
	if (open < 0 || close < 0) return { from: path.slice(0, at), to: path.slice(at + RENAME.length) };
	const pair = path.slice(open + 1, close).split(RENAME);
	const [from, to] = pair;
	if (from === undefined || to === undefined) return undefined;
	return {
		from: `${path.slice(0, open)}${from}${path.slice(close + 1)}`,
		to: `${path.slice(0, open)}${to}${path.slice(close + 1)}`,
	};
}

/**
 * The clause a landed answer carries when the merge took modules out of the tree.
 *
 * The one repair a land cannot make: a pane's process holds the specifier it imported, so nothing
 * this side of it can put the file back — `/reload` re-reads what it holds, and that is the whole of
 * it. The clause names the modules so a lead can see which panes are affected, and counts the rest
 * past {@link RELOAD_NAMED}, because a landing that moved a directory has more paths than a line.
 *
 * A resumed landing has no numstat — its merge landed before this process started — so it says
 * nothing rather than guessing at what it moved.
 */
export function reloadLine(rows: readonly LandRow[]): string | undefined {
	const gone = movedModules(rows);
	if (gone.length === 0) return undefined;
	const named = gone.slice(0, RELOAD_NAMED).join(", ");
	const rest = gone.length > RELOAD_NAMED ? ` and ${gone.length - RELOAD_NAMED} more` : "";
	const plural = gone.length === 1 ? "" : "s";
	return `\nreload: this merge took ${gone.length} module${plural} out of the tree — /reload every pane opened before it, before its next team call: ${named}${rest}`;
}

/**
 * The seat a landing asks, assembled from the session that is asking.
 *
 * One body for the two doors that land — the tool's and `/board`'s — because the four facts are the
 * session's own: the lease beside the board's directory, the roster the holder's word is resolved from,
 * the clock the term is measured on, and the renewal that keeps the office the landing is about to spend
 * (#1750). A door that assembled them itself would be the second copy of a rule about where a lease
 * lives, and it would be the copy to drift (#1736).
 */
export async function landSeatFrom(
	session: BoardSession,
	store: Pick<BoardStore, "dir" | "lockDir">,
	cwd: string,
): Promise<LandSeat> {
	const { readSeat, renewIfOurs } = await session.defer.seatLease.get();
	const { namedRows, wordFor } = await session.defer.teammate.get();
	// A bus that cannot be read is not a refusal that cannot be worded: the namer falls back to the id's
	// tail, which is what a reader of a one-session board needs anyway.
	const rows = namedRows((await session.roster(cwd).catch(() => undefined)) ?? []);
	return {
		read: await readSeat(store.dir),
		namer: (id: string) => wordFor(id, rows),
		now: session.now(),
		// The fourth fact, and the one this card adds: the office is kept by the door that spends it, through
		// the same body the pen's heartbeat uses, off any board's authority.
		renew: (holder: SeatHolder) =>
			renewIfOurs({ dir: store.dir, lockDir: store.lockDir(), now: session.now(), holder }),
	};
}

/**
 * Why this caller may not land, or `undefined` when one of the two hands that may land is asking.
 *
 * Neither hand is a judgement of its own: the seat is the office a board signs with, and the keyboard
 * is the person who already made the sign — a `/` word is a keystroke, which is the one fact this host
 * reads as attendance. Every other state of the record gets one sentence, because the word that fixes
 * it differs: an absent or lapsed record is a `take`, and a live peer's is a displacement the person
 * types as `steal`. Each of those sentences also names the keyboard door, because the reader most often
 * refused here is the one that can never take the seat — a session holding a card in `execute`, since
 * the seat may not work a card it approves — and a refusal that named only `/lead steal` sent it to a
 * door it is refused at too (#1734, #1736). The mode entry is not asked: membership is the tool set's
 * and says nothing about who is the lead (#1069).
 *
 * The card is read before this is asked, and it pays for itself in the one case the sentence could not
 * previously name: a holder whose card is signed and waits for a push (#1746, #1747). That caller is
 * handed to the seat **by name** — the refusal is the route out of the dead end rather than its
 * description — because the session that holds a card in `execute` may never land it, and the fact
 * used to reach nobody, so a person carried the message by hand. One predicate decides it
 * ({@link landOwed}), the same one the seat's `OWED:` line and the card's row ask, so the three cannot
 * disagree about which card waits for a push. A caller that holds nothing, or holds a card that is not
 * landable, keeps the sentence above.
 */
function landRefusal(
	seated: LandSeat,
	holder: SeatHolder,
	me: Actor,
	card: Card,
	authority?: BoardAuthority,
): string | undefined {
	// The keyboard's hand, and the whole of it: publishing a judgement is not making one, so the person
	// who signs is not asked for a second office to land what they signed.
	if (isPerson(me)) return undefined;
	if (authority === "person") {
		return `${cardRef(card.id)} lands under a person's pen: \`/board land ${card.id}\` at a keyboard, and this session is ${me.label}.`;
	}
	const { read, now, namer } = seated;
	const only = "A card is landed by the seat or the keyboard";
	const keyboard = "`/board land <id>` at a keyboard";
	if (read.kind === "lease") {
		const state = seatState(read.lease, holder, now);
		if (state === "mine") return undefined;
		if (landOwed(card) && holds(card, me)) {
			const ref = cardRef(card.id);
			const word = namer(read.lease.holder.id);
			return `${ref} is signed and in \`execute\`; ${word} holds the seat — ask ${word} to land it (\`/board land ${ref}\` at that keyboard, or \`card land ${ref}\` from that session). This session cannot land its own card.`;
		}
		const word = state === "live" ? "`/lead steal` takes it over" : "`/lead take` takes it";
		return `${only}: ${holderText(read.lease, namer, now)} — ${keyboard} (this session is ${me.label}), or ${word}; a session holding a card in \`execute\` cannot take the seat.`;
	}
	if (read.kind === "none") {
		return `${only}: there is no seat on this board — ${keyboard} (this session is ${me.label}), or \`/lead take\` takes it.`;
	}
	return `${only}: the seat record cannot be read (${read.why}) — ${keyboard} (this session is ${me.label}), or \`/lead steal\` replaces it.`;
}

/**
 * Land the named card, or say why not.
 *
 * The card is read before the seat is asked, and the order is the handoff: the refusal a holder gets
 * names the seat that must land that card, which it cannot do from a card it has not read (#1746,
 * #1747). Reading first costs a stranger the sharper `#4 does not exist` where it used to get the seat
 * sentence — a card id is no secret on a shared board, and the seat sentence is still what the caller
 * that asked nothing useful meets once the id is real. What the read buys is the one fact the seat's
 * `OWED:` line and the card's row already carry, in the place the worker actually stands.
 */
export async function landCardDoor(options: LandDoorOptions): Promise<LandDoorAnswer> {
	const { pi, runtime, ctx, me, card: raw } = options;
	const id = normalizeCardId(raw ?? "");
	if (id === undefined) {
		return { kind: "refused", error: "land needs a card id — try `card land 4`." };
	}
	const store = await runtime.store(ctx.cwd);
	const card = await store.read(id);
	if (card === undefined) return { kind: "refused", error: `${cardRef(id)} does not exist.` };
	// The seat's holder is an id or nothing: a host that reports none leaves this session unable to
	// hold the seat at all, which is one sentence rather than a lease nobody can be addressed at.
	const holder = seatHolderOf(me);
	if (holder === undefined) return { kind: "refused", error: `land needs a seat: ${NO_ID_REFUSAL}`, card };
	const seated = await options.seat();
	const config = store.config?.();
	const authority = config === undefined ? undefined : effectiveAuthority(config.authority, card.contract);
	const refused = landRefusal(seated, holder, me, card, authority);
	if (refused !== undefined) return { kind: "refused", error: refused, card };
	if (card.lane !== "execute") {
		return {
			kind: "refused",
			error: `${cardRef(id)} is in ${card.lane}; a landing is what its spot-check opened, so it runs in \`execute\`.`,
			card,
		};
	}
	const review = speaks(card, "review");
	if (review === undefined) return { kind: "refused", error: missingSign(card, "review"), card };
	const evidence = review.verified;
	if (evidence?.sha === undefined || evidence.branch === undefined) {
		return {
			kind: "refused",
			error: `${cardRef(card.id)}'s spot-check records no tree: a landing needs the commit and the branch \`verify\` ran on — sign it again from the branch's worktree.`,
			card,
		};
	}
	/** The card the landing's own record wrote, when it wrote one. */
	let adopted: Card | undefined;
	// The verb is read from disk for this call, after every refusal a holder can act on: a landing
	// runs the code the tree has now, so a pane that merged a rule file lands without a restart.
	const loaded = await loadLandingVerb();
	if ("error" in loaded) return { kind: "refused", error: loaded.error, card };
	// The words the merge will carry, derived from the card as it is now and compared with the words the
	// pen signed. A merge subject cannot be repaired once it is on the branch, so the one artifact nobody
	// can edit afterwards is the one the review read. An older sign that recorded no subject re-presents.
	const subject = loaded.verb.landSubject(card);
	if (evidence.subject === undefined) {
		return {
			kind: "refused",
			error: `${cardRef(card.id)}'s spot-check records no merge subject: present it again from the branch's worktree — the review signs the words the merge will use.`,
			card,
		};
	}
	if (subject !== evidence.subject) {
		return {
			kind: "refused",
			error: `${cardRef(card.id)}'s merge subject moved — the review signed "${evidence.subject}", and the card now derives "${subject}": re-present it at this tip.`,
			card,
		};
	}
	// The facts the landing is handed, read once: the record the seam writes and the branch `land` proves
	// are the same tree, and a closure cannot narrow a field it reads later. The sign's own tree rides
	// along when it recorded one, so a landing can refuse evidence taken on another tree (#1320).
	const reviewed = {
		sha: evidence.sha,
		branch: evidence.branch,
		...(evidence.tree === undefined ? {} : { tree: evidence.tree }),
	};
	// The office is spent by this call, so the call keeps it: after every refusal the door can answer and
	// before the verb, one write renews a lease that lapsed while the review ran (#1750). A store that
	// cannot write costs a fresh term, not the merge — the fence below is the guard against a peer's take.
	await seated.renew(holder);
	const answer = await loaded.verb.landCard({
		card,
		cwd: resolveEffectiveCwd(ctx.cwd),
		reviewed,
		run: createExecRunner(pi),
		verb: loaded.verb,
		mode: config?.landMode ?? "auto",
		...(options.phase === undefined ? {} : { phase: options.phase }),
		// The one board write a landing makes, and `landCard` places it after the fence and immediately before
		// the push: a process that dies after the push leaves the reviewed commit on the card, so the close
		// still resolves the merge the chain declares (#1161) — and a refusal before the push leaves nothing.
		record: async (words) => {
			const written = await store.mutate(
				card.id,
				{ kind: "landing", sha: reviewed.sha, branch: reviewed.branch, subject: words },
				me,
				seated.now,
			);
			if (!written.ok) return written.error;
			adopted = written.card;
			return undefined;
		},
		// The lease, asked again at the last moment before the push: a landing long enough for a person to
		// steal the seat must not publish under the thief's name, and the arena is removed either way.
		fence: async () => landRefusal(await options.seat(), holder, me, card, authority),
		// A crash between the push and the close: the card recorded the reviewed tree, and the fetched
		// trunk already carries a merge the chain declares. Closing that merge is the whole retry — no
		// arena, no second merge, no second push. A chain read that failed refuses rather than guesses.
		resume: async (trunk) => {
			if (card.landing?.sha !== reviewed.sha || card.landing.branch !== reviewed.branch) return undefined;
			const proof = await landedChain(
				{ read: store.read, root: () => resolveEffectiveCwd(ctx.cwd) },
				card.id,
				pi,
				undefined,
				trunk.mode === "remote" ? trunk.ref : trunk.branch,
			).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
			if (proof instanceof Error) return { error: messageOf(proof) };
			if (proof === undefined) return undefined;
			const check = resolveLanding(proof, reviewed.sha, card.id);
			return "error" in check ? undefined : { merge: check.sha, subject };
		},
	});
	if ("error" in answer) return { kind: "refused", error: answer.error, card };
	// The close: the landing is the close, so the same write that recorded the reviewed tree records the
	// merge it became and stops the card being in flight. A refusal cannot undo the merge — it is on
	// main — so it is a clause on the answer, and the holder's `close` is the door it leaves open.
	const closed = await store.mutate(
		card.id,
		{ kind: "landing", sha: reviewed.sha, branch: reviewed.branch, merge: answer.merge, subject: answer.subject },
		me,
		seated.now,
	);
	if (closed.ok) adopted = closed.card;
	const closeLine = closed.ok ? `\nclosed: ${cardRef(card.id)} is done` : `\nclose refused: ${closed.error}`;
	// The crossing the close owes: a done card claims nothing, so the paths it held are freed here
	// rather than at a sweep a live pane's heartbeat keeps postponing. Silent on a clean release.
	const crossed = closed.ok ? await options.runtime.cross(options.ctx as ExtensionContext, closed) : undefined;
	const claimsLine = crossed === undefined ? "" : `\nclaims: ${crossed}`;
	// The card the record wrote, when it did: the answer draws the revision the landing left, not the one
	// it read before it merged.
	const held = adopted ?? card;
	// The plan a card records is closed by the plan's own writer, not here: team announces the
	// neutral landing and the artifact it names, and stops. A subscriber's throw is a clause on
	// nothing — the merge is on `main` whatever a listener does with the news — so the emit cannot
	// cost a landing.
	if (closed.ok) {
		const artifact = planArtifactLanded(held.planPath, answer.merge, held.landed?.at ?? Date.now(), me.label);
		if (artifact !== undefined) {
			try {
				pi.events.emit(ARTIFACT_LANDED_CHANNEL, artifact);
			} catch {
				// A listener that answers with a throw is answered by nobody: the landing stands, and the
				// plan it named keeps the close it last recorded.
			}
		}
	}
	// A resume has no numstat — the merge landed before this process started — so its proof line is the
	// merge the chain named, and a landing with no rows (a merge that moved nothing) omits it too.
	const lead = answer.resumed === true ? "Resumed" : "Landed";
	const proof = answer.rows.length === 0 ? "" : `\nproof: ${proofText(answer.rows)}`;
	// The one fact a landing owes the panes older than it: a module the merge took out of the tree is
	// one they hold the specifier to, and no write on this side can put it back (#1728).
	const reload = reloadLine(answer.rows) ?? "";
	const told = await tellHolder({
		pi,
		ctx,
		card: held,
		merged: answer.merge,
		closed: closed.ok,
		...(options.notify === undefined ? {} : { notify: options.notify }),
	});
	return {
		kind: "landed",
		text: `${lead}: merge ${answer.merge.slice(0, 8)} — ${answer.subject}${proof}${reload}\npublished: ${answer.published}\nbranch: ${answer.branch}${closeLine}${claimsLine}${told}`,
		card: held,
		merge: answer.merge,
		resumed: answer.resumed === true,
	};
}

/**
 * Tell the card's holder the merge is on `main` and the close is theirs.
 *
 * Best effort in the one direction that matters: the merge is on `main` and the branch is untouched,
 * so a bus that refuses costs a clause on the seat's line and never an undo. The role resolves
 * against the card's own owner record, so a holder whose session has exited keeps the message for
 * its next turn.
 */
async function tellHolder(options: {
	pi: Pick<ExtensionAPI, "events" | "getAllTools">;
	ctx: { cwd: string };
	card: Card;
	merged: string;
	/** Whether the landing closed the card, so the sentence names the holder's next move or its absence. */
	closed: boolean;
	notify?: Deliver;
}): Promise<string> {
	const told = await deliverNotice({
		kind: "land",
		card: options.card,
		merged: options.merged,
		closed: options.closed,
		// The seam reads the context only to make its tool call, which runs in `cwd`: a landing
		// always passes the tool's own context through, and a suite hands it the same `{ cwd }`.
		ctx: options.ctx as ExtensionContext,
		deliver: options.notify ?? createDeliver(options.pi),
	});
	return told.line === undefined ? "" : `\n${told.line}`;
}

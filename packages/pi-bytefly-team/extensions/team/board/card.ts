/**
 * The card record: the shape one card file holds, the caps a write is held to,
 * and the parser that decides whether a file on disk is still a card.
 *
 * A card is the feature-level unit of the shared board: one outcome, one owner,
 * and the history that explains it. Steps are deliberately *not* cards — they
 * live in the owner's plan and todo — so a card carries a title and hints rather
 * than a checklist.
 *
 * The record is untrusted when it comes back off disk: a file may be half-written
 * by a process that died, hand-edited, or left by an older version. {@link isCard}
 * is the shape every read is held to; the reader that maps an older shape onto this
 * one is `pile.ts`, so the router, the tool, and the page see the same record or none.
 * Value-only: no I/O, no state.
 */

import { EMPTY_PATH, outsideRepository, overLimit, tooManyPaths } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { pageSource, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type CardLanding, type Contract, type Handoff, isCardLanding, isContract, isHandoff } from "./contract.ts";
import { isWaiting, LANES, type Lane, OWNERLESS_LANES, type Waiting } from "./lane.ts";
import { CARD_TYPES, type CardType, PRIORITIES, type Priority } from "./mark.ts";
import { isSign, type SignRecord } from "./sign.ts";
/** The schema version this build writes. A file with another value is refused, never migrated in place. */
export const CARD_VERSION = 3;

/**
 * The card versions this build can read.
 *
 * A v1 file is the record before the lane and the block were renamed, and a v2 file is one that
 * still stored its lane and its parks: `readCard` maps both into the facts that derive them and hands
 * back a v3 card, and the file itself is rewritten only when the card is next written. A version
 * above {@link CARD_VERSION} is a newer build's record, which this one names rather than guesses at.
 */
export const SUPPORTED_VERSIONS = [1, 2, CARD_VERSION] as const;

/**
 * The sha a close records when no merge can be named: an instruction, not a commit.
 *
 * `landed` is what derives `done`, so an instruction close still states one — and this is the marker
 * that says there is no commit to print.
 */
export const CLOSE_BY_INSTRUCTION = "instruction";

/** Longest title, in characters. One line, so it cannot wrap a lane row. */
export const MAX_TITLE = 120;

/** Most path hints one card may carry — a hint is a prefix, so a wide change names the directory rather than its files. */
export const MAX_PATHS = 12;

/** Longest path hint, in characters. */
export const MAX_PATH = 200;

/**
 * Longest recorded plan, in characters.
 *
 * A name is short, and what needs the room is the absolute path an older card stored: a deep
 * agent directory plus a stamped plan name, under a platform's own limit.
 */
export const MAX_PLAN = 1024;

/**
 * Longest single note, in characters — the cap a `note` and a sign's account share, since `approve`
 * and `review` record theirs as one. It bounds the card file and the rollup line: peak 1,198 under the old 1,200.
 */
export const MAX_NOTE = 4000;

/** How many notes one card keeps; the oldest drops past this, counted in `notesDropped`. */
export const MAX_NOTES = 8;

/**
 * How many lane transitions one card keeps; the oldest drops past this, counted in
 * `logDropped`. Bounded at write time rather than by a janitor, because nothing prunes a board:
 * the log is the only record of when a lane was entered, so every card has to afford one.
 */
export const MAX_LOG = 8;

/** How many other cards one card may wait on. */
export const MAX_DEPENDS = 6;

/** Who holds a card: the session id when it is known, and always the label it is addressed by. */
export interface CardOwner {
	/** Session id, when the claim came from a live session. */
	id?: string;
	/** The bus label, which is what a peer is addressed by. */
	label: string;
	/**
	 * The handoff that made this owner, when one did; a claim's owner has none, and `told` absent
	 * means the bus never took the message. A released card carries none — the owner it lived on is gone.
	 */
	handoff?: Handoff;
}

/** One note: who wrote it, when, and what it says. */
export interface CardNote {
	by: string;
	at: number;
	text: string;
}

/**
 * One lane a card has been in, when it got there, and who moved it.
 *
 * `updatedAt` moves on every write, so it answers "when was this last touched", not
 * "how long has this been blocked": a note filed against a blocked card resets it. A
 * transition is recorded only when the lane actually changes, which is the fact the
 * page needs and the one a reader has no way to reconstruct.
 */
export interface CardTransition {
	lane: Lane;
	at: number;
	by: string;
	/**
	 * What the card was parked on, when the lane entered is `blocked`.
	 *
	 * The present park is deleted when the card leaves `blocked`, so without this the
	 * answer to "why did this sit for two days" dies with the resume. The log keeps it for
	 * as long as the transition lives, which is the same bounded history as every other transition.
	 */
	waiting?: Waiting;
}

/** One feature on the board. */
export interface Card {
	/** Schema version; an unknown value is refused rather than guessed at. */
	v: 3;
	/** `"4"`, shown as `#4`. Allocated by the store, never by a caller. */
	id: string;
	/** One line, ≤ {@link MAX_TITLE} — the feature's outcome. */
	title: string;
	lane: Lane;
	owner?: CardOwner;
	/** Repository-relative hints, never claims. */
	paths: string[];
	/**
	 * The plan the work is done against, once one is recorded: its name in this repository's store.
	 */
	planPath?: string;
	/**
	 * The digest of the plan's words as they read now, stamped by the board's card read.
	 *
	 * Derived, never authored: an approval covers the plan's text as well as the promise, so the
	 * reader that has the plan store hands this to `speaks()`. Absent when the card names no plan
	 * or the plan cannot be read, which is what makes an unreadable plan a stale sign rather than
	 * a speaking one.
	 */
	planDigest?: string;
	/** What the card promises before it may be executed, and who approved that wording. */
	contract?: Contract;
	/** Who spot-checked the finished work, and when: what a move to `done` requires. */
	review?: SignRecord;
	/** The merge the reviewed commit became; absent when the card closed by instruction. */
	landed?: { sha: string; at: number };
	/** The reviewed tree a landing was handed, written before the merge that may not survive it (#1161). */
	landing?: CardLanding;
	/**
	 * What the card is parked on, when it is.
	 *
	 * A dependency is a different thing, and `waits` is what refuses a claim; this is the
	 * human decision a card was parked on. Absent unless the card is parked, and deleted
	 * when it resumes — the transition log keeps what it was.
	 */
	waiting?: Waiting;
	/**
	 * When this card was last offered, and to whom when the offer named a peer.
	 *
	 * An offer is a bus event and an event leaves nothing behind, so this is the one fact it can
	 * leave: a claim, a release or a move clears it, and a record here means the offer is open.
	 * `offeredTo` is advice, never a claim — the named session hears first and anyone may still
	 * take the card, because the session that offered it holds no veto.
	 */
	offeredAt?: number;
	offeredTo?: CardOwner;
	/** How urgent the feature is; absent reads as {@link DEFAULT_PRIORITY}. */
	priority?: Priority;
	/** What the card changes about the package, when it was recorded; absent draws nothing. */
	type?: CardType;
	/**
	 * Whether an existing user must change something because of this card.
	 *
	 * Independent of the type — a feature can add and break, a fix can fix and break, a
	 * refactor cannot — and absent reads as false, because most cards break nobody.
	 */
	breaking?: boolean;
	/** Ids of the cards this one waits for; absent reads as none. */
	dependsOn?: string[];
	/** The last {@link MAX_NOTES} notes, oldest first. */
	notes: CardNote[];
	/** How many notes dropped off the front, so a reader knows history was elided. */
	notesDropped: number;
	/**
	 * The lanes this card has been in, oldest first: the last {@link MAX_LOG} transitions.
	 *
	 * Absent on a card written before this field existed, which is why every reader goes
	 * through {@link laneSince} rather than reading the list directly.
	 */
	log?: CardTransition[];
	/** How many transitions dropped off the front, so a reader knows the log was elided. */
	logDropped?: number;
	/** Bumped per write: the readers' change signal, never compared on the write path. */
	rev: number;
	createdAt: number;
	updatedAt: number;
	/** The label of whoever wrote this revision. */
	by: string;
}

/** A card's landing: the merge commit that carried it, and when the board recorded it. */
export interface Landing {
	/** The merge that carried the review, or the reviewed commit when it is itself a landing. */
	sha: string;
	/** When the board recorded it, on the board's clock. */
	at: number;
}

/** Whether `value` is a landing this build can read: a commit and a whole moment. */
export function isLanding(value: unknown): value is Landing {
	if (typeof value !== "object" || value === null) return false;
	const landing = value as Record<string, unknown>;
	return (
		typeof landing.sha === "string" &&
		landing.sha !== "" &&
		typeof landing.at === "number" &&
		Number.isInteger(landing.at)
	);
}

/** A rejected field, phrased for the model: what was wrong, not that something was. */
export type FieldError = { error: string };

/** The title as stored: one sanitized line, or the reason it cannot be one. */
export function normalizeTitle(raw: unknown): { title: string } | FieldError {
	if (typeof raw !== "string") return { error: "title is required." };
	const title = sanitizeLine(raw).trim();
	if (title === "") return { error: "title is required." };
	if (title.length > MAX_TITLE) return { error: overLimit("title", title.length, MAX_TITLE) };
	return { title };
}

/**
 * The path hints as stored: deduplicated, posix-separated, and inside the repository.
 *
 * A hint is not a claim, so it is never resolved against the filesystem — but an
 * absolute path or one that climbs out of the repository would read as a claim on
 * something the board cannot see, so both are refused.
 *
 * A hint is a **prefix**: the write gate matches it with `isInsideReal`, so `lib/workflow` covers every file
 * under it, and the bus's claim nests the same way (`claimsConflict`). That is why {@link MAX_PATHS} is no
 * wall — a card wider than twelve files names the directories they share, not the files.
 */
export function normalizePathHints(raw: unknown): { paths: string[] } | FieldError {
	if (raw === undefined) return { paths: [] };
	if (!Array.isArray(raw)) return { error: "paths must be a list of repository-relative paths." };
	if (raw.length > MAX_PATHS) return { error: tooManyPaths(MAX_PATHS) };
	const paths: string[] = [];
	for (const entry of raw) {
		if (typeof entry !== "string") return { error: "every path must be a string." };
		const cleaned = sanitizeLine(entry).trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
		if (cleaned === "") return { error: EMPTY_PATH };
		if (cleaned.length > MAX_PATH) return { error: overLimit("a path", cleaned.length, MAX_PATH) };
		if (cleaned.startsWith("/") || /^[a-zA-Z]:\//.test(cleaned)) {
			return { error: `path "${cleaned}" is absolute; use a repository-relative path.` };
		}
		if (cleaned.split("/").includes("..")) return { error: outsideRepository(cleaned) };
		if (!paths.includes(cleaned)) paths.push(cleaned);
	}
	return { paths };
}

/** A card's dependencies, with the absent field read as its meaning. */
export function dependsOf(card: Pick<Card, "dependsOn">): readonly string[] {
	return card.dependsOn ?? [];
}

/**
 * When the card entered the lane it is in now, or `undefined` when its history is silent.
 *
 * Two ways to know nothing: a card written before the log existed, and one whose entry
 * for the current lane has dropped off the front of a full log. Both read the same to a
 * caller — the page draws no age — rather than a guess from `updatedAt`, which is a
 * different fact and would be wrong exactly when a card is being worked on.
 */
export function laneSince(card: Card): number | undefined {
	const last = card.log?.at(-1);
	return last !== undefined && last.lane === card.lane ? last.at : undefined;
}

/**
 * How strongly `query` names `card`, or `undefined` when it does not.
 *
 * The page's filter, `board read`'s `query`, and the quick open's ranking are one question,
 * so they are the same rule here — and the same *body*: this function's source is spliced
 * into the browser bundle as `MATCH_RANK_JS`. A second copy in the page is exactly what
 * drifted before, and a rank that disagreed with the match would list a card the board did
 * not draw.
 *
 * The number is the answer's weight, which is the order a reader means when they type:
 * their id exactly, then a title that opens with it, then a title that holds it, then who
 * holds the card and what kind of work it is, then where it lives, and only then the
 * reasoning — a plan path and the notes, which are the two fields that make a card findable
 * by what it says. The kind is here because a label a reader can see is a word they will type.
 * Equal ranks are the caller's order to settle; the page keeps the frame's.
 *
 * The id is the handle a reader already has, so it is answered exactly rather than as a
 * substring — a bare `1` naming #1, #10–#19 and #100 would be a query nobody typed — and a
 * reference is read here the way `normalizeCardId` reads one, `#` and leading zeros aside.
 * That reading is inline because the page gets this body and no other code: a helper beside
 * it would be a name the bundle does not have.
 */
export function matchRank(card: Card, query: string): number | undefined {
	const needle = query.trim().toLowerCase();
	// An empty query names every card equally: the page draws no list for it, and a read that
	// names no query keeps the whole board.
	if (needle === "") return 0;
	const ref = needle.replace(/^#/, "").replace(/^0+(?=\d)/, "");
	if (card.id === ref) return 0;
	const title = card.title.toLowerCase();
	if (title.startsWith(needle)) return 1;
	if (title.includes(needle)) return 2;
	if (card.owner !== undefined && card.owner.label.toLowerCase().includes(needle)) return 3;
	if (card.type !== undefined && card.type.includes(needle)) return 3;
	if (card.breaking === true && "breaking".includes(needle)) return 3;
	if (card.paths.some((path) => path.toLowerCase().includes(needle))) return 4;
	if (card.planPath !== undefined && card.planPath.toLowerCase().includes(needle)) return 5;
	if (card.notes.some((note) => note.text.toLowerCase().includes(needle))) return 6;
	return undefined;
}

/** Whether `query` names `card` at all: the rank's own answer, read as a boolean. */
export function matchesQuery(card: Card, query: string): boolean {
	return matchRank(card, query) !== undefined;
}

/** The same body, as the browser receives it: one rule for the tool, the lanes, and the list. */
export const MATCH_RANK_JS = pageSource(matchRank);

/** One note's text: a single sanitized line, or why it cannot be one — the refusal names the tool's `note`. */
export function normalizeNote(raw: unknown): { text: string } | FieldError {
	if (typeof raw !== "string") return { error: "note is required." };
	const text = sanitizeLine(raw).trim();
	if (text === "") return { error: "note is required." };
	if (text.length > MAX_NOTE) return { error: overLimit("note", text.length, MAX_NOTE) };
	return { text };
}

/**
 * The recorded plan: one line, and nothing more.
 *
 * The board never reads the plan: `artifact.ts` resolves the caller's path against this
 * repository's plan store and answers the plan's name, so what a card keeps is a name rather than
 * this host's path. A card written before that holds an absolute path, and is read as one. This
 * only holds the record to one line and {@link MAX_PLAN}.
 */
export function normalizePlanPath(raw: unknown): { path: string } | FieldError {
	if (typeof raw !== "string") return { error: "path is required." };
	const path = sanitizeLine(raw).trim();
	if (path === "") return { error: "path is required." };
	if (path.length > MAX_PLAN) return { error: overLimit("path", path.length, MAX_PLAN) };
	return { path };
}

/**
 * The board's version, as one string: every card's id and revision, sorted.
 *
 * The page pushes a snapshot only when this moves, so the signature has to differ
 * for a revision bump even inside one millisecond — which is why it carries `rev`
 * rather than a timestamp. A dropped card changes it by leaving.
 */
export function signatureOf(cards: readonly Card[]): string {
	return cards
		.map((card) => `${card.id}:${card.rev}`)
		.sort()
		.join(",");
}

/**
 * Whether `actor` is the owner of `card`.
 *
 * The id decides when both sides have one — a session that renamed itself is still the same
 * holder — and the label decides otherwise, case-insensitively; a handoff the bus could not
 * resolve withdraws that, so the label is where mail goes and not who writes. A structural actor
 * is what lets the record own this rule while `rules.ts` and `steps.ts` share it.
 */
export function holds(card: Card, actor: { id?: string; label: string }): boolean {
	const owner = card.owner;
	if (owner === undefined) return false;
	if (owner.id !== undefined && actor.id !== undefined) return owner.id === actor.id;
	return owner.handoff?.unresolved !== true && owner.label.toLowerCase() === actor.label.toLowerCase();
}

/**
 * Whether the owner has not heard the handoff that made it one.
 *
 * The rule lives in `sign.ts`, which is where its only reader asks it; this module keeps the export the
 * card's own callers already import, so a value edge runs card → sign and never back.
 */
export { owesHandoff } from "./sign.ts";

/**
 * Whether `value` is a card this build can trust: its shape, and the invariants a bug could
 * otherwise smuggle past the rules. A card that fails
 * here is dropped by the reader rather than repaired, because a repair would guess at
 * which half of the record was meant.
 */
export function isCard(value: unknown): value is Card {
	if (typeof value !== "object" || value === null) return false;
	const card = value as Record<string, unknown>;
	if (card.v !== CARD_VERSION) return false;
	if (typeof card.id !== "string" || !/^[0-9]+$/.test(card.id)) return false;
	if (typeof card.title !== "string" || card.title === "") return false;
	if (!LANES.includes(card.lane as Lane)) return false;
	// The lane was just proved to be one of `LANES`, which is the whole guarantee the cast
	// names: from here the table can be addressed by it.
	const lane = card.lane as Lane;
	if (!isOwner(card.owner)) return false;
	if (!Array.isArray(card.paths) || card.paths.length > MAX_PATHS) return false;
	if (!card.paths.every((path) => typeof path === "string")) return false;
	if (card.planPath !== undefined && typeof card.planPath !== "string") return false;
	if (card.planDigest !== undefined && (typeof card.planDigest !== "string" || card.planDigest === "")) return false;
	if (card.contract !== undefined && !isContract(card.contract)) return false;
	if (card.review !== undefined && !isSign(card.review)) return false;
	// A read has already dropped a landing it cannot resolve, so this is the shape a write produces.
	if (card.landed !== undefined && !isLanding(card.landed)) return false;
	if (card.landing !== undefined && !isCardLanding(card.landing)) return false;
	if (card.waiting !== undefined && !isWaiting(card.waiting)) return false;
	if (card.offeredAt !== undefined && !Number.isInteger(card.offeredAt)) return false;
	if (card.offeredTo !== undefined && !isOwner(card.offeredTo)) return false;
	if (card.priority !== undefined && !PRIORITIES.includes(card.priority as Priority)) return false;
	if (card.type !== undefined && !CARD_TYPES.includes(card.type as CardType)) return false;
	if (card.breaking !== undefined && typeof card.breaking !== "boolean") return false;
	if (card.dependsOn !== undefined && !isDepends(card.dependsOn)) return false;
	if (!Array.isArray(card.notes) || card.notes.length > MAX_NOTES) return false;
	if (!card.notes.every(isNote)) return false;
	if (typeof card.notesDropped !== "number") return false;
	if (card.log !== undefined && (!Array.isArray(card.log) || card.log.length > MAX_LOG)) return false;
	if (Array.isArray(card.log) && !card.log.every(isTransition)) return false;
	if (card.logDropped !== undefined && !isCount(card.logDropped)) return false;
	if (typeof card.rev !== "number" || !Number.isInteger(card.rev) || card.rev < 1) return false;
	if (typeof card.createdAt !== "number" || typeof card.updatedAt !== "number") return false;
	if (typeof card.by !== "string") return false;
	// One ownerless lane, and the table says which: a pool card has no holder, and every
	// card that is somebody's work has one.
	return OWNERLESS_LANES.includes(lane) === (card.owner === undefined);
}

export function isOwner(value: unknown): boolean {
	if (value === undefined) return true;
	if (typeof value !== "object" || value === null) return false;
	const owner = value as Record<string, unknown>;
	if (typeof owner.label !== "string" || owner.label === "") return false;
	if (owner.handoff !== undefined && !isHandoff(owner.handoff)) return false;
	return owner.id === undefined || typeof owner.id === "string";
}

/**
 * Whether `value` is a dependency list this build can trust: card ids, unowned ids,
 * and no repeats — a set, because waiting twice on one card means nothing.
 */
function isDepends(value: unknown): boolean {
	if (!Array.isArray(value) || value.length > MAX_DEPENDS) return false;
	const seen = new Set<string>();
	for (const id of value) {
		if (typeof id !== "string" || !/^[0-9]+$/.test(id) || seen.has(id)) return false;
		seen.add(id);
	}
	return true;
}

/** A recorded lane change: a lane, a moment, and who moved it, and what it parked on. */
function isTransition(value: unknown): value is CardTransition {
	if (typeof value !== "object" || value === null) return false;
	const entry = value as Record<string, unknown>;
	if (entry.waiting !== undefined && !isWaiting(entry.waiting)) return false;
	return (
		LANES.includes(entry.lane as Lane) &&
		typeof entry.at === "number" &&
		Number.isInteger(entry.at) &&
		typeof entry.by === "string" &&
		entry.by !== ""
	);
}

/** A count a reader can trust: a whole number that never ran backwards past zero. */
function isCount(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isNote(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const note = value as Record<string, unknown>;
	return typeof note.by === "string" && typeof note.at === "number" && typeof note.text === "string";
}

/** The version of the tombstone record itself; it moves with neither the card record nor time. */
export const ENDED_VERSION = 1;

/** What a dropped card leaves: its spent id and what it was. */
export interface EndedCard {
	/** Schema version for the record itself; it moves with neither the card record nor time. */
	v: 1;
	/** The id that is now spent, without padding. */
	id: string;
	/** What the card was called, so a note that names its id still reads. */
	title: string;
	/** The lane it was in when it ended. */
	lane: Lane;
	/** Who ended it. */
	by: string;
	/** The owner it had, when it had one. */
	owner?: CardOwner;
	/** When it ended. */
	at: number;
	/** Why it ended: the operation, which is `drop` today. */
	why: "dropped";
}

/** Whether `value` is a tombstone this build can read. */
export function isEndedCard(value: unknown): value is EndedCard {
	if (typeof value !== "object" || value === null) return false;
	const ended = value as Record<string, unknown>;
	if (ended.v !== ENDED_VERSION) return false;
	if (typeof ended.id !== "string" || !/^[0-9]+$/.test(ended.id)) return false;
	if (typeof ended.title !== "string" || ended.title === "") return false;
	if (!LANES.includes(ended.lane as Lane)) return false;
	if (typeof ended.by !== "string" || ended.by === "") return false;
	if (!isOwner(ended.owner)) return false;
	if (typeof ended.at !== "number" || !Number.isInteger(ended.at)) return false;
	return ended.why === "dropped";
}

/**
 * A card's id as a caller spells it: pure string rules, here because every surface pays, and without
 * the file name's padding — the record carries `4`, its file is `0004.json`.
 */
export function canonicalCardId(id: string): string {
	return id.replace(/^0+(?=\d)/, "");
}

/** A card id as a caller writes it (`4`, `#4`, `0004`), in its canonical spelling. */
export function normalizeCardId(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	const id = raw.trim().replace(/^#/, "");
	return /^[0-9]+$/.test(id) ? canonicalCardId(id) : undefined;
}

/** The id as everything user-facing writes it. */
export function cardRef(id: string): string {
	return `#${id}`;
}

/** A `card` argument read once: the id every spelling names, or the sentence saying why none. */
export function cardArg(raw: unknown): { id: string } | { error: string } {
	if (raw === undefined) return { error: 'card is required: pass the id, e.g. "4".' };
	const id = normalizeCardId(raw);
	return id === undefined ? { error: `"${String(raw)}" is not a card id.` } : { id };
}

/** The ref a call line prints for a `card` argument, and nothing when it names no card. */
export function cardRefOf(raw: unknown): string {
	const id = normalizeCardId(raw);
	return id === undefined ? "" : cardRef(id);
}

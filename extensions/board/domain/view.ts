/**
 * The snapshot: the one shape the page knows, built on the server.
 *
 * The browser is a dumb renderer over this record, so the lanes, the counts, the
 * rollup, and the store's size are decided in one place and a client cannot invent
 * a state the model surface would not report. `sig` is what makes a push cheap:
 * the page is re-sent only when a card's revision moved.
 *
 * `where` is the store's own path, shortened, so a reader can tell which directory
 * a shared board is filed under — and so nothing here needs a "remote" variant that
 * no backend produces. `repo` and `root` are the same board said aloud: the repository
 * root's own name, which a tab can carry, and its whole path for the hover title.
 *
 * Pure: the caller supplies the cards, the clock, and the sizes it read.
 */

import { homedir } from "node:os";
import type { HostRecord } from "../../../lib/session/hosts.ts";
import { presenceOf, SESSION_TTL_MS, type SessionPresence } from "../../../lib/session/roster.ts";
import type { WaitingMail, WaitingPage, WaitingRecipient } from "../../../lib/session/ledger.ts";
import { answered } from "../../../lib/session/ledger.ts";
import { type ActivityFeed, activityOf } from "./activity.ts";
import { type Card, laneSince, signatureOf } from "../../../lib/board/card.ts";
import { priorityOf, type Priority } from "../../../lib/board/mark.ts";
import type { Skip } from "../../../lib/board/mark.ts";
import { LANES, type Lane, laneIndex, OWNERLESS_LANES, pulled, terminal } from "../../../lib/board/lane.ts";
import { LANE_WORDS, type LaneRole } from "./tone.ts";
import { limitOf } from "./limits.ts";
import { DEFAULT_AUTHORITY, DEFAULT_WIP, type BoardAuthority, type WipLimits } from "../../../lib/board/settings.ts";
import { blockersOf, dependentIndexOf, indexOf, lanesText, openDependentsIn, readiedBy } from "./links.ts";
import type { DependentIndex } from "./links.ts";
import { noRecordOf, withLiveOwner } from "./round-text.ts";
import { contractRoute } from "./artifact.ts";
import { buildRound, type RoundSummary } from "./round.ts";
import {
	refusedSuffix,
	rosterSignature,
	type TeammateRow,
	teammatesOf,
	type ViewTeammate,
} from "../../../lib/team/tab.ts";

export type { TeammateRow, ViewTeammate };

/**
 * One lane as a surface reads it: where it sits, and the three facts a row and a refusal turn on.
 *
 * `terminal` and `ownerless` are what a row *looks like* — a finished card's face, and the pool that
 * belongs to nobody — while `pulled` is the lane a limit is asked from, and `route` is the sentence a
 * refusal prints back to it. One function because a surface holding only a lane has no snapshot to
 * read them off, and a surface that re-decided one would be a second lane table.
 */
export interface LaneFacts {
	/** Where the lane sits in `LANES`: the order a listing, a tray and a rollup share. */
	order: number;
	/** Whether a card in this lane has no owner. */
	ownerless: boolean;
	/** Whether the lane is the end of the line: nothing moves out of it. */
	terminal: boolean;
	/** Whether the lane admits cards by pull, and so is held to a WIP limit. */
	pulled: boolean;
	/** The route back to a recorded plan, which every refusal naming `contract` prints. */
	route: string;
}

/** One lane's facts, derived from the rule table rather than stated a second time. */
export function laneFacts(lane: Lane): LaneFacts {
	const rule = { ownerless: OWNERLESS_LANES.includes(lane), terminal: terminal(lane), pulled: pulled(lane) };
	return {
		order: laneIndex(lane),
		ownerless: rule.ownerless,
		terminal: rule.terminal,
		pulled: rule.pulled,
		route: contractRoute({ lane }),
	};
}

/**
 * The board's seat, as a page may draw it.
 *
 * One record instead of the per-row boolean it used to be: a lease that has lapsed is nobody's, so
 * a page holding only `lead` on a roster row had no way to say the seat was free — and the queue
 * that column exists for kept listing moves with no one pointed at (#1329).
 */
export interface ViewSeat {
	/** The lease's holder id, absent when nobody holds it. */
	holder?: string;
	/**
	 * When the last lease ran out: the instant a reader's eye turns into an age.
	 *
	 * A stamp rather than a phrase, because the page's ticker draws ages and a wording decided here
	 * would be a second copy of that rule. Absent when no record has ever named an end.
	 */
	lapsedAt?: number;
	/** The hand the board's setting grants, which is what a row that owes a signature names. */
	authority: BoardAuthority;
}

/** One machine on the bus, as the Team tab draws it: a `hosts/` row, not this machine's. */
export interface ViewMachine {
	/** The name the machine wrote when it first appeared, which it keeps. */
	name: string;
	/** When a session on it last beat, which is the only liveness another machine can offer. */
	seen: number;
	/**
	 * `live` while that heartbeat is inside the bus's window, `quiet` once it has aged.
	 *
	 * There is no `gone`: this machine cannot see that one's processes, and "cannot tell" is not a
	 * death — the same rule the roster applies to a foreign session's pid.
	 */
	state: "live" | "quiet";
}

/** One recipient of a waiting message, and what the bus says about it. */
export interface ViewRecipient extends WaitingRecipient {
	/** `absent` when the roster holds no record by this id; absent when this repository has no bus to ask. */
	state?: SessionPresence;
}

/** One message the pane draws, with each recipient's state resolved and what it owes said plainly. */
export interface ViewWaiting extends Omit<WaitingPage["messages"][number], "to"> {
	to: ViewRecipient[];
	owed: MailDebt;
}

/**
 * What a message owes the person reading the pane — or `read`, which is the absence of a debt.
 *
 * `nobody` is a debt of its own: mail every reader has left is no longer anyone's to answer, so the
 * row is a clearing job. `read` is not a debt at all and the pane drops it, but the value stays
 * distinct so a test can ask why a row went.
 */
export type MailDebt = "answer" | "start" | "nobody" | "read";

/**
 * The most debts one page draws: past six, a pane is a backlog with its own card.
 *
 * The bus has no cap — it keeps every message until its TTL — so the number lives here, with the
 * surface that spends it, and the page says what its cap left out.
 */
export const WAITING_LIMIT = 6;

/** The debts the page draws, oldest first, and what the cap left out. */
export interface ViewWaitingPage {
	messages: ViewWaiting[];
	dropped: number;
	/** Message files the queue cannot draw, because this build cannot parse them. */
	refused?: readonly string[];
}

/**
 * One card as the page meets it: the stored card, plus the two answers it would
 * otherwise compute for itself.
 *
 * Both are derived from the board, not stored on the card, so a client that did the
 * same work would be a second copy of a rule — and the copies drift, which is how the
 * page came to disagree with the tool about what a card waits for.
 */
export interface ViewCard extends Card {
	/** The priority it acts on: a card that never set one is ordinary. */
	priority: Priority;
	/**
	 * The unfinished cards it waits for, as `#2 (execute) Patch the gateway`; absent when
	 * nothing blocks it.
	 *
	 * `undefined` is the whole fact — a waiting card is one with a `waits` — because a
	 * boolean beside it would be one more thing that can disagree with the string.
	 */
	waits?: string;
	/**
	 * The dependencies it has met, as `#2, #3`; absent unless it is a pool card with no shelf and no
	 * offer, whose every dependency is finished. The mirror of `waits`, decided here so a fragment
	 * draws a field rather than knowing what a shelf is.
	 */
	ready?: string;
	/**
	 * The unfinished cards waiting on it, as `#9 (backlog) Ship the picker`; absent when none
	 * do.
	 *
	 * The other side of `waits`: what leaving this card undone holds up. Derived here
	 * rather than in the page's script for the same reason, and filtered to the unfinished
	 * for the same reason a finished blocker does not count.
	 */
	dependents?: string;
	/**
	 * When the card entered the lane it is in now, or absent when its history does not say.
	 *
	 * A timestamp rather than a phrase: the page already formats ages, and a wording
	 * decided here would be a second copy of that rule. Absent is the honest answer for a
	 * card written before the log existed, so the page draws no age rather than guessing
	 * one from `updatedAt`, which moves on every write.
	 */
	since?: number;
	/**
	 * The plan it recorded is no longer in the plan store.
	 *
	 * Derived by the server, which is the only side that can stat: the reason body is spliced into
	 * the browser and cannot read a file. Absent is the ordinary answer — a card with no plan, a
	 * card whose plan is there, and a card in a lane no gate asks the question from.
	 */
	planGone?: true;
}

/**
 * One lane, as the page draws it: the name, the words, the colour, the limit, and the cards.
 *
 * The page holds no lane table of its own — it renders this — so a lane's label, its empty
 * word, and its head's `n/limit` cannot read one way here and another in the transcript.
 */
export interface ViewLane {
	key: Lane;
	/** The word a head, a row, and a sentence print. */
	label: string;
	/** What the tray says when it holds nothing. */
	empty: string;
	/** The colour role the lane's dot and its card faces take. */
	role: LaneRole;
	/** The WIP limit this lane is held to, for the heads that show `n/limit`; absent when it is not pulled. */
	limit?: number;
	count: number;
	cards: ViewCard[];
}

/** Everything the page is allowed to know. */
export interface BoardView {
	lanes: ViewLane[];
	/** Every card on the board: the sum of the lanes, said once so a head need not add them up. */
	total: number;
	round: RoundSummary<ViewCard>;
	/**
	 * The sessions on this repository's bus, or absent when there is no bus here.
	 *
	 * Absent is not empty: a page with no roster cannot say who is around, while an
	 * empty one can say nobody is — and the tab draws those two answers differently.
	 */
	teammates?: ViewTeammate[];
	/** The machines on the bus that are not this one; absent when the bus has recorded none. */
	machines?: ViewMachine[];
	/**
	 * The board's seat: who holds it, how long it has been free, and the hand it grants.
	 *
	 * Always present, because a page needs the authority whether or not anybody has taken the seat —
	 * and `holder` absent is the ordinary answer rather than a missing fact: the lease lapses ten
	 * minutes after its holder stops renewing.
	 */
	seat: ViewSeat;
	/**
	 * Mail nobody has read, oldest first, at most the reader's cap — and the count of what
	 * that cap left out, so a deep queue does not draw like a quiet one.
	 *
	 * Never consumed: `session-bus` owns the inbox, and a page that deleted what it drew
	 * would eat the mail it was describing.
	 */
	waiting: ViewWaitingPage;
	/** What the board's cards have to say has happened lately, and how much is beyond the cap. */
	activity: ActivityFeed;
	/** Bytes the store occupies, so a board that is never pruned says so. */
	bytes: number;
	/**
	 * Card files the reader refused, so the footer can say the board is not empty.
	 *
	 * An empty list is the ordinary answer and draws nothing; anything in it is the one fact
	 * that separates "no work here" from "this build cannot read your work" — and the file
	 * names and reasons are what let a reader open the file, so the page carries them whole.
	 */
	skipped: readonly Skip[];
	/**
	 * Changes when a card's revision, a teammate's state, or its mail does — and when the
	 * rollup's clock pushes a card into `untouched`.
	 *
	 * A membership that time alone decides has to be in here, or the ticker compares two
	 * equal signatures and the tab never hears that a card went quiet.
	 */
	sig: string;
	/** The root's last segment, e.g. `my-pi-agent`: what the tab and the footer lead with. */
	repo: string;
	/** The repository root, absolute, so the footer can put the whole path on hover. */
	root: string;
	/** The store's directory, shortened. */
	where: string;
	/**
	 * The home directory a displayed path is shortened against, so the page can say `~/…` where
	 * the transcript does.
	 *
	 * Handed down rather than read in the browser, which has no `homedir`.
	 */
	home: string;
}

/** One rollup group on the wire: the label, the session id it keys on, and the ids of its cards. */
export interface WireRoundGroup {
	/** The session's id, absent only for an owner a card recorded before ids existed (#925). */
	id?: string;
	label: string;
	cards: string[];
	done: string[];
}

/** The rollup as the browser receives it: every group a list of card ids, never a card twice. */
export interface WireRound {
	owners: WireRoundGroup[];
	ready: string[];
	unassigned: string[];
	shelved: string[];
	unplanned: string[];
	unapproved: string[];
	unreviewed: string[];
	blocked: string[];
	untold: string[];
	requested: string[];
	untouched: string[];
	done: string[];
	archivable: string[];
}

/**
 * The frame as it goes on the wire: the same view, with the rollup's cards named by id.
 *
 * Every card is in exactly one lane, so the rollup was the same record sent up to four times — 5.3 MB
 * of a 5.3 MB frame on a 267-card board — and the browser expands these ids against lanes it already
 * has. Nothing else moves, `sig` included: it is the one `buildView` computed.
 */
export type BoardWire = Omit<BoardView, "round"> & { round: WireRound };

/** What the server read before building one snapshot. */
export interface ViewInput {
	cards: readonly Card[];
	now: number;
	bytes: number;
	/** Card files the reader refused; absent reads as none, which is the ordinary board. */
	skipped?: readonly Skip[];
	where: string;
	/** The repository's name, from `BoardStore.name()`. */
	repo: string;
	/** The repository root, from `BoardStore.root()`. */
	root: string;
	/** The home a displayed path is shortened against; absent reads as this machine's home. */
	home?: string;
	/**
	 * The bus's records, when the page could read them at all, each with the team's word for it.
	 *
	 * A name is supplied rather than derived here because a slot is a file (`standings/`), and this
	 * module builds a frame from the facts it is handed: a caller that cannot read one leaves it out,
	 * which draws the address exactly as this page drew every row before the slot existed.
	 */
	roster?: readonly TeammateRow[];
	/**
	 * This machine's host id, from `presence/host.json`; absent when no session here has made one.
	 *
	 * It is what tells a teammate's machine from this one, and which `hosts/` rows are worth
	 * drawing: the rows of this machine are the sessions the column already lists.
	 */
	host?: string;
	/** The machines the bus has recorded, from `hosts/`; absent reads as none. */
	hosts?: readonly HostRecord[];
	/**
	 * Mail waiting on this repository's bus, read without consuming it.
	 *
	 * Read by the caller because the bus directory is the caller's fact; absent reads as
	 * nothing waiting, which is what a machine with no bus has.
	 */
	waiting?: WaitingPage;
	/**
	 * The id of the session holding the board's seat, from its lease; absent when nobody holds it.
	 *
	 * The Team tab pins that row and marks it `lead`. An id rather than a name because a lease records
	 * an identity: a rename moves the mark with no write, and nobody wearing a name can claim it.
	 */
	seat?: string;
	/**
	 * When the lease ran out, for a page that draws a vacant seat.
	 *
	 * Supplied by the read that saw the record, because only that read knows the lease's own end: a
	 * frame is built from facts, and a clock this module kept would be a second one.
	 */
	seatLapsedAt?: number;
	/** The hand `board.authority` grants; absent reads the default, which is the keyboard. */
	authority?: BoardAuthority;
	/**
	 * The cards whose recorded plan is gone, from `artifact.ts`'s one stat.
	 *
	 * Supplied rather than computed here: resolving a plan path is the plan store's rule, and this
	 * module builds a frame from facts. Absent reads as none, which is the ordinary board.
	 */
	gonePlans?: ReadonlySet<string>;
	/** The board's WIP limits, so a head can say `n/limit`; absent reads as the defaults. */
	limits?: WipLimits;
}

/** Build the page's snapshot. */
export function buildView(input: ViewInput): BoardView {
	// One index for the whole snapshot: a card's lane and its blockers are read from the
	// same board, so a dependency and its dependent cannot be told two different stories.
	const index = indexOf(input.cards);
	// The reverse edges, in the same one pass: every card below asks what waits on it, and a
	// scan of the board per card is what this snapshot used to cost.
	const dependents = dependentIndexOf(input.cards);
	const gone = input.gonePlans ?? new Set<string>();
	// The name a reader sees is the one the bus holds now: a card records the label its write
	// knew, and a rename moves the record rather than the card. Resolved here, before anything
	// groups or joins by it, so the lanes, the rollup, and the roster tell one story.
	const named = input.cards.map((card) => withLiveOwner(card, input.roster));
	// One mapped list feeds both halves of the snapshot: the rollup's groups carry the same
	// card the lane does, so a client reading `round.unassigned` is not handed a card
	// missing the facts every other card has.
	const cards = named.map((card) => viewCardOf(card, index, dependents, gone.has(card.id)));
	const limits = input.limits ?? DEFAULT_WIP;
	const lanes = LANES.map((key) => {
		const words = LANE_WORDS[key];
		const inLane = cards.filter((card) => card.lane === key);
		const limit = limitOf(key, limits);
		return {
			key,
			label: words.label,
			empty: words.empty,
			role: words.role,
			...(limit === undefined ? {} : { limit }),
			count: inLane.length,
			cards: inLane,
		};
	});
	const machines = machinesOf(input.hosts, input.host, input.now);
	// The seat as one fact: a page that may draw a vacant seat, and every row that owes a signature,
	// read it here rather than from a per-row mark a lapsed lease leaves nowhere to put.
	const seat: ViewSeat = {
		...(input.seat === undefined ? {} : { holder: input.seat }),
		...(input.seatLapsedAt === undefined ? {} : { lapsedAt: input.seatLapsedAt }),
		authority: input.authority ?? DEFAULT_AUTHORITY,
	};
	const teammates =
		input.roster === undefined
			? undefined
			: teammatesOf(input.roster, input.seat, input.now, machineNames(input.hosts));
	// A debt is decided once, here: the ledger cannot see a record's state and the page cannot see the
	// cards, while this is the one pass holding both. The states a row wears come from the same roster
	// the agent cards are drawn from, so a handoff to a dead session cannot look like one to a live
	// peer — resolved by the recipient's id, not its name, because an inbox outlives its record and the
	// name it was addressed by may since have been taken by a session the mail does not belong to.
	const since = new Map(input.cards.map((card) => [card.id, laneSince(card)]));
	const debts = (input.waiting?.messages ?? []).flatMap((message) => {
		const to = message.to.map((recipient) => {
			const state = presenceOf(input.roster, recipient, input.now);
			return state === undefined ? recipient : { ...recipient, state };
		});
		const owed = owedOf(message, to, since, input.waiting?.replies);
		return owed === "read" ? [] : [{ ...message, to, owed }];
	});
	const drawn = debts.slice(0, WAITING_LIMIT);
	const dropped = debts.length - drawn.length;
	const refused = input.waiting?.refused ?? [];
	// Before the signature, because one of its facts is the rollup's: `untouched` is the one
	// membership the clock decides, and a frame that is never pushed leaves the queue short.
	const built = buildRound(cards, input.now);
	// The one place absence is decided: the ledger holds no records and a painter holds no roster, so
	// the fact rides the group and every surface reads it rather than walking the roster again.
	const round = {
		...built,
		owners: built.owners.map((group) =>
			group.cards.length === 0 && noRecordOf(group, input.roster) ? { ...group, absent: true as const } : group,
		),
	};
	return {
		lanes,
		total: cards.length,
		round,
		...(teammates === undefined ? {} : { teammates }),
		...(machines.length === 0 ? {} : { machines }),
		seat,
		waiting: {
			messages: drawn,
			dropped,
			...(refused.length === 0 ? {} : { refused }),
		},
		activity: activityOf(cards),
		bytes: input.bytes,
		skipped: input.skipped ?? [],
		// The roster enters the signature at its coarse facts only: a heartbeat every ten
		// seconds is not news, while a join, a quiet and a letter are. A file that became
		// readable, or unreadable, is news too, and so is a *different* file becoming
		// unreadable: the footer names them, so the signature carries the names and reasons
		// rather than a count that a swap would leave unchanged.
		sig:
			signatureOf(input.cards) +
			rosterSignature(teammates) +
			// A message landing, or one being read, moves no card: the queue is the tab's other half
			// and has to be able to push a frame of its own. The ids carry the order; the recipients ride
			// along because a broadcast that reaches one more mailbox keeps every id and draws one name more.
			`|waiting:${drawn
				.map((message) => `${message.id}/${message.owed}@${message.to.map((recipient) => recipient.id).join("+")}`)
				.join(",")}/${String(dropped)}${refusedSuffix(refused)}` +
			`|skipped:${(input.skipped ?? []).map((entry) => `${entry.file}:${entry.why}`).join(",")}` +
			`|untold:${round.untold.map((card) => card.id).join(",")}` +
			`|requested:${round.requested.map((card) => card.id).join(",")}` +
			`|untouched:${round.untouched.map((card) => card.id).join(",")}` +
			// A plan going away moves no revision, and the tab would keep a frame that reads it as there.
			`|gone:${[...gone].sort().join(",")}` +
			machinesSuffix(machines),
		repo: input.repo,
		root: input.root,
		where: input.where,
		// Always a string on the wire: the page cannot ask for a home, and a bundle that fell back
		// to `homedir` would throw in the browser.
		home: input.home ?? homedir(),
	};
}

/**
 * What one message owes the person reading the pane, or `read` when nothing is owed.
 *
 * `nobody` leads: mail every reader has left is no longer anyone's to answer, so the row is a
 * clearing job before it is a debt of content. Then the two kinds that assign work — an `ask` no
 * reply names, and a `handoff` whose card has not moved since it landed. Everything else was
 * delivered and read: it is news, and news is the Agents card's `N mail`, not a row here.
 *
 * A reply names an ask by the ask's own id or by the `key` its asker minted, so both are asked. A
 * handoff whose card the board no longer holds was archived, which is a card that finished.
 */
function owedOf(
	message: WaitingMail,
	to: readonly ViewRecipient[],
	since: ReadonlyMap<string, number | undefined>,
	replies: ReadonlySet<string> | undefined,
): MailDebt {
	// `nobody` needs a known answer for every recipient: a machine with no roster has recorded nobody,
	// which is a question rather than an absence, so its rows are judged by what they are instead.
	const answeredFor = to.every((recipient) => recipient.state !== undefined);
	const nobody =
		to.length > 0 && answeredFor && to.every((recipient) => recipient.state === "gone" || recipient.state === "absent");
	if (nobody) return "nobody";
	if (message.kind === "ask") return answered(message, replies) ? "read" : "answer";
	if (message.kind === "handoff") {
		const moved = message.about === undefined ? undefined : since.get(message.about);
		return moved !== undefined && moved > message.at ? "read" : "start";
	}
	return "read";
}

/**
 * The view as the page receives it: the rollup's groups named by card id rather than repeated.
 *
 * The lanes are the card set — {@link buildView} puts every card in exactly one of them — so a rollup
 * carrying the card objects again is the same record sent up to four times; the browser expands these
 * ids against the lanes it already has.
 */
export function boardWire(view: BoardView): BoardWire {
	const ids = (cards: readonly Card[]): string[] => cards.map((card) => card.id);
	return {
		...view,
		round: {
			owners: view.round.owners.map((group) => ({
				...(group.id === undefined ? {} : { id: group.id }),
				label: group.label,
				...(group.absent === undefined ? {} : { absent: group.absent }),
				cards: ids(group.cards),
				done: ids(group.done),
			})),
			ready: ids(view.round.ready),
			unassigned: ids(view.round.unassigned),
			shelved: ids(view.round.shelved),
			unplanned: ids(view.round.unplanned),
			unapproved: ids(view.round.unapproved),
			unreviewed: ids(view.round.unreviewed),
			requested: ids(view.round.requested),
			blocked: ids(view.round.blocked),
			untold: ids(view.round.untold),
			untouched: ids(view.round.untouched),
			done: ids(view.round.done),
			archivable: ids(view.round.archivable),
		},
	};
}

/**
 * One card for the page: what it carries, plus what it acts on.
 *
 * The card is copied rather than annotated — the caller's cards are the store's, and a
 * derived field written onto one would outlive the read that made it.
 */
function viewCardOf(
	card: Card,
	index: ReadonlyMap<string, Card>,
	dependents: DependentIndex,
	planGone: boolean,
): ViewCard {
	// The page draws these two as its own lines, and a reader has to know *which* card: the
	// lane alone is a state, and the title is the card. The transcript asks for no titles —
	// a refusal is a row, and the sentence is the point there.
	const waits = lanesText(blockersOf(card, index), { titles: true });
	const holding = lanesText(openDependentsIn(dependents, card.id), { titles: true });
	// A shelf and an offer are decisions the card is under, and a takeable card outranks
	// neither: the pool's precedence is settled here, not in a fragment.
	const ready =
		card.lane === "backlog" && card.waiting === undefined && card.offeredAt === undefined
			? readiedBy(card, index)
			: undefined;
	const since = laneSince(card);
	return {
		...card,
		priority: priorityOf(card),
		...(waits === "" ? {} : { waits }),
		...(ready === undefined ? {} : { ready }),
		...(holding === "" ? {} : { dependents: holding }),
		...(since === undefined ? {} : { since }),
		...(planGone ? { planGone: true as const } : {}),
	};
}

/** The name each machine goes by, for the chip a foreign teammate wears. */
function machineNames(hosts: readonly HostRecord[] | undefined): ReadonlyMap<string, string> {
	return new Map((hosts ?? []).map((host) => [host.host, host.name]));
}

/**
 * The machines on this bus that are not this one.
 *
 * A machine row outlives the sessions on it — that is why it is drawn at all — so it is the
 * `hosts/` entry, not a session's record: a peer asleep for an hour with every record pruned still
 * says how long ago it was here. This machine's own row is left out, because its sessions are the
 * column itself.
 */
function machinesOf(hosts: readonly HostRecord[] | undefined, host: string | undefined, now: number): ViewMachine[] {
	return (hosts ?? [])
		.filter((entry) => entry.host !== host)
		.map((entry) => ({
			name: entry.name,
			seen: entry.lastSeen,
			state: now - entry.lastSeen <= SESSION_TTL_MS ? ("live" as const) : ("quiet" as const),
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** The machines' term in the signature, or nothing: a bus with one machine signs what it signed before. */
function machinesSuffix(machines: readonly ViewMachine[]): string {
	return machines.length === 0
		? ""
		: `|machines:${machines.map((machine) => `${machine.name}:${machine.state}`).join(",")}`;
}

/**
 * `/board` — the page's one entry point, and the person's pen for the two gates.
 *
 * `team` opens the page on the Team tab, `status` prints one line, `stop` closes the page and moves
 * no grant, `approve <id>` / `review <id>` sign what a session presented, `delegate <id> [15m]` lends
 * one session the pen, and `archive` folds finished cards away. The signs are the keyboard's: a `/`
 * word is a keystroke, which is the one fact this host can read as attendance, so the label the
 * session carries is what the record *keeps* and never what admits a sign. The sweep alone still
 * reads the lead (`leadDoor`), because folding finished cards away is a role rather than a judgement.
 * Everything else opens the page. One row per word (`BOARD_WORDS`) carries its spelling, its sign and
 * its flags, so the help, the completer and the parser cannot spell the vocabulary differently; the
 * lifecycle is `page.ts`'s, so the idle grace and `session_shutdown` close this same server.
 */

import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ArtifactProof } from "../../lib/workflow/artifact.ts";
import { type Card } from "../../lib/board/card.ts";
import { cardRef, normalizeCardId } from "../../lib/board/card.ts";
import type { Lead } from "../../lib/board/contract.ts";
import { isLead, personActor, type SignKind, signMark } from "../../lib/board/sign.ts";
import { CardOp } from "../../lib/workflow/rules.ts";
import type { Actor } from "../../lib/board/contract.ts";
import { landedClause, ranClause } from "../../lib/workflow/round-text.ts";
import { plural } from "../../lib/format.ts";
import { actorOf, type BoardSession } from "../../lib/workflow/session.ts";
import type { BoardStore, MutateResult } from "../../lib/workflow/door.ts";
import type { VerifyRun } from "../../lib/workflow/verify.ts";
import { messageOf } from "../../lib/errors.ts";
import { createDeliver, type Deliver } from "../../lib/session/client.ts";
import { boardTeamClause } from "./join.ts";
import type { BoardPage, BoardPageStatus, StaleDrop } from "./page.ts";
import type { LeaveAnswer } from "./runtime.ts";

/** The command's name, which is also the word a user types. */
export const BOARD_COMMAND = "board";

/** The lead mode's own door, beside the page's: one command each, so neither word grows a dialect. */
export const LEAD_COMMAND = "lead";

/** One flag a word accepts: its spelling, what it takes, and what a missing value says. */
export interface BoardFlag {
	/** The flag itself, lowercased: what the parser folds a typed flag to. */
	name: string;
	/** Whether it takes the next word, or owns the rest of the line. */
	arg: "value" | "rest";
	/** The value as the usage line spells it, and as the sentence refusing an empty one says it. */
	slot: string;
	needs: string;
}

/** One word `/board` accepts: how a user writes it, what may follow it, and what it does. */
export interface BoardWord {
	/** The word itself, lowercased: what the handler parses and the completer offers. */
	word: string;
	/** The sign, on the two words that write one. */
	sign?: SignKind;
	/** Whether the word names a card; a sign's row need not say so, because its sign implies it. */
	card?: true;
	/** The flags it accepts; absent when it takes none, which refuses every flag by name. */
	flags?: readonly BoardFlag[];
	/** What the word does, given its row and the words that row's grammar read. */
	run: Runner;
}

/** The flags this build has, each written once: `--older-than <age>`, `--override <why>`. */
const AGE_FLAG: BoardFlag = { name: "--older-than", arg: "value", slot: "<age>", needs: "an age — 30d, 12h, 90m" };
const OVERRIDE_FLAG: BoardFlag = { name: "--override", arg: "rest", slot: "<why>", needs: "the one line saying why" };

/** A line's words, once its row has read them: the card, the flags, and what nothing claimed. */
export interface WordParse {
	/** The card a sign names, folded to lowercase; absent when the line names none. */
	card?: string;
	/** The row's flags, by name, each with the value it was given. */
	flags: ReadonlyMap<string, string>;
	/** Words nothing claimed: a stray token, or a card on a word that takes none. */
	extra: readonly string[];
}

/**
 * Read a word's tail against its row: the card, the flags, and what nothing claimed. One pass, because
 * a flag's value is the word after it and `--override` owns the rest of the line. A flag the row does
 * not declare is refused by name rather than read as a card or silently dropped, which is what a
 * hand-counted scan does to `/board review 4 --rote x`.
 */
function parseWords(
	row: BoardWord,
	words: readonly string[],
): { ok: true; parsed: WordParse } | { ok: false; error: string } {
	const flags = new Map<string, string>();
	const extra: string[] = [];
	let card: string | undefined;
	for (let at = 0; at < words.length; at += 1) {
		const token = words[at] ?? "";
		const name = token.toLowerCase();
		if (!name.startsWith("--")) {
			// The card is the first bare word on a sign; any other bare word is one nothing takes.
			if (takesCard(row) && card === undefined) card = name;
			else extra.push(token);
			continue;
		}
		const flag = row.flags?.find((entry) => entry.name === name);
		if (flag === undefined) return { ok: false, error: refuseFlag(row, name) };
		const value = flag.arg === "rest" ? words.slice(at + 1).join(" ") : words[at + 1];
		if (value === undefined || value === "" || value.startsWith("--")) {
			return { ok: false, error: `${row.word} ${name} needs ${flag.needs}` };
		}
		flags.set(name, value);
		if (flag.arg === "rest") break;
		at += 1;
	}
	return { ok: true, parsed: { ...(card === undefined ? {} : { card }), flags, extra } };
}

/** The refusal a flag the word does not declare gets: the flags it does have, or the word's usage. */
function refuseFlag(row: BoardWord, name: string): string {
	const flags = row.flags ?? [];
	if (flags.length === 0) return `${row.word} takes no ${name} — it takes none: ${usageOf(row)}`;
	return `${row.word} takes no ${name} — try ${flags.map(writtenOf).join(", ")}`;
}

/** The whole line refusing words the row does not take — where the parser's errors are fragments. */
function extraRefusal(row: BoardWord): string {
	return `board: ${row.word} takes ${takesCard(row) ? "one card" : "no words"} — try ${usageOf(row)}`;
}

/** Whether a row names a card: the two signs do by their sign, and `delegate` says so outright. */
function takesCard(row: BoardWord): boolean {
	return row.sign !== undefined || row.card === true;
}

function writtenOf(flag: BoardFlag): string {
	return `${flag.name} ${flag.slot}`;
}

function cardSlotOf(row: BoardWord): string {
	return takesCard(row) ? " <id>" : "";
}

function spelledOf(row: BoardWord): string {
	const flags = (row.flags ?? []).map(writtenOf).join(" ");
	return `${row.word}${cardSlotOf(row)}${flags === "" ? "" : ` ${flags}`}`;
}

function usageOf(row: BoardWord): string {
	return `/board ${spelledOf(row)}`;
}

/**
 * The usage line the description carries: every word with its flags, the one surface with room for
 * them. The mistype warning answers a different question, so `wordHelp` keeps the short form.
 */
function usageLine(): string {
	return `/board [${BOARD_WORDS.map(spelledOf).join(" | ")}]`;
}

/** The words a mistyped word is corrected with: the word and its card slot, never its flags. */
function wordHelp(): string {
	return BOARD_WORDS.map((row) => `/board ${row.word}${cardSlotOf(row)}`).join(", ");
}

/** A line for the person, and the tone it is shown in: a failure is not the same news as a sign. */
export type Line = { text: string; tone: "info" | "warning" | "error" };

/** Tell the person one line, in the tone it is news in. */
function say(ctx: ExtensionCommandContext, line: Line): void {
	ctx.ui.notify(line.text, line.tone);
}

/**
 * The seat's door, as `/lead` needs it: the one question the toggle asks, its two directions, and what
 * giving it back answered. All of them live in `index.ts`, where the runtime is loaded on first use —
 * the command stays words.
 */
export interface LeadDoor {
	/** Whether this session holds the seat, asked after the reconcile that decides it. */
	held(ctx: ExtensionContext): Promise<boolean>;
	/** Enter, displacing a live holder when `steal`: the line to show, or the sentence that refused. */
	enter(ctx: ExtensionCommandContext, options: { steal: boolean }): Promise<string>;
	/**
	 * Give it back: the blockers that refuse it with the seat untouched, or the leave's facts. The team
	 * goes with the seat, and the slot is the leave's to drop.
	 */
	leave(ctx: ExtensionCommandContext): Promise<LeaveAnswer>;
}

/** Everything a word acts on: the page, the session behind it, and the doors the caller handed in. */
export interface Door {
	pi: ExtensionAPI;
	session: BoardSession;
	page: BoardPage;
	notify?: Deliver;
	verify?: VerifyRun;
}

/** What one word does, given its row and the words that row's grammar read. */
type Runner = (door: Door, ctx: ExtensionCommandContext, row: BoardWord, parsed: WordParse) => Promise<void>;

const runNext: Runner = async (door, ctx, _row, parsed) => {
	// The boundary is this session's own: what it still holds is the one fact that decides whether
	// a fresh transcript is a start or an escape. A `blocked` card is parked by somebody else's
	// decision, so it does not hold the door — and can say so on the next session's own line.
	if (parsed.extra.length > 0) return say(ctx, { text: NEXT_TAKES_NO_CARD, tone: "warning" });
	const refusal = nextRefusal(await heldOrFailure(door.session, ctx));
	if (refusal !== undefined) return say(ctx, { text: refusal, tone: "warning" });
	// A replacement mid-stream is the one call whose order the host documents: waiting first is
	// what `rewind` does before it replaces a view, and a command is the door this is safe at.
	if (!ctx.isIdle()) await ctx.waitForIdle();
	const { cancelled } = await ctx.newSession();
	if (cancelled) say(ctx, { text: NEXT_CANCELLED, tone: "warning" });
};

const runArchive: Runner = async (door, ctx, row, parsed) => {
	// The lead's door to the sweep the tool already had: one rule for both, so the count the
	// rollup prints and the cards this moves cannot be two sets. The flag is read before the
	// store is even opened, because a spec a person mistyped must not reach a sweep that would
	// take every finished card.
	if (parsed.extra.length > 0) {
		return say(ctx, {
			text: `board: archive takes ${writtenOf(AGE_FLAG)} and nothing else. Nothing was swept.`,
			tone: "warning",
		});
	}
	const { boundOf, sweepFinished, sweepText } = await import("../../lib/workflow/archive.ts");
	const read = boundOf(parsed.flags.get(AGE_FLAG.name));
	if (!read.ok) return say(ctx, { text: `board: ${read.error}`, tone: "warning" });
	// The sweep writes as the session that asked for it, by the same rule the two signs follow:
	// the lead's own label, or the person's own where the board names no lead to write as.
	const write = await leadWrite(door, ctx, row.word);
	if ("refused" in write) return say(ctx, { text: `board: ${write.refused}`, tone: "warning" });
	const swept = await sweepFinished(write.store, write.actor, door.session.now(), undefined, read.bound);
	say(ctx, { text: `board: ${sweepText(swept)}`, tone: swept.failed.length > 0 ? "warning" : "info" });
};

/** The one door the two signs share: a factory, so `signLine` is handed a `SignKind` and not a row. */
function runSign(sign: SignKind): Runner {
	return async (door, ctx, _row, parsed) => {
		say(ctx, await signLine(door, ctx, sign, parsed));
	};
}

const runDelegate: Runner = async (door, ctx, _row, parsed) => {
	// One word's grammar, loaded by the word: a board that never delegates pays nothing for a module it
	// would not use, and the entry's registration graph stays where it is.
	const { delegateLine } = await import("./delegate.ts");
	say(ctx, await delegateLine(door, ctx, parsed));
};

const runStatus: Runner = async (door, ctx, row, parsed) => {
	if (parsed.extra.length > 0) return say(ctx, { text: extraRefusal(row), tone: "warning" });
	// One read for the whole line: the clause answers which team this session is on, or the door it is
	// sent to, and the page's own status says the rest.
	const clause = await boardTeamClause({ session: door.session, ctx, pi: door.pi });
	say(ctx, { text: statusLine(await door.page.status(), clause), tone: "info" });
};

const runStop: Runner = async (door, ctx, row, parsed) => {
	if (parsed.extra.length > 0) return say(ctx, { text: extraRefusal(row), tone: "warning" });
	// The page's own door and nothing else: the seat is `/lead`'s, so closing the page changes no grant
	// and stands nothing down. A note nobody answers is not a page to leave for the next session to trip
	// over, so it is dropped here and the line says whose it was.
	const status = await door.page.status();
	if (status.stale === true) {
		const dropped = await door.page.dropStale(ctx);
		return say(ctx, { text: dropLine(dropped, status), tone: "info" });
	}
	// A page another session serves is that session's to stop, and saying whose it is is the answer.
	if (status.attached === true) {
		return say(ctx, {
			text: `board: nothing to stop here — ${status.seat} serves this repository on :${status.port}`,
			tone: "info",
		});
	}
	say(ctx, { text: (await door.page.stop()) ? "board: stopped" : "board: not running", tone: "info" });
};

const runTeam: Runner = async (door, ctx, row, parsed) => {
	if (parsed.extra.length > 0) return say(ctx, { text: extraRefusal(row), tone: "warning" });
	await openPage(door, ctx, "team");
};

/**
 * The words the command accepts, in the order a user is likely to want them: the two card verbs, the
 * two signatures, then the page's own. One table, four surfaces — the description, the mistyped-word
 * line, the completer and the parser — so a word is added once. A row's card slot is its `sign`.
 */
export const BOARD_WORDS: readonly BoardWord[] = [
	{ word: "next", run: runNext },
	{ word: "archive", flags: [AGE_FLAG], run: runArchive },
	{ word: "approve", sign: "approve", run: runSign("approve") },
	{ word: "review", sign: "review", flags: [OVERRIDE_FLAG], run: runSign("review") },
	{ word: "delegate", card: true, run: runDelegate },
	{ word: "status", run: runStatus },
	{ word: "stop", run: runStop },
	{ word: "team", run: runTeam },
];

export function registerCommands(
	pi: ExtensionAPI,
	session: BoardSession,
	page: BoardPage,
	deps: { notify?: Deliver; verify?: VerifyRun } = {},
): void {
	const door: Door = {
		pi,
		session,
		page,
		notify: deps.notify,
		verify: deps.verify,
	};
	pi.registerCommand(BOARD_COMMAND, {
		description: `Open the shared board in a local browser, sign its two gates as the lead, or fold the finished cards away: ${usageLine()}`,
		getArgumentCompletions: (prefix: string) => {
			// Lowercased, because that is what the handler parses: `/board ST 4` signs, so `/board ST`
			// has to complete.
			const text = prefix.trimStart().toLowerCase();
			if (text.includes(" ")) return null;
			const items = BOARD_WORDS.filter((entry) => entry.word.startsWith(text)).map((entry) => entry.word);
			return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			// The word is folded so `/board ST 4` signs; everything after it is kept as typed, because
			// the one reason a sign can carry is the person's own sentence and not a lowercased one.
			const [first = "", ...rest] = args.trim().split(/\s+/);
			const word = first.toLowerCase();
			const row = BOARD_WORDS.find((entry) => entry.word === word);
			if (row === undefined) {
				if (word === "") return openPage(door, ctx, "board");
				const text = `board: "${word}" is not a word this command knows — try ${wordHelp()}`;
				return say(ctx, { text, tone: "warning" });
			}
			const read = parseWords(row, rest);
			if (!read.ok) return say(ctx, { text: `board: ${read.error}`, tone: "warning" });
			return row.run(door, ctx, row, read.parsed);
		},
	});
}

/**
 * The page's own door: serve it, or watch somebody else's, and say which on one line.
 *
 * The page is a view. Opening it claims nothing, renames nothing and seats nobody: the seat is a record
 * `/lead` writes, so a session that opens the board stays exactly the session it was.
 */
async function openPage(door: Door, ctx: ExtensionCommandContext, view: "board" | "team"): Promise<void> {
	const started = await door.page.start(ctx, view);
	// A failed start has already said why.
	if (started.kind === "failed") return;
	// The address is on the line because the browser is not the only way in: a machine with no default
	// browser prints it here, and a tab closed by mistake is one command from being opened again. The
	// team clause rides the same line: a session on no team is told where the door is rather than
	// carried through it, which is what #1053 took off this door.
	const clause = await boardTeamClause({ session: door.session, ctx, pi: door.pi });
	say(ctx, {
		text:
			started.kind === "attached"
				? `board: ${started.seat} is serving this repository on :${started.port} — viewing · open ${started.url}${clause}`
				: `board: ${started.seat} serving ${started.repo} on :${started.port} · open ${started.url}${clause}`,
		tone: "info",
	});
}

/**
 * Sign one of the card's two gates as the lead whose session typed the line.
 *
 * The write is the same `mutate` the tool uses, so the rules are the state machine's: an
 * `approve` outside `plan`, a `review` outside `execute`, an unknown id, a card already signed and
 * a card the signer holds are each refused with the sentence the tool would give. What this door
 * adds is the session, the one identity a keyboard has: the gate refuses a line typed where the
 * lead is not, and the sign is written as that session, so the card carries its name. A board
 * naming no lead writes as the person instead — the id no session can have — because it has no
 * lead to write as. The message that follows is the tool's too: a command cannot call a tool, so
 * `announce` sends by the request the bus answers.
 */
async function signLine(door: Door, ctx: ExtensionCommandContext, sign: SignKind, parsed: WordParse): Promise<Line> {
	const override = parsed.flags.get(OVERRIDE_FLAG.name);
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: `board: ${sign} needs a card id — try /board ${sign} 4`, tone: "info" };
	// The store is a repository read and a file write, and a command has nowhere else to report
	// what they throw: without this the person sees a raw command error instead of a line.
	let result: MutateResult;
	let store: BoardStore;
	let lead: string;
	// The pen is the person's and nobody else's: a `/` word is a keystroke, which is the one fact this
	// system can read as attendance. The label the board names is what the sign *records*, never what
	// admits one, so a session typing this line signs as the person it cannot be.
	const actor = personActor();
	try {
		// The gate is the record's, and it is asked in the one order that costs nothing first: the store
		// names the lead, and the plan a sign covers is proved only for the word that covers one.
		store = await door.session.store(ctx.cwd);
		lead = store.config().lead;
		// An approval covers the plan the card names as well as its wording, so it is proved before
		// the write — the same proof the tool hands in, from the one module that reads it. A spot-check
		// needs none: the run is the presentation's, and the `done` move proves the plan then.
		const proof = sign === "approve" ? await import("../../lib/workflow/proof.ts") : undefined;
		const artifact = proof === undefined ? undefined : await proof.provedPlan(door.session, ctx.cwd, store, id);
		result = await store.mutate(id, signOp(sign, override, artifact), actor, door.session.now());
	} catch (error) {
		return { text: `board: ${sign} ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
	if (!result.ok) return { text: `board: ${result.error}`, tone: "info" };
	const done = sign === "approve" ? "approved" : "reviewed";
	// The close is a review's fact and never an approval's, so the word decides whether the card is
	// asked at all: a card in plan that carries a review — a hand-edited file, since no path writes
	// one — must not put its reason on the line an approval prints.
	const how = sign === "review" && result.card.review?.byInstruction !== undefined ? " · closed by instruction" : "";
	// What ran is the one fact a person at a keyboard cannot see in the card: the sign's own words,
	// in the one sentence the tool's card and the page's dialog print.
	const evidence = ranClause(result.card.review?.verified) + landedClause(result.card.landed);
	// The name the sign records: the lead's own, because that is the name a card file can give somebody
	// who has no session, and the person's own label only where the board names no lead to lend.
	const by = signMark(actor, lead).by;
	const text = result.changed
		? `board: ${cardRef(id)} ${done} by ${by}${how}${evidence}`
		: `board: ${cardRef(id)} is already ${done} by ${by}${how}${evidence}`;
	// The message is the tool's rule as well as its transport — `announce` on the result is what a
	// fresh stamp and an untold repeat both set, so this door re-sends a sign the owner never heard
	// exactly as the tool does. The sign's own signer may record it, which is why the actor the line
	// was written with is the one handed on: `announced` compares with `signedAs`.
	if (result.notice !== sign) return { text, tone: "info" };
	const { settleNotice } = await import("../../lib/workflow/notices.ts");
	// The message and the record are one body, shared with the tool's door, settled on the store this
	// line already opened: `announced` compares with the mark that sign carries.
	const settled = await settleNotice({
		store,
		card: result.card,
		kind: result.notice,
		lead,
		by,
		actor,
		ctx,
		deliver: door.notify ?? createDeliver(door.pi),
		at: door.session.now(),
		audience: { roster: () => door.session.roster(ctx.cwd), now: () => door.session.now() },
	});
	const clause = settled.line?.trim();
	return { text: clause === undefined ? text : `${text} · ${clause}`, tone: "info" };
}

/**
 * The operation one `/board` line makes: the word, the reason it may carry, and the plan it proved.
 *
 * No run rides a sign any more: the run is the one a session presented, and the person's word answers
 * that ask rather than starting a command of its own — `signRefusal` refuses a card nobody presented.
 */
function signOp(sign: SignKind, override: string | undefined, artifact: ArtifactProof | undefined): CardOp {
	if (sign === "review") return override === undefined ? { kind: "review" } : { kind: "review", override };
	return { kind: "approve", ...(artifact === undefined ? {} : { artifact }) };
}

/** Who a write is made as, on the store the gate allowed it on. */
interface LeadWrite {
	store: BoardStore;
	lead: Lead;
	actor: Actor;
}

/**
 * Open the store for a word that writes, and answer whether this session may: the store, the lead the
 * board names, and the actor a line typed here is written as. One body for the sweep and the two
 * signs, because the order is the rule — the label is read before a plan is read or a process started,
 * and a second copy of that order is how two doors come to gate differently.
 */
async function leadWrite(
	door: Door,
	ctx: ExtensionCommandContext,
	word: string,
): Promise<LeadWrite | { refused: string }> {
	const store = await door.session.store(ctx.cwd);
	const lead = store.config().lead;
	const me = actorOf(await door.session.who(ctx, ctx.cwd));
	const refused = leadDoor(word, me, lead);
	if (refused !== undefined) return { refused };
	return { store, lead, actor: lead === "" ? personActor() : me };
}

/**
 * Whether the session that typed the word may use the lead's door, or the line refusing it.
 *
 * The sweep is the one word left on this door: folding finished cards away is a role, while a
 * signature is a person's judgement and the keyboard is the only thing that can give one. A board that
 * names no lead has no door to check, which is why an unset lead passes. The sentence names the
 * session, the lead and the message that reaches it, because the way out is the lead's own keyboard
 * rather than another spelling of the same word here.
 */
function leadDoor(word: string, who: Pick<Actor, "label">, lead: Lead): string | undefined {
	if (lead === "" || isLead(who, lead)) return undefined;
	return `/board ${word} is the lead's: this session is ${who.label} and team.lead is ${lead} — ask ${lead} with \`session send\``;
}

/** One line for `/board status`, and `clause` is the team's word because a status answers with the page. */
export function statusLine(status: BoardPageStatus, clause = ""): string {
	if (status.running) {
		const watching = plural(status.watchers ?? 0, "tab");
		return `board: ${status.seat} serving ${status.repo} on :${status.port} · ${watching} watching · ${status.where}${clause}`;
	}
	if (status.stale === true) {
		return `board: watching ${status.seat} on :${status.port} — that note answers nobody; /board stop drops it${clause}`;
	}
	if (status.attached === true) {
		return `board: watching ${status.seat} on :${status.port} — nothing to stop here${clause}`;
	}
	// The team outlives the page: a session that claimed a card is on it with no page open, so
	// the line says which team this session is on whichever door put it there.
	return `board: not running — /board opens it${clause}`;
}

/**
 * What `/board stop` says after it went to drop a note nobody answers.
 *
 * Only a page the probe found is called "answering": the other two answers are this session
 * watching nothing now, and a note it could not clear is one that is not there — the sentence
 * a stale note survived was the one that named a page this call had just proved dead.
 */
export function dropLine(dropped: StaleDrop, status: BoardPageStatus): string {
	if (dropped === "live") return `board: nothing to stop here — ${status.seat} is answering on :${status.port}`;
	if (dropped === "dropped") return `board: dropped ${status.seat}'s note for :${status.port} — it answered nobody`;
	return `board: nothing to stop here — ${status.seat}'s note for :${status.port} is already gone`;
}

/** The one failure a replacement can report, because the replacement is the thing that says nothing. */
export const NEXT_CANCELLED = "board: the new session was cancelled — nothing was replaced";

/** What a card typed after `next` gets: the boundary is the session's, not the word's. */
export const NEXT_TAKES_NO_CARD =
	"board: /board next takes no card — the session it starts finds yours on its first turn";

/**
 * What a boundary has to answer: the cards this session still holds, or a read that failed. One of
 * the two, because nothing else is a reason to refuse a new session.
 */
export type NextAsk = { unreadable: true } | { held: readonly Card[] };

/**
 * Why `/board next` will not start a session yet, or `undefined` when the boundary is clear.
 *
 * The gate is this session's own work: a card in `plan` or `execute` is one the transcript was still
 * holding, and a new one would be leaving rather than finishing. `blocked` is not that — it waits on
 * a person's decision, and the next transcript's first line names it, so refusing there would trap a
 * session on the one thing it cannot do itself. A board that could not be read is a refusal too,
 * since the check is what proves nothing is open; the line names the door that skips the check.
 */
export function nextRefusal(ask: NextAsk): string | undefined {
	if ("unreadable" in ask) {
		return "board: /board next could not read the board just now — nothing is proved about your cards; /new starts a session anyway";
	}
	const open = ask.held.filter((card) => card.lane === "plan" || card.lane === "execute");
	const first = open[0];
	if (first === undefined) return undefined;
	const named = open.map((card) => `${cardRef(card.id)} in ${card.lane}`).join(", ");
	return open.length === 1
		? `board: ${named} is still yours — close it, or \`board release ${first.id}\` to start fresh`
		: `board: ${named} are still yours — close each, or \`board release <id>\` to start fresh`;
}

/** The cards this session holds, or the answer that says the board could not be read for them. */
async function heldOrFailure(session: BoardSession, ctx: ExtensionCommandContext): Promise<NextAsk> {
	const { heldCards } = await import("./context.ts");
	const held = await heldCards(session, ctx);
	return held === undefined ? { unreadable: true } : { held };
}

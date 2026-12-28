/**
 * `/board` — the surface: the board, the page, the pen, and this session's boundary.
 *
 * A bare `/board` prints the board — the text `card list` returns, run through the
 * dispatch that call uses — while `open` serves the page and `close` ends it; `sign <id>` writes the one
 * signature the card owes; `hold <id> --why` is a person's brake and `lift <id>` its release. Six words,
 * and the boundary that used to be a seventh is `/next`'s: replacing the session is the session's own act,
 * so it has a command rather than a word of this one. The
 * signs are the keyboard's: a `/` word is a keystroke, which is the one fact this host can read as
 * attendance, so the label a session carries is what the record *keeps* and never what admits a sign.
 * Everything else a session does to a card is `card`'s, so none of it has a second door here —
 * no sweep, no lane, no contract, and nothing on this surface reads the seat. A word that belongs to one
 * of those doors is answered with it (`AWAY_WORDS`), because a surface that prints the words it has and
 * none of the ones it has not turns every departure into a typo.
 *
 * One row per word (`BOARD_WORDS`) carries its spelling, the card and term slots it takes and the flags
 * it declares, so the description, the mistype line, the completer and the parser cannot spell the
 * vocabulary differently; `LEAD_WORDS` is the same table one command over, for the words `/lead` takes;
 * the lifecycle is `page.ts`'s, so the idle grace and `session_shutdown` close this same server, and the
 * two words that write a pen live in `sign.ts` and `hold.ts`, loaded by the word that needs them.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, type Card } from "./board/card.ts";
import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type Deliver } from "./session/client.ts";
import type { BoardSession } from "./card/session.ts";
import { type BoardDeferred, moduleOf } from "./deferred.ts";
import type { VerifyRun } from "./card/answer.ts";
import { boardTeamClause } from "./join.ts";
import type { BoardPage, BoardPageStatus, StaleDrop } from "./page.ts";

/** The command's name, which is also the word a user types. */
export const BOARD_COMMAND = "board";

/** The lead mode's own door, beside the page's: one command each, so neither word grows a dialect. */
export const LEAD_COMMAND = "lead";

/**
 * The boundary's own door: replacing the session is not one of the board's four words.
 *
 * It is a command of its own and not a word of the board's because the act is the session's, while a
 * board word reads the board or spends the pen. The gate it keeps is the board's, read fresh at the
 * keystroke: a card this session still holds is what a replacement would be leaving rather than finishing.
 */
export const NEXT_COMMAND = "next";

/**
 * The words `/lead` takes, in the order a person meets them — a spelling, the one slot it takes, and
 * whether it needs the team behind it.
 *
 * They live here, beside the command's own name, because this module is in the entry's registration
 * graph and a completer answers synchronously: the body that words an answer is `import()`ed, so a
 * vocabulary living with it could not complete a keystroke. `lead-command.ts` keys its runners by this
 * table's own element type, so a word added here fails the build until it has an answer — and the
 * parser, the usage line, the typo line, the completer and the description read this one list instead
 * of spelling it again.
 *
 * `team` is the licence rather than the grammar (#1252): a word that reads or claims the seat needs a
 * member under it, and `drop` alone does not — giving the office back takes none, and it is the only
 * word that can clear a lease whose roster record has gone.
 */
export const LEAD_WORDS = [
	{ word: "take", team: true },
	{ word: "drop" },
	{ word: "steal", team: true },
	{ word: "hand", arg: "peer", team: true },
] as const;

/** One word `/lead` takes: its spelling, the slot after it when it takes one, and whether it needs the team. */
export type LeadWord = (typeof LEAD_WORDS)[number];

/** The spellings alone, which is what a table of answers is keyed by. */
export type LeadSpelling = LeadWord["word"];

/** A word as the usage line spells it: `hand <peer>`, and `take` alone. */
export function leadSpelling(row: LeadWord): string {
	return "arg" in row ? `${row.word} <${row.arg}>` : row.word;
}

/**
 * Every word this door takes, as one sentence: what a typo is answered with.
 *
 * The bare word leads because it is the read — the one call that asks rather than acts — and it is
 * spelled without a slot, so a reader sees that the question is a word of its own.
 */
export function leadHelp(): string {
	const spelled = ["`/lead`", ...LEAD_WORDS.map((row) => `\`/lead ${leadSpelling(row)}\``)];
	return `${spelled.slice(0, -1).join(", ")} or ${spelled[spelled.length - 1] ?? ""}`;
}

/**
 * What a `/lead ` prefix completes to: the words this door takes, and nothing else.
 *
 * Only the first word completes. A peer is a name the roster holds, so a list from this command would
 * be a second roster and a stale one.
 */
export function leadCompletions(prefix: string): { value: string; label: string }[] | null {
	const text = prefix.trimStart().toLowerCase();
	if (text.includes(" ")) return null;
	const words = LEAD_WORDS.map((row) => row.word).filter((word) => word.startsWith(text));
	return words.length === 0 ? null : words.map((value) => ({ value, label: value }));
}

/** One flag a word accepts: its spelling, what it takes, and what a missing value says. */
export interface BoardFlag {
	/** The flag itself, lowercased: what the parser folds a typed flag to. */
	name: string;
	/** Whether it takes the next word, or owns the rest of the line. */
	arg: "value" | "rest";
	/** The value as the usage line spells it, and as the sentence refusing an empty one says it. */
	slot: string;
	/** The value as the refusal names it, when a value went missing. */
	needs: string;
}

/** One bare word a row takes after its card: the slot as the usage line spells it. */
export interface BoardTail {
	/** The slot itself, brackets included: `[<term>]` is optional, `<id>` is not. */
	slot: string;
}

/** One word `/board` accepts: how a user writes it, what may follow it, and what it does. */
export interface BoardWord {
	/** The word itself, lowercased: what the handler parses and the completer offers. */
	word: string;
	/** Whether the word takes a card id. */
	card?: true;
	/** The one bare word it takes after that card, when it takes one. */
	tail?: BoardTail;
	/** The flags it accepts; absent when it takes none, which refuses every flag by name. */
	flags?: readonly BoardFlag[];
	/** What a stray word earns, when this row's sentence is worthier than the count. */
	strays?: string;
	/** What the word does, given its row and the words that row's grammar read. */
	run: Runner;
}

/** The reason flag: a lift records its ruling. */
export const WHY_FLAG: BoardFlag = {
	name: "--why",
	arg: "rest",
	slot: "<sentence>",
	needs: "the one line saying why",
};

/**
 * The person's brake on one card: the reason is required, because a hold nobody explained is a card
 * that stops moving for no stated cause — and the sentence is what a peer reads months later.
 */
export const HOLD_FLAG: BoardFlag = {
	name: "--why",
	arg: "rest",
	slot: "<sentence>",
	needs: "the reason a person holds it",
};

/** A line's words, once its row has read them: the card, the term, the flags, and what nothing claimed. */
export interface WordParse {
	/** The card a sign names, folded to lowercase; absent when the line names none. */
	card?: string;
	/** The one bare word after the card, on a row that takes one. */
	tail?: string;
	/** The row's flags, by name, each with the value it was given. */
	flags: ReadonlyMap<string, string>;
	/** Words nothing claimed: a stray token, or a card on a word that takes none. */
	extra: readonly string[];
}

/**
 * Read a word's tail against its row: the card, the term, the flags, and what nothing claimed. One pass,
 * because a flag's value is the word after it and `--why` owns the rest of the line. A flag the row does
 * not declare is refused by name rather than read as a card or silently dropped, which is what a
 * hand-counted scan does to `/board sign 4 --rote x`.
 */
function parseWords(
	row: BoardWord,
	words: readonly string[],
): { ok: true; parsed: WordParse } | { ok: false; error: string } {
	const flags = new Map<string, string>();
	const extra: string[] = [];
	let card: string | undefined;
	let tail: string | undefined;
	for (let at = 0; at < words.length; at += 1) {
		const token = words[at] ?? "";
		const name = token.toLowerCase();
		if (!name.startsWith("--")) {
			// The card is the first bare word on a row that names one, the term is the next on a row that
			// takes one, and anything left had no slot to go in.
			if (row.card === true && card === undefined) card = name;
			else if (row.tail !== undefined && tail === undefined) tail = token;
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
	return {
		ok: true,
		parsed: { ...(card === undefined ? {} : { card }), ...(tail === undefined ? {} : { tail }), flags, extra },
	};
}

/** The refusal a flag the word does not declare gets: the flags it does have, or the word's usage. */
function refuseFlag(row: BoardWord, name: string): string {
	const flags = row.flags ?? [];
	if (flags.length === 0) return `${row.word} takes no ${name} — it takes none: ${usageOf(row)}`;
	return `${row.word} takes no ${name} — try ${flags.map(writtenOf).join(", ")}`;
}

/** The sentence refusing words the row does not take, and every word it does. */
function strayRefusal(row: BoardWord): string {
	const slots = [row.card === true ? "one card" : undefined, row.tail === undefined ? undefined : "one term"].filter(
		(slot): slot is string => slot !== undefined,
	);
	if (slots.length === 0) return `board: ${row.word} takes no words — try ${usageOf(row)}`;
	return `board: ${row.word} takes ${slots.join(" and ")} — try ${usageOf(row)}`;
}

function writtenOf(flag: BoardFlag): string {
	return `${flag.name} ${flag.slot}`;
}

/** The word and its slots, without its flags: what a refusal that corrects a word prints. */
function shortOf(row: BoardWord): string {
	const slots = [row.card === true ? "<id>" : undefined, row.tail?.slot].filter(
		(slot): slot is string => slot !== undefined,
	);
	return [row.word, ...slots].join(" ");
}

/** The same, with its flags: what the description prints, since that is the surface with room. */
function spelledOf(row: BoardWord): string {
	const flags = (row.flags ?? []).map(writtenOf).join(" ");
	return flags === "" ? shortOf(row) : `${shortOf(row)} ${flags}`;
}

function usageOf(row: BoardWord): string {
	return `/board ${shortOf(row)}`;
}

/**
 * The usage line the description carries: the bare read first, then every word with its slots and
 * flags, which is the one surface with room for all of it. The mistype warning answers a different
 * question, so {@link wordHelp} keeps the short form.
 */
function usageLine(): string {
	return `/board, or /board [${BOARD_WORDS.map(spelledOf).join(" | ")}]`;
}

/** The words a mistyped word is corrected with: the word and its slots, never its flags. */
function wordHelp(): string {
	return BOARD_WORDS.map((row) => usageOf(row)).join(", ");
}

/** A line for the person, and the tone it is shown in: a failure is not the same news as a sign. */
export type Line = { text: string; tone: "info" | "warning" | "error" };

/** Tell the person one line, in the tone it is news in. A command it names is spelled for a
 * terminal, where a backtick prints as itself. */
function say(ctx: ExtensionCommandContext, line: Line): void {
	ctx.ui.notify(plainDoor(line.text), line.tone);
}

/** Everything a word acts on: the page, the session behind it, and the two seams a suite hands in. */
export interface Door {
	pi: ExtensionAPI;
	session: BoardSession;
	page: BoardPage;
	notify?: Deliver;
	verify?: VerifyRun;
	/** The entry's record, so a leaf below loads its module through the same memo (#1208). */
	defer: BoardDeferred;
}

/** What one word does, given its row and the words that row's grammar read. */
type Runner = (door: Door, ctx: ExtensionCommandContext, row: BoardWord, parsed: WordParse) => Promise<void>;

const runOpen: Runner = async (door, ctx) => openPage(door, ctx);

/**
 * The bare word: the board, printed by the call that prints it for a model.
 *
 * A command cannot call a tool, so it calls the dispatch that call would use — `dispatch.ts` is public
 * for exactly this — and prints the one text block the tool hands back. It asks for that block as a
 * *screen* (`screen: true`): the same read, the same scan and the same filters, drawn as headings and
 * rows a person scans instead of the report a model reads. One dispatch, two bodies, and the choice is
 * the only thing this door adds — `card list` is untouched.
 */
const runRead = async (door: Door, ctx: ExtensionCommandContext): Promise<void> => {
	// Through the entry's own record, not a second `import()` here: the tool defers the same module, and
	// one deferral site per file is the rule that keeps two loads from racing mid-flight.
	const { runAction } = await moduleOf<typeof import("./card/dispatch.ts")>(door.defer.dispatch);
	const result = await runAction({
		pi: door.pi,
		runtime: door.session,
		ctx,
		deps: {
			...(door.notify === undefined ? {} : { notify: door.notify }),
			...(door.verify === undefined ? {} : { verify: door.verify }),
		},
		// The bare word reads the board and never this session's standing: `status` is the tool's own verb.
		args: { action: "list" },
		// The one difference from `card list`: a person scans lanes, so the body is the screen.
		screen: true,
	});
	// A refusal is the tool's sentence, so a board that cannot be read says the same thing here.
	say(ctx, {
		text: result.content.map((part) => part.text).join("\n"),
		tone: "isError" in result && result.isError === true ? "error" : "info",
	});
};

const runNext = async (door: Door, ctx: ExtensionCommandContext): Promise<void> => {
	// The boundary is this session's own: what it still holds is the one fact that decides whether
	// a fresh transcript is a start or an escape. A `blocked` card is parked by somebody else's
	// decision, so it does not hold the door — and can say so on the next session's own line.
	const refusal = nextRefusal(await heldOrFailure(door, ctx));
	if (refusal !== undefined) return say(ctx, { text: refusal, tone: "warning" });
	// A replacement mid-stream is the one call whose order the host documents: waiting first is
	// what `rewind` does before it replaces a view, and a command is the door this is safe at.
	if (!ctx.isIdle()) await ctx.waitForIdle();
	const { cancelled } = await ctx.newSession();
	if (cancelled) say(ctx, { text: NEXT_CANCELLED, tone: "warning" });
};

const runSign: Runner = async (door, ctx, _row, parsed) => {
	// The pen's grammar, its store read and its notice are one module, loaded by the word: a session
	// that never signs pays nothing for the proof or the evidence clause.
	const { signLine } = await import("./sign.ts");
	say(ctx, await signLine(door, ctx, parsed));
};

const runHold: Runner = async (door, ctx, _row, parsed) => {
	// One word's grammar, loaded by the word, for the same reason `sign` is.
	const { holdLine } = await import("./hold.ts");
	say(ctx, await holdLine(door, ctx, parsed));
};

const runLift: Runner = async (door, ctx, _row, parsed) => {
	const { liftLine } = await import("./hold.ts");
	say(ctx, await liftLine(door, ctx, parsed));
};

const runLand: Runner = async (door, ctx, _row, parsed) => {
	// The landing's own module, and the door's: a session that never lands pays nothing for the arena, the
	// merge or the gate the landing runs. The card's own gates are the tool's, so no rule is spelled here.
	const { landLine } = await import("./land.ts");
	say(ctx, await landLine(door, ctx, parsed));
};

const runClose: Runner = async (door, ctx) => {
	// The page's own door and nothing else: the seat is `/lead`'s, so closing the page changes no grant
	// and stands nothing down. A note nobody answers is not a page to leave for the next session to trip
	// over, so it is dropped here and the line says whose it was.
	const status = await door.page.status();
	if (status.stale === true) {
		const dropped = await door.page.dropStale(ctx);
		return say(ctx, { text: dropLine(dropped, status), tone: "info" });
	}
	// A page another session serves is that session's to close, and saying whose it is is the answer.
	if (status.attached === true) {
		return say(ctx, {
			text: `board: nothing to close here — this repository is served on :${status.port}`,
			tone: "info",
		});
	}
	const closed = await door.page.stop();
	say(ctx, { text: closed ? "board: the page is closed" : "board: no page is running here", tone: "info" });
};

/** The one failure a replacement can report, because the replacement is the thing that says nothing. */
export const NEXT_CANCELLED = "next: the new session was cancelled — nothing was replaced";

/** What a card typed after `next` gets: the boundary is the session's, not the word's. */
export const NEXT_TAKES_NO_CARD = "next: /next takes no card — the session it starts finds yours on its first turn";

/** What a word typed after `open` gets: the tab is drawn by the page, not spelled at a keyboard. */
export const OPEN_TAKES_NO_WORDS =
	"board: open takes no words — the page's own Board and Team tabs switch in the browser";

/**
 * The words the command accepts, in the order a user meets them: the page's pair, then the pen's. One
 * table, four surfaces — the description, the mistyped-word line, the completer and the parser — so a
 * word is added once. `sign` takes no term because the gate is the card's, not the person's to name;
 * `next` is not here, because it replaces the session and that is `/next`'s own door.
 *
 * `land` is the pen's third act and not a tool's, since #1736: a sign that cannot be published is half a
 * judgement, and the two callers who most need the landing — the person who signed, and a session holding
 * a card in `execute` that may not take the seat — had no keystroke between them.
 */
export const BOARD_WORDS: readonly BoardWord[] = [
	{ word: "open", strays: OPEN_TAKES_NO_WORDS, run: runOpen },
	{ word: "close", run: runClose },
	{ word: "sign", card: true, run: runSign },
	{ word: "hold", card: true, flags: [HOLD_FLAG], run: runHold },
	{ word: "lift", card: true, flags: [WHY_FLAG], run: runLift },
	{ word: "land", card: true, run: runLand },
];

/** The door a word belongs to that this command does not have, as the line that hands it over. */
export type AwayDoor =
	/** Another command, which a person types next: the seat's door is `/lead take`. */
	| { kind: "word"; line: string }
	/** A tool's verb, which only a session calls: `card sweep <id>`, run by a session on the team. */
	| { kind: "tool"; tool: string; line: string; by: string };

/** One word a reader types here that this door does not own, and the door that does. */
export interface AwayWord {
	/** The spelling, lowercased like every word this parser folds. */
	typed: string;
	/** The door that owns it. */
	door: AwayDoor;
}

/**
 * The words a board reader reaches for here that this surface does not have, in the order a user meets
 * them: the seat's three, then the team's, then the retired spellings of the words it kept, then the
 * verbs that never had a keystroke at all.
 *
 * `kind` is the distinction the incident that added this table turned on: `lead` is a command a person
 * types next, while `sweep` is a verb only a session calls — a reader told to "type `/lead take`" is one
 * keystroke from the seat, and a reader told to "type `sweep`" would type it here again. Both arrived
 * here as the same typo, which is what the two kinds are for. A word row's sentence wears the backtick
 * its reader's model-facing twin wears, and {@link plainDoor} takes it off on the way to a terminal; a
 * tool row is spelled bare, because a tool call is not a door and its reader is a terminal.
 *
 * `land` was a tool row until #1736 and is a word now: the classification was the defect, since it left
 * the person who signed a card with nothing to type.
 *
 * It is a table rather than a sentence per case because the mistype line is the migration: a word that
 * moves to another door, or into a tool, is added here and the crossing is written once.
 */
export const AWAY_WORDS: readonly AwayWord[] = [
	{ typed: "lead", door: { kind: "word", line: "/lead take" } },
	{ typed: "seat", door: { kind: "word", line: "/lead" } },
	{ typed: "steal", door: { kind: "word", line: "/lead steal" } },
	{ typed: "team", door: { kind: "word", line: "/team" } },
	{ typed: "status", door: { kind: "word", line: "/team" } },
	{ typed: "approve", door: { kind: "word", line: "/board sign <id>" } },
	{ typed: "review", door: { kind: "word", line: "/board sign <id>" } },
	{ typed: "exit", door: { kind: "word", line: "/board close" } },
	{ typed: "stop", door: { kind: "word", line: "/board close" } },
	{ typed: "next", door: { kind: "word", line: "/next" } },
	{ typed: "archive", door: { kind: "tool", tool: "card", line: "card sweep <id>", by: "a session on the team" } },
	{
		typed: "delegate",
		door: { kind: "tool", tool: "card", line: "card hand <id>", by: "the session holding the card" },
	},
];

/**
 * What a word this door does not own is answered with, rather than with the list of the ones it has.
 *
 * The sentence always says what was typed and that nothing happened, because both are news: the word is
 * quoted as it was folded, and the crossing is either a line to type or a call to ask for. A `tool` row
 * names the tool as well as the call, so a reader learns the shape of the answer — a session runs it.
 */
function awayLine(away: AwayWord): string {
	const lead = `board: "${away.typed}" is not a word this command knows`;
	return away.door.kind === "word"
		? `${lead} — that door is \`${away.door.line}\``
		: `${lead} — ${away.door.line} is the ${away.door.tool} tool's, and ${away.door.by} runs it`;
}

export function registerCommands(
	pi: ExtensionAPI,
	session: BoardSession,
	page: BoardPage,
	deps: { notify?: Deliver; verify?: VerifyRun; defer: BoardDeferred },
): void {
	const door: Door = { pi, session, page, notify: deps.notify, verify: deps.verify, defer: deps.defer };
	/** The round is a git repository's: one sentence at every command, before any store opens. */
	const outsideGit = async (ctx: ExtensionCommandContext): Promise<string | undefined> => {
		const { teamGitRefusal } = await import("./board/open.ts");
		return teamGitRefusal(pi, ctx.cwd);
	};
	pi.registerCommand(BOARD_COMMAND, {
		description: `Print the shared board, serve its page in a local browser, sign the one gate a card owes as the person at the keyboard, land the card that sign released, hold a card only a person lifts, or lift that hold: ${usageLine()} The seat is \`/lead\`'s, and the session's own boundary \`/next\`'s — a word from either is answered with it.`,
		getArgumentCompletions: (prefix: string) => {
			// Lowercased, because that is what the handler parses: `/board SI 4` signs, so `/board SI`
			// has to complete. The table is the whole vocabulary: this door has no flag to offer.
			const text = prefix.trimStart().toLowerCase();
			if (text.includes(" ")) return null;
			const items = BOARD_WORDS.map((entry) => entry.word).filter((word) => word.startsWith(text));
			return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const refused = await outsideGit(ctx);
			if (refused !== undefined) return say(ctx, { text: refused, tone: "warning" });
			// The word is folded so `/board SIGN 4` signs; everything after it is kept as typed, because the
			// one reason a sign can carry is the person's own sentence and not a lowercased one.
			const [first = "", ...rest] = args.trim().split(/\s+/);
			const word = first.toLowerCase();
			// The bare word is the read, and it is not a row: the command's own name asks a question rather
			// than binding a port, so `open` is how the page is asked for.
			if (word === "") return runRead(door, ctx);
			const row = BOARD_WORDS.find((entry) => entry.word === word);
			if (row === undefined) {
				// A word another door owns is answered with that door, and only a word nobody owns earns the
				// list of the ones here: a crossing is one line a reader can act on, and four are not.
				const away = AWAY_WORDS.find((entry) => entry.typed === word);
				const text =
					away === undefined ? `board: "${word}" is not a word this command knows — try ${wordHelp()}` : awayLine(away);
				return say(ctx, { text, tone: "warning" });
			}
			const read = parseWords(row, rest);
			if (!read.ok) return say(ctx, { text: `board: ${read.error}`, tone: "warning" });
			// One refusal for every word that takes no more, here rather than in each runner: a word's own
			// sentence is the row's (`strays`), and the rest are the count.
			if (read.parsed.extra.length > 0) {
				return say(ctx, { text: row.strays ?? strayRefusal(row), tone: "warning" });
			}
			return row.run(door, ctx, row, read.parsed);
		},
	});
	// The boundary's own door. It takes no word and no flag, because the one fact it decides on is the
	// cards this session still holds and not a term the reader supplies; a stray word earns the sentence
	// that says where the session it starts finds them.
	pi.registerCommand(NEXT_COMMAND, {
		description: `Start a fresh session once nothing of yours is open: \`/next\`. It refuses while a card of this session's is in \`plan\` or \`execute\`, naming each and the release that clears the door; \`/new\` starts a session without the check.`,
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const refused = await outsideGit(ctx);
			if (refused !== undefined) return say(ctx, { text: refused, tone: "warning" });
			if (args.trim() !== "") return say(ctx, { text: NEXT_TAKES_NO_CARD, tone: "warning" });
			return runNext(door, ctx);
		},
	});
}

/**
 * The page's own door: serve it, or watch somebody else's, and say which on one line.
 *
 * The page is a view. Opening it claims nothing, renames nothing and seats nobody: the seat is a record
 * `/lead` writes, so a session that opens the board stays exactly the session it was.
 */
async function openPage(door: Door, ctx: ExtensionCommandContext): Promise<void> {
	const started = await door.page.start(ctx);
	// A failed start has already said why.
	if (started.kind === "failed") return;
	// The address is on the line because the browser is not the only way in: a machine with no default
	// browser prints it here, and a tab closed by mistake is one command from being opened again. The
	// team clause rides the same line: a session on no team is told where the door is rather than
	// carried through it, which is what #1053 took off this door.
	const clause = await boardTeamClause({
		session: door.session,
		ctx,
		pi: door.pi,
		join: await moduleOf<typeof import("./roster/join.ts")>(door.defer.join),
	});
	say(ctx, {
		text:
			started.kind === "attached"
				? `board: this repository is served on :${started.port} — viewing · open ${started.url}${clause}`
				: `board: serving ${started.repo} on :${started.port} · open ${started.url}${clause}`,
		tone: "info",
	});
}

/**
 * What `/board close` says after it went to drop a note nobody answers.
 *
 * Only a page the probe found is called "answering": the other two answers are this session
 * watching nothing now, and a note it could not clear is one that is not there — the sentence
 * a stale note survived was the one that named a page this call had just proved dead.
 */
function dropLine(dropped: StaleDrop, status: BoardPageStatus): string {
	if (dropped === "live") return `board: nothing to close here — a page is answering on :${status.port}`;
	if (dropped === "dropped") return `board: dropped the page's note for :${status.port} — it answered nobody`;
	return `board: nothing to close here — the page's note for :${status.port} is already gone`;
}

/**
 * What a boundary has to answer: the cards this session still holds, or a read that failed. One of
 * the two, because nothing else is a reason to refuse a new session.
 */
export type NextAsk = { unreadable: true } | { held: readonly Card[] };

/**
 * Why `/next` will not start a session yet, or `undefined` when the boundary is clear.
 *
 * The gate is this session's own work: a card in `plan` or `execute` is one the transcript was still
 * holding, and a new one would be leaving rather than finishing. `blocked` is not that — it waits on
 * a person's decision, and the next transcript's first line names it, so refusing there would trap a
 * session on the one thing it cannot do itself. A board that could not be read is a refusal too,
 * since the check is what proves nothing is open; the line names the door that skips the check.
 */
export function nextRefusal(ask: NextAsk): string | undefined {
	if ("unreadable" in ask) {
		return "next: /next could not read the board just now — nothing is proved about your cards; /new starts a session anyway";
	}
	const open = ask.held.filter((card) => card.lane === "plan" || card.lane === "execute");
	const first = open[0];
	if (first === undefined) return undefined;
	const named = open.map((card) => `${cardRef(card.id)} in ${card.lane}`).join(", ");
	return open.length === 1
		? `next: ${named} is still yours — close it, or \`card release ${first.id}\` to start fresh`
		: `next: ${named} are still yours — close each, or \`card release <id>\` to start fresh`;
}

/** The cards this session holds, or the answer that says the board could not be read for them. */
async function heldOrFailure(door: Door, ctx: ExtensionCommandContext): Promise<NextAsk> {
	const { heldCards } = await moduleOf<typeof import("./board-context.ts")>(door.defer.boardContext);
	const held = await heldCards(door.session, ctx);
	return held === undefined ? { unreadable: true } : { held };
}

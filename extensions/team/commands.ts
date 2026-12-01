/**
 * `/team` — the command: the round's words, and the two doors onto the team.
 *
 * Two jobs, and each is a word a person types. `join` and `exit` are the membership doors, which
 * write — a bus request, the project's `team.teammates`, and the bar's announcement, which the entry
 * hands in because a command starts no turn — and the bare command and `who` print the round
 * `round.ts` renders, reading the cards and the bus's records and writing nothing.
 *
 * The doors stay in this module because the entry's registration budget counts the modules it
 * loads, and a door of its own would cost a start for one command's words. The round left it
 * because it is the half that has nothing to do with a door: the handler reaches it with an
 * `import()` that no turn but `/team`'s pays for.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { LEAD_ROUND } from "../../lib/workflow/round-text.ts";
import { type BoardSession, busActorOf, stateOfRecord } from "../../lib/workflow/session.ts";
import {
	createDeliver,
	createRegister,
	createUnregister,
	type Deliver,
	type Register,
	type Registered,
	type Unregister,
} from "../../lib/session-tool.ts";
import { isTeammate, labelKey } from "../../lib/session-address.ts";
import { formatJoined, formatLeft, formatNotJoined, formatNotLeft, joinNote, unnamedNote } from "./format.ts";

/** The command's name, which is also the word a user types. */
export const TEAM_COMMAND = "team";

/**
 * The bar's seam: whether this session is on the team, as the entry that owns the announcement asks.
 *
 * The `on` is membership, not a name: the bar resolves the name by id itself, so a door says only
 * whether the session is on the team (`true`) or has just left it (`false`). A command starts no
 * turn, so a door that did not say it would leave the chip to wait for the next message.
 */
export type Announce = (ctx: ExtensionCommandContext, on: boolean) => Promise<void>;

/**
 * The words the command accepts besides the round itself.
 *
 * `who`, `join`, `retire` and `lift` take a label, so the completer continues past any of them;
 * `help` prints {@link TEAM_USAGE} instead of reading the board.
 */
export const TEAM_WORDS = ["who", "join", "exit", "retire", "lift", "help"] as const;

/** The words that take a label, so a completion continues into one and the usage says so. */
const LABEL_WORDS = new Set<string>(["who", "join", "retire", "lift"]);

/**
 * What the command does, in the words a reader needs after a typo.
 *
 * One block, printed by `help` and after an unknown word: the warning used to be a sentence of its
 * own, and a sentence that named both other words drifted from the description above it.
 */
export const TEAM_USAGE = [
	"team: the lead's round over the board's cards.",
	"  /team                  the round: who holds what, and what needs a decision",
	"  /team who [<label>]    who is here, one row per session; one session when a label is named",
	"  /team join [<label>]   join the team as <label>; a bare join keeps this session's name",
	"  /team join <label> --take  take a label a live peer holds; it is told, and grants nothing",
	"  /team exit            leave the team: drop this session's record and its claims",
	"  /team retire <label> --because <why> --ask <who>   bar a label; the seat's verb",
	"  /team lift <label>    free a retired label, so it can be joined again",
	"  /team help             these words",
].join("\n");

export function registerCommands(
	pi: ExtensionAPI,
	session: BoardSession,
	deps: { team?: Register; leave?: Unregister; deliver?: Deliver; announce?: Announce } = {},
): void {
	const team = deps.team ?? createRegister(pi);
	const leaving = deps.leave ?? createUnregister(pi);
	// The bar's seam, injected by the entry that owns it: a command starts no turn, so a join or an exit
	// is the only chance the footer's chip has to hear the change it just made.
	const announce = deps.announce ?? (async () => {});
	// One send, for the one notice a `--take` owes: injected so a suite can read what a displaced
	// holder was told without a bus to answer.
	const deliver = deps.deliver ?? createDeliver(pi);
	// The completer is given no command context, and `ExtensionAPI` carries no cwd, so the root it
	// reads is the one Pi hands the session here: a resumed session's cwd lives in its header rather
	// than in the process, so `process.cwd()` would name the wrong repository for a moved checkout.
	let root: string | undefined;
	pi.on("session_start", (_event, ctx) => {
		root = ctx.cwd;
	});
	/**
	 * The standing's door, loaded by the first join that asks for it rather than at registration.
	 *
	 * `lib/workflow/standing.ts` is a store file plus the roster read, and a session that never joins
	 * should not pay for either — the same reason `round.ts` is reached from its handler here.
	 */
	let standingDoor: Promise<typeof import("./standing.ts")> | undefined;
	const standing = (): Promise<typeof import("./standing.ts")> => (standingDoor ??= import("./standing.ts"));
	pi.registerCommand(TEAM_COMMAND, {
		// The line and the guideline are the same sentence: `/team` is where a lead reads the round, and
		// `lib/workflow/round-text.ts` owns what it is called.
		description: `${LEAD_ROUND} \`/team who [<label>]\` names who is here; \`/team join [<label>]\` joins the team, and \`/team exit\` leaves it`,
		getArgumentCompletions: async (prefix: string) => {
			const [typedWord = "", ...rest] = prefix.trimStart().split(/\s+/);
			// The word is matched without case and written back as the word the command parses, because
			// the value replaces the argument: `/team W` has to land as `/team who …`, not `/team W …`.
			const word = typedWord.toLowerCase();
			if (rest.length === 0) {
				const items = TEAM_WORDS.filter((candidate) => candidate.startsWith(word));
				return items.length > 0
					? items.map((value) => ({ value: LABEL_WORDS.has(value) ? `${value} ` : value, label: value }))
					: null;
			}
			// A label is the argument both words take, and the names a bare join draws from are the ones
			// worth offering: `team.teammates` is that list. The label is the whole rest, because that is how
			// the handler joins its argument — a team name stated with a space in it completes rather than
			// ending the list at its second word. The store is memoized by root, so a keystroke opens it once
			// per session; a completion that cannot name a root offers nothing.
			if (!LABEL_WORDS.has(word) || root === undefined) return null;
			const typed = labelKey(rest.join(" "));
			// A store that cannot open is the same answer as no root, and it has to be given rather than
			// thrown: the editor awaits this with no catch, so a rejection here costs every later Tab in
			// the process its autocomplete. One failure is not the session's — the open is memoized
			// unremembered, so the next keystroke asks again.
			const store = await session.store(root).catch(() => undefined);
			if (store === undefined) return null;
			const names = store.config().teammates.filter((candidate) => labelKey(candidate).startsWith(typed));
			// The value is the whole argument and not the name: pi-tui replaces the argument text with it,
			// so a bare label deletes the word that asked for the list (`/team who ` would become
			// `/team gavin`, which this command then refuses).
			return names.length > 0 ? names.map((name) => ({ value: `${word} ${name}`, label: name })) : null;
		},
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const [word = "", ...rest] = args.trim().split(/\s+/).filter(Boolean);
			if (word === "join") {
				const take = rest.includes("--take");
				const label = rest
					.filter((each) => each !== "--take")
					.join(" ")
					.trim();
				const me = await session.who(ctx, ctx.cwd);
				const seen = busActorOf(me);
				const door = await standing();
				// A typed label is checked against its slot before the bus is asked at all: a join that
				// landed and then found the label retired would leave this session holding nothing.
				if (label !== "") {
					const refusal = await door.joinRefusal({ session, ctx, me: seen, label, take });
					if (refusal !== undefined) {
						ctx.ui.notify(formatNotJoined(refusal), "warning");
						return;
					}
				}
				// A join names nothing: the bus derives the address, and a typed label is the slot the name
				// is held in. A bare join holds the name the team already gives this session.
				const slot = label === "" ? me.name : label;
				const joined = await team.register(ctx, { wake: true });
				// The standing is the session's, not this command's: `/board status` reports the team
				// whichever door put it there, and a typed label is the one door that always asks.
				session.team.record(joined.ok ? stateOfRecord(joined.record) : { error: joined.error });
				if (!joined.ok) {
					ctx.ui.notify(joinedLine(joined, slot), "warning");
					return;
				}
				const teammates = await session.store(ctx.cwd).then(
					(store) => store.config().teammates,
					() => [],
				);
				// A bare join writes the name the list gave it, and nothing at all when the list had none: the
				// session then holds no slot and its address is the word every surface draws. An address written
				// down as a slot would be a name nobody chose and nobody could type.
				const picked = label === "" && isTeammate(slot, teammates) ? slot : undefined;
				const recorded =
					label !== "" || picked !== undefined
						? await door.recordJoin({ session, ctx, me: seen, label: slot, take, teammates })
						: undefined;
				// After the slot is written and before the person is told: the bar reads the standing, so its
				// announcement has to come from a store that already holds this name.
				await announce(ctx, true);
				const displaced = recorded?.displaced?.holder?.label;
				let took = "";
				if (displaced !== undefined) {
					// The one notice a take owes: whoever took the label says so, and the slot's grants went with
					// the record they were on.
					const sent = await deliver
						.send(ctx, { kind: "event", to: displaced, text: door.takenNotice(slot, me.name) })
						.catch(() => ({ ok: false as const, error: "the bus refused" }));
					took = sent.ok
						? ` Took it from ${displaced}, who was told.`
						: ` Took it from ${displaced}, and could not tell them: ${sent.error}`;
				}
				const pickedNote = picked !== undefined ? joinNote(picked) : label === "" ? unnamedNote() : undefined;
				const all = [recorded?.clause ?? "", took.trim(), pickedNote ?? ""].filter((each) => each !== "");
				ctx.ui.notify(
					joinedLine(joined, slot, all.length === 0 ? undefined : all.join(" ")),
					recorded?.level === "warning" ? "warning" : "info",
				);
				return;
			}
			if (word === "retire" || word === "lift") {
				const me = busActorOf(await session.who(ctx, ctx.cwd));
				const door = await standing();
				const answer =
					word === "retire"
						? await door.retireVerb({ session, ctx, me, words: rest })
						: await door.liftVerb({ session, ctx, me, words: rest });
				ctx.ui.notify(answer.text, answer.level);
				return;
			}
			if (word === "exit") {
				const { text, level, left } = await leaveWord(session, ctx, leaving);
				// Only a leave that landed tells the bar: a refusal leaves the team and the standing as they
				// were, so a chip cleared here would be a word this session still holds.
				if (left) await announce(ctx, false);
				ctx.ui.notify(text, level);
				return;
			}
			if (word === "help") {
				ctx.ui.notify(TEAM_USAGE, "info");
				return;
			}
			if (word !== "" && word !== "who") {
				ctx.ui.notify(`team: "${word}" is not a word this command knows\n${TEAM_USAGE}`, "warning");
				return;
			}
			// One read serves both words: the round needs the cards and the roster, and so does the
			// listing — only what each prints differs. The roster is read as data, so a repository
			// with no bus prints the round and says nothing about who is here rather than failing.
			const store = await session.store(ctx.cwd);
			const [cards, roster] = await Promise.all([store.list(), session.roster(ctx.cwd)]);
			const now = session.now();
			// The slots are read where the listing is, because the name a row draws is the team's and not the
			// bus's: a page that pays a readdir per repaint is the risk this seam avoids, and a command that
			// prints once can afford the one read. Both words share it now (#1083): the round's owner lines
			// printed the record's label where `/team who` printed the slot, so `/team` disagreed with itself.
			const { namedRows, readSlots } = await import("../../lib/session-slots.ts");
			const { slots } = await readSlots(store.dir).catch(() => ({ slots: [] }));
			const named = roster === undefined ? undefined : namedRows(roster, slots);
			// Loaded here rather than at registration: a session that never prints the round pays nothing
			// for it, which is what keeps this entry's module count where the budget holds it.
			const { roundText, whoText } = await import("./round.ts");
			ctx.ui.notify(
				word === "who" ? whoText(cards, now, named, rest.join(" ").trim(), slots) : roundText(cards, now, named),
				"info",
			);
		},
	});
}

/**
 * `/team exit`: the leave `lib/workflow/leave.ts` asks for, in this door's words.
 *
 * The order — the blockers, the bus, the slot — belongs to the body, so a refusal leaves the team
 * and the standing exactly as they were. What stays here is what only `/team exit` says: the refused
 * card names the store's door, the seat names the lead's, and the line a leave earns ends with the
 * standing it kept. `left` is the one fact the caller acts on, because only a leave that landed may
 * clear the bar's chip.
 */
async function leaveWord(
	session: BoardSession,
	ctx: ExtensionCommandContext,
	leave: Unregister,
): Promise<{ text: string; level: "info" | "warning"; left: boolean }> {
	// Loaded from the handler, the way the round and the standing's door are: `/team exit` is not on
	// the path a session pays for at registration.
	const { formatReleased, formatStillOn, leaveTeam } = await import("../../lib/workflow/leave.ts");
	const facts = await leaveTeam({ session, ctx, leave, door: "team" });
	switch (facts.kind) {
		case "blocked":
			return { text: formatStillOn(facts.blockers), level: "warning", left: false };
		case "failed":
			return { text: formatNotLeft(facts.error), level: "warning", left: false };
		case "absent":
			return { text: formatNotJoined("nothing to leave"), level: "info", left: false };
		case "gone": {
			// The claims are the leave's sentence, so the two doors print them the same way.
			const freed = formatReleased(facts.released);
			const line = freed === undefined ? formatLeft(facts.label) : `${formatLeft(facts.label)} ${freed}`;
			return {
				text: facts.kept === undefined ? line : `${line} Its standing was kept: ${facts.kept}`,
				level: "info",
				left: true,
			};
		}
	}
}

/**
 * `/team join`'s line: who this session is on the team, what the bar will draw, or why it is on
 * none.
 */
export function joinedLine(result: Registered, name: string, note?: string): string {
	if (!result.ok) return formatNotJoined(result.error);
	return formatJoined(name, { armed: result.record.watching?.armed === true }, note);
}

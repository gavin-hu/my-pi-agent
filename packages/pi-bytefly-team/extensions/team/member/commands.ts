/**
 * `/team` — the command: the round's words, and the two doors onto the team.
 *
 * Two jobs, and each is a word a person types. `join` and `leave` are membership doors, which write —
 * a bus request, the project's `team.names`, and the bar's announcement, which the entry hands in
 * because a command starts no turn. In team mode the bare command and `<name>` print the round
 * `round.ts` renders, reading the cards and the bus's records and writing nothing; solo is sent to
 * `/team join`.
 *
 * The doors stay in this module because the entry's registration budget counts the modules it
 * loads, and a door of its own would cost a start for one command's words. The round left it
 * because it is the half that has nothing to do with a door: the handler reaches it with an
 * `import()` that no turn but `/team`'s pays for.
 */

import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TeamDeferred } from "./window.ts";
import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import {
	createDeliver,
	createRegister,
	createUnregister,
	type Deliver,
	type Register,
	type Registered,
	type Unregister,
} from "../session/client.ts";
import { LEAD_ROUND } from "../roster/round-text.ts";
import { stateOfRecord, wordOf } from "../roster/who.ts";
import type { TeamWindow } from "./window.ts";
import type { TeamGate } from "../session/membership.ts";
import { formatJoined, formatLeft, formatNotJoined, formatNotLeft, joinNote, unnamedNote } from "./format.ts";

/** The command's name, which is also the word a user types. */
export const TEAM_COMMAND = "team";

/**
 * The bar's seam: a door tells the footer that this session's row changed.
 *
 * No name and no membership in the payload: the bar reads the name off the row that is this
 * session's own, so the door has one fact to report — something was written — and a chip cannot be
 * lost by a listener that compared the wrong id. A command starts no turn, so a door that said
 * nothing would leave the chip to the next tick.
 */
export type Announce = (ctx: ExtensionCommandContext) => Promise<void>;

/**
 * The words the command accepts besides the round itself.
 *
 * Two, because the round already answers who is here and a name asks about one member: a word that
 * only repeated a refusal (`help`) or a verb only the seat may use (`retire`, `lift`) was surface
 * nobody typed twice.
 */
export const TEAM_WORDS = ["join", "leave", "rename"] as const;

/** The word that takes a label, so a completion continues into one. */
const LABEL_WORDS = new Set<string>(["join", "rename"]);

/**
 * What the command does, for the description a person reads in the command list.
 *
 * There is no usage block any more: a word the command does not know is a member a person asked
 * about, and its sentence names the two words. One place a surface is described, not two that drift.
 */
export const TEAM_COMMAND_DESCRIPTION = [
	LEAD_ROUND,
	"`/team <label>` asks about one member; `/team join [<label>]` joins the team, `/team leave` leaves it, and `/team rename <label>` renames this session.",
].join(" ");

export function registerCommands(
	pi: ExtensionAPI,
	session: TeamWindow,
	deps: {
		team?: Register;
		leave?: Unregister;
		deliver?: Deliver;
		announce?: Announce;
		/** Activate the member's tools immediately after `/team join` lands its record (#1869). */
		activate?: (ctx: ExtensionContext) => Promise<void>;
		/** Reconcile the member's tools immediately after `/team leave` lands. */
		sync?: (ctx: ExtensionContext) => Promise<void>;
		/** The one team-mode gate every non-membership `/team` word asks. */
		teamGate: TeamGate;
		/** The entry's record, so this half's modules load through one memo apiece (#1208). */
		defer: TeamDeferred;
	},
): void {
	const team = deps.team ?? createRegister(pi);
	/** The entry's record, named once: every leaf below reaches its module through it (#1208). */
	const defer = deps.defer;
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
	 * `extensions/team/member/standing.ts` is a store file plus the roster read, and a session that never joins
	 * should not pay for either — the same reason `round.ts` is reached from its handler here. `lazy`
	 * and not a `??=` closure over the load: this command's path has no entry record to reach, and a
	 * cached rejection would be this file's for the life of the process (#1206).
	 */
	const standing = lazy(() => import("./standing.ts"));
	pi.registerCommand(TEAM_COMMAND, {
		// The line and the guideline are the same sentence: `/team` is where a lead reads the round, and
		// `extensions/team/roster/round-text.ts` owns what it is called.
		description: TEAM_COMMAND_DESCRIPTION,
		getArgumentCompletions: async (prefix: string) => {
			const [typedWord = "", ...rest] = prefix.trimStart().split(/\s+/);
			// The word is matched without case and written back as the word the command parses, because
			// the value replaces the argument: `/team J` has to land as `/team join …`, not `/team J …`.
			const word = typedWord.toLowerCase();
			// Past the first argument only `join` takes a name: every other word is a member's, and the
			// round takes none.
			if (rest.length > 0 && word !== "join" && word !== "rename") return null;
			// The first argument completes the two words before anything reads the disk, so a store that
			// cannot open still leaves the keystroke after it working.
			const words =
				rest.length > 0
					? []
					: TEAM_WORDS.filter((candidate) => candidate.startsWith(word)).map((value) => ({
							value: LABEL_WORDS.has(value) ? `${value} ` : value,
							label: value,
						}));
			if (words.length > 0) return words;
			// A store that cannot open is the same answer as no root, and it has to be given rather than
			// thrown: the editor awaits this with no catch, so a rejection here costs every later Tab in
			// the process its autocomplete. One failure is not the session's — the open is memoized
			// unremembered, so the next keystroke asks again.
			const store = root === undefined ? undefined : await session.store(root).catch(() => undefined);
			if (store === undefined) return null;
			// The names a join draws from, and the same list a `/team <label>` question completes: a team's
			// members are `team.names`. The label is the whole rest, because that is how the handler
			// joins it — a name stated with a space in it completes rather than ending at its second word.
			const typed = rest.length > 0 ? labelKey(rest.join(" ")) : word;
			const names = store.config().names.filter((candidate) => labelKey(candidate).startsWith(typed));
			if (names.length === 0) return null;
			// The value is the whole argument and not the name: pi-tui replaces the argument text with it,
			// so a bare label would delete the word that asked for the list.
			return names.map((name) => ({ value: rest.length > 0 ? `${word} ${name}` : name, label: name }));
		},
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const { teamGitRefusal } = await import("../board/open.ts");
			const refused = await teamGitRefusal(pi, ctx.cwd);
			if (refused !== undefined) {
				ctx.ui.notify(plainDoor(refused), "warning");
				return;
			}
			const [word = "", ...rest] = args.trim().split(/\s+/).filter(Boolean);
			if (word === "join") {
				const take = rest.includes("--take");
				const label = rest
					.filter((each) => each !== "--take")
					.join(" ")
					.trim();
				const me = await session.who(ctx, ctx.cwd);
				const door = await standing.get();
				// The take decides the name before anything is written, so a refused one is a record that
				// never changed — the same order every locked write keeps, done before the bus is asked at all.
				const { namePool } = await defer.join.get();
				const { freeNames, takeName, displayName, teamPatch, teammateOf } = await defer.teammate.get();
				const pool = await namePool(session, ctx.cwd, me.name);
				const answer = takeName({ ...pool, id: me.id, ...(label === "" ? {} : { wanted: label }), take });
				if (answer.kind === "refused") {
					ctx.ui.notify(plainDoor(formatNotJoined(answer.error)), "warning");
					return;
				}
				// One write: the record carries the name, so a join is a details patch rather than a second
				// store written beside the bus. A take that keeps what this session already wears patches
				// nothing, and an unnamed session asks for nothing.
				const wanted = answer.kind === "take" || answer.kind === "kept" ? answer.name : undefined;
				const joined = await team.register(ctx, {
					wake: true,
					...(wanted === undefined ? {} : { details: teamPatch(wanted) }),
				});
				// The standing is the session's, not this command's: the board's own line reports the team
				// whichever door put it there, and a typed label is the one door that always asks.
				session.team.record(
					joined.ok ? stateOfRecord(joined.record, teammateOf(joined.record.details)?.name) : { error: joined.error },
				);
				if (!joined.ok) {
					ctx.ui.notify(plainDoor(joinedLine(joined, wordOf(me))), "warning");
					return;
				}
				// The record has landed, so the member's tools arrive before the person is told; a join that
				// cannot update the list still reports the join it made.
				await deps.activate?.(ctx).catch(() => undefined);
				// After the record is written and before the person is told: the bar reads the standing, so its
				// announcement has to come from a file that already holds this name.
				await announce(ctx);
				const name = teammateOf(joined.record.details)?.name;
				const displayed = displayName({ id: joined.record.id, name });
				const displaced = answer.kind === "take" ? answer.displaced : undefined;
				let took = "";
				if (displaced !== undefined) {
					// The one notice a take owes: whoever took the name says so, and the session it left picks
					// another at its next register.
					const sent = await deliver
						.send(ctx, { kind: "event", to: displaced.id, text: door.takenNotice(displayed, wordOf(me)) })
						.catch(() => ({ ok: false as const, error: "the bus refused" }));
					took = sent.ok
						? ` Took it from ${displayed}, who was told.`
						: ` Took it from ${displayed}, and could not tell them: ${sent.error}`;
				}
				const clause = await door.joinClause({
					session,
					ctx,
					me: { ...(me.id === undefined ? {} : { id: me.id }), label: wordOf(me) },
					taken: name,
					namePool,
					freeNames,
				});
				const pickedNote =
					label === "" && answer.kind === "take"
						? joinNote(answer.name)
						: label === "" && answer.kind === "unnamed"
							? unnamedNote()
							: undefined;
				// The join is the first door a new member passes; an unborn or detached tree is named here
				// rather than left for `card take` or the review to refuse.
				const { repoStateNoteFor } = await import("@gavin-hu/pi-bytefly/lib/record/workflow/tree.ts");
				const stateNote = await repoStateNoteFor(pi, ctx.cwd);
				const all = [clause, took.trim(), pickedNote ?? "", stateNote ?? ""].filter((each) => each !== "");
				ctx.ui.notify(plainDoor(joinedLine(joined, displayed, all.length === 0 ? undefined : all.join(" "))), "info");
				return;
			}
			if (word === "rename") {
				const label = rest.join(" ").trim();
				if (label === "") {
					ctx.ui.notify("team: rename needs a label — /team rename <label>", "info");
					return;
				}
				const gate = await deps.teamGate(ctx);
				if (gate !== undefined) {
					ctx.ui.notify(plainDoor(gate), "warning");
					return;
				}
				const me = await session.who(ctx, ctx.cwd);
				const { namePool } = await defer.join.get();
				const { takeName, teamPatch, teammateOf } = await defer.teammate.get();
				const pool = await namePool(session, ctx.cwd, me.name);
				const answer = takeName({ ...pool, ...(me.id === undefined ? {} : { id: me.id }), wanted: label });
				if (answer.kind === "refused") {
					ctx.ui.notify(plainDoor(formatNotJoined(answer.error)), "warning");
					return;
				}
				if (answer.kind === "unnamed") {
					ctx.ui.notify("team: no name to take — there is no stated name free and none was given.", "warning");
					return;
				}
				const renamed = await team.register(ctx, { details: teamPatch(answer.name) });
				if (!renamed.ok) {
					ctx.ui.notify(plainDoor(formatNotJoined(renamed.error)), "warning");
					return;
				}
				session.team.record(stateOfRecord(renamed.record, teammateOf(renamed.record.details)?.name));
				await deps.activate?.(ctx).catch(() => undefined);
				await announce(ctx);
				ctx.ui.notify(`Renamed to ${answer.name}.`, "info");
				return;
			}
			if (word === "leave") {
				const { text, level, left } = await leaveWord(session, ctx, leaving);
				// Only a leave that landed reconciles and tells the bar: a refusal leaves the team and the
				// standing as they were, so a chip cleared or a tool withdrawn here would be a half-state.
				if (left) {
					await deps.sync?.(ctx).catch(() => undefined);
					await announce(ctx);
				}
				ctx.ui.notify(plainDoor(text), level);
				return;
			}
			const gate = await deps.teamGate(ctx);
			if (gate !== undefined) {
				ctx.ui.notify(plainDoor(gate), "warning");
				return;
			}
			// One read serves both readings: the round needs the cards and the roster, and so does a
			// question about one member — only what each prints differs. The roster is read with this machine
			// named, because the round prints a member's *state*: over rows no machine vouches for, the pid
			// half of the liveness rule is skipped and a session that died reads live for its whole TTL. A
			// repository with no bus prints the round and says nothing about who is here rather than failing.
			const store = await session.store(ctx.cwd);
			const [cards, roster] = await Promise.all([store.list(), session.ownRoster(ctx.cwd)]);
			const now = session.now();
			// The name a row draws is on its own record since #1099, so both shapes share one projection and
			// no directory: the listing printed the slot where the round printed the record's label (#1083).
			const { namedRows } = await defer.teammate.get();
			const named = roster === undefined ? undefined : namedRows(roster);
			// Loaded here rather than at registration: a session that never prints the round pays nothing
			// for it, which is what keeps this entry's module count where the budget holds it.
			const { oneMember, roundText } = await import("./round.ts");
			// A bare word is the round; any other first word is a member's name, the way a person asks.
			const asked = [word, ...rest].join(" ").trim();
			ctx.ui.notify(
				plainDoor(asked === "" ? roundText(cards, now, named) : oneMember(cards, now, named, asked)),
				"info",
			);
		},
	});
}

/**
 * `/team leave`: the leave `extensions/team/member/leave.ts` asks for, in this door's words.
 *
 * The order — the blockers, the bus, the slot — belongs to the body, so a refusal leaves the team
 * and the standing exactly as they were. What stays here is what only `/team leave` says: the refused
 * card names the store's door, the seat names the lead's, and the line a leave earns ends with the
 * standing it kept. `left` is the one fact the caller acts on, because only a leave that landed may
 * clear the bar's chip.
 */
async function leaveWord(
	session: TeamWindow,
	ctx: ExtensionCommandContext,
	leave: Unregister,
): Promise<{ text: string; level: "info" | "warning"; left: boolean }> {
	// Loaded from the handler, the way the round and the standing's door are: `/team leave` is not on
	// the path a session pays for at registration.
	const { formatReleased, formatStillOn, leaveTeam } = await import("./leave.ts");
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
			return {
				text: freed === undefined ? formatLeft(facts.name) : `${formatLeft(facts.name)} ${freed}`,
				level: "info",
				left: true,
			};
		}
	}
}

/**
 * `/team join`'s line: the name this session wears on the team, what the bar will draw, or why it is
 * on none.
 */
export function joinedLine(result: Registered, name: string, note?: string): string {
	if (!result.ok) return formatNotJoined(result.error);
	return formatJoined(name, { armed: result.record.watching?.armed === true }, note);
}

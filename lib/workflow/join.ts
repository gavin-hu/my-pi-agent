/**
 * Membership: who is on the team, how a session gets on it, and which tools that offers.
 *
 * Three questions, one fact. `onTeam` reads the bus's own record for this session and answers yes or
 * no — the row its transcript id names, else the row this process serves, because a `/new` replaces
 * the transcript and keeps the record (#915); `joinTeam` puts a session on the team, and the doors
 * that mean to are the ones that ask it — `/team join` (the one door that renames, because a typed
 * label is a rename) and `/lead`, whose seat joins as the name it writes. `/board` joins nobody: it
 * reads this team and names the door (#1053). Every other door asks
 * `onTeam` first, so a card is claimed inside a team or not at all. `createMemberTools` spends
 * the same fact on the model's tool list: the tool a session is offered exists while it is on
 * the team and is absent while it is not.
 *
 * Being on the team is read from the bus's record, never from the standing alone: a standing
 * says a join once answered `ok`, and stays true after the bus stops, after the TTL prunes the
 * record, and after a `/resume` takes the seat over — so a claim that trusted it would write a
 * card under a name no peer resolves. The roster is that same question asked of the files,
 * which is what the round already reads.
 *
 * A join that did not land is a `TeamState` carrying the reason and, when one is known, what a
 * reader can do about it — the bus's sentence says what happened and never what to do, and the
 * door every other sentence names is the wrong advice in two of the three cases.
 *
 * The asking is shared because the rule around it is easy to get different in two places: ask
 * only while this session is not on the team, or is on it with a record that cannot promise the
 * wake — an armed watch that cannot wake it, or a record written before the field existed — so a
 * card write costs one request per session rather than one per card.
 *
 * The record is also the only word on *which* name the bus holds, and that is why a join asks
 * when the label differs: the page serves as the seat, so opening it renames a session that
 * held another name, while a session already seated asks nothing.
 *
 * `lib/` is value-only, so the session and the join arrive as parameters, exactly as the store
 * does for the tools — and `createMemberTools` keeps its per-process memory in its own closure,
 * never in a module variable.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../errors.ts";
import { type RosterSession, rosterStateOf, sessionRow } from "../session/roster.ts";
import { teammateOf } from "../team/teammate.ts";
import {
	busLoaded,
	NO_BUS_ERROR,
	type Register,
	type Registered,
	type RegisterInput,
	type Watching,
} from "../session/client.ts";
import { startTokenOf } from "../spawn.ts";
import type { BoardSession, TeamState } from "./session.ts";
import { stateOfRecord } from "./session.ts";
import type { NamePool, Wearer } from "../team/name.ts";
import { type Retirement } from "../team/retirement.ts";
import { readNames } from "./team-retired.ts";

export type { TeamState } from "./session.ts";

/**
 * The part of the session a join reads: where it stands, the clock, and this machine's roster.
 *
 * All three, because being on the team is one rule and neither caller may answer it with
 * a different roster: the standing is what the last ask did, the clock is what the roster's
 * liveness is judged by, and the records are the bus's word for this repository — read with this
 * machine named, so the pid in one of them can be compared with this process at all.
 */
export type JoinSession = Pick<BoardSession, "team" | "ownRoster" | "now">;

/**
 * The names a take may choose from, read from this repository in one pass.
 *
 * The three sets the rule compares, gathered where both extensions can ask for them: the live records
 * that wear a name, the project's stated list with the seat's own name, and the names a person retired.
 * Both doors that name a session read it here — `/team join` and the seat's own rename — because a take
 * fed two different lists is a take that offers a name the other door refuses.
 *
 * `ownRoster` names this machine, and this is the one place it matters for a name: a name dies with its
 * row, so a read that cannot judge a local pid counts a crashed session among the wearers and refuses the
 * name it held. The extensions reach this by `import()`, so a session that never names itself loads neither
 * this nor the retired record's file layer.
 */
export async function namePool(
	session: Pick<BoardSession, "ownRoster" | "store" | "now">,
	cwd: string,
	mine: string | undefined,
): Promise<Omit<NamePool, "id" | "seat" | "wanted" | "take">> {
	const store = await session.store(cwd);
	// The one upgrade the old store needed, run before the names are read: every door that names a
	// session comes through here, so a retired label cannot be offered in the turn before it lands and
	// nothing has to remember to call a migration first. A failure leaves it for the next door.
	const { migrateStandings } = await import("./standings-legacy.ts");
	await migrateStandings({ dir: store.dir, lockDir: store.lockDir(), now: session.now() }).catch(() => undefined);
	const [rows, read] = await Promise.all([session.ownRoster(cwd), readNames(store.dir)]);
	const config = store.config();
	const retired: ReadonlyMap<string, Retirement> =
		read.kind === "names" ? new Map(Object.entries(read.names.retired)) : new Map();
	return {
		...(mine === undefined ? {} : { mine }),
		worn: wornOf(rows, session.now()),
		teammates: config.teammates,
		lead: config.lead,
		retired,
	};
}

/**
 * The live records that wear a name: one claim each, for the rule that settles two of them.
 *
 * Gone is not a wearer — a name dies with its row — while quiet still is: a session nobody has heard
 * from for an hour may be working, and a name it keeps is the name it took.
 */
export function wornOf(rows: readonly RosterSession[] | undefined, now: number): Wearer[] {
	return (rows ?? []).flatMap((row) => {
		const name = teammateOf(row.details)?.name;
		if (name === undefined || rosterStateOf(row, now) === "gone") return [];
		return [{ id: row.id, name, ...(row.startedAt === undefined ? {} : { startedAt: row.startedAt }) }];
	});
}

/** What one live record says: the name it wears, when it carries one, and the watch it last had. */
interface Held {
	name?: string;
	watching?: Watching;
}

/**
 * The roster's answer about this session: a live record, no record, or no word at all.
 *
 * `absent` and `unknown` are different facts — a bus that has not recorded this session is
 * a join to spend, while a roster that cannot be read is no evidence either way — and they
 * are kept apart for the same reason `lib/session/roster.ts` says a missing directory is not
 * an error: a guess either way would be a write under a name nothing backs. `unknown` says
 * which fact it is, because the two are owed different answers: a host with no session id
 * has no record to look for at all, while a roster that would not read is a record this
 * door could still be held to. `held` is the row this session *is* — `sessionRow`'s answer, so
 * the row a `/new` kept counts as this session's — and it is still asked for a live heartbeat.
 */
type RosterAnswer =
	| { kind: "held"; held: Held; here: boolean }
	| { kind: "absent" }
	| { kind: "unknown"; why: "no-session-id" | "unreadable" };

/** A state from a live record, with the standing filling in a listening fact it cannot say. */
function stateOfHeld(held: Held, known: TeamState | undefined): TeamState {
	const listening = held.watching?.armed ?? (known !== undefined && !("error" in known) ? known.listening : undefined);
	return {
		...(held.name === undefined ? {} : { name: held.name }),
		...(listening === undefined ? {} : { listening }),
	};
}

/**
 * Whether a live record is this process's own, which is the half a label cannot tell.
 *
 * A second pane opened on the same session id writes its own record, so a peer is reachable
 * and the label is right, but the watch is the other pane's: asking here is what arms this
 * pane's mail, the way the page did before a join learned to ask once. Three facts decide it.
 * Another machine's pid names a local process by coincidence, so a foreign record is never
 * this one. A record naming no process is judged by its name alone, since there is nothing
 * else to compare. And a record naming this pid is ours only while its start token still
 * matches: a pid the machine reused belongs to another process now, and the read settles that
 * only once a record is quiet, so a live one has to be asked here.
 */
function ownRecord(record: Pick<RosterSession, "pid" | "startToken" | "foreign">): boolean {
	if (record.foreign === true) return false;
	if (record.pid === undefined) return true;
	if (record.pid !== process.pid) return false;
	return record.startToken === undefined || record.startToken === startTokenOf(record.pid);
}

/**
 * Put this session on the team, unless the bus already holds it here under a watch worth keeping.
 *
 * The live record decides, and the standing only fills in when the record cannot be read: a
 * session the bus holds is on the team whatever this process remembers. Nothing is named — the
 * address is the bus's derived word and a teammate's name is the board's slot (card #1059) — so
 * the only question is the watch. A record that states one is the user's own choice, so an armed
 * watch that wakes is the whole answer and a disarmed one is repeated as the disarmed join it was;
 * only a record that says nothing, or an armed one that cannot wake, is worth an ask.
 *
 * A failure is recorded and asked again by the next door, and so is a success the roster does
 * not back any more; a join that threw is swallowed here for the same reason, because the card it
 * came after is already true. The ask is recorded rather than returned, so no door has to remember
 * to do it. A refusal with no bus carries the switch to turn on, because that door refuses in the
 * same words and a bus that is off is the one failure `/team join` cannot help with.
 */
export async function joinTeam(session: JoinSession, team: Register, ctx: ExtensionContext): Promise<TeamState> {
	const standing = session.team.last();
	const answer = await rosterAnswer(session, ctx);
	if (answer.kind === "held" && answer.here) {
		// A record that answers for its own watch is one fact: armed-and-waking needs no request, and
		// `armed: false` is the user's `listen: false`, which a team door never turns back on. A
		// record that says nothing is not a third answer but no answer yet — the boot write lands
		// before any register writes the field — so the door asks, and `askAgain` repeats a disarmed
		// standing while asking for wake otherwise.
		const watch = answer.held.watching;
		if (watch !== undefined && (watch.armed !== true || watch.wake)) return stateOfHeld(answer.held, standing);
	}
	// No word from the bus keeps a standing that landed: neither a host with no session id nor a
	// roster that would not read is evidence against the watch the standing already promises.
	if (answer.kind === "unknown" && standing !== undefined && !("error" in standing)) return standing;
	// The watch the record states is the only half `askAgain` needs: a disarmed watch is the user's
	// choice, and an armed one is asked for with wake.
	const joined = await ask(
		team,
		ctx,
		askAgain(standing, answer.kind === "held" ? answer.held.watching?.armed : undefined),
	);
	if (!joined.ok) {
		// The bus's own sentence, plus the one door that helps when it is not loaded at all: with the
		// extension off, `/team join` refuses in the very same words, so the advice is the switch.
		const refusal: TeamState = {
			error: joined.error,
			...(joined.error === NO_BUS_ERROR ? { fix: "Turn the `session-bus` extension on in `/bytefly`." } : {}),
		};
		session.team.record(refusal);
		return refusal;
	}
	const state = stateOfRecord(joined.record, teammateOf(joined.record.details)?.name);
	session.team.record(state);
	return state;
}

/**
 * What this session's team is now, for the page's line.
 *
 * The live record first: its label is what a peer resolves, and its `watching` is the fact a
 * disarm on the board changes without telling this session. A record the bus no
 * longer holds is the bus saying this session is not on the team, so an old success is not
 * repeated; only a refusal stays, because it is the reason there is no team. A roster that
 * cannot be read is no answer at all, so there the standing is the best word there is.
 */
export async function teamStatus(session: JoinSession, ctx: ExtensionContext): Promise<TeamState | undefined> {
	const standing = session.team.last();
	const answer = await rosterAnswer(session, ctx);
	if (answer.kind === "held") return stateOfHeld(answer.held, standing);
	if (answer.kind === "unknown") return standing;
	return standing !== undefined && "error" in standing ? standing : undefined;
}

/** The one ask, so a thrown request is recorded like a refused one. */
async function ask(team: Register, ctx: ExtensionContext, input: RegisterInput): Promise<Registered> {
	try {
		return await team.register(ctx, input);
	} catch (error) {
		return { ok: false, error: messageOf(error) };
	}
}

/**
 * Whether the bus holds a live record of this session: the membership fact, and the only one.
 *
 * A pure read of the roster — the answer is what the files say, not what a join once answered —
 * so it costs no request and can be asked at every turn. `absent` is every way of not being on
 * the team: no record of this session, a record whose heartbeat aged out, a host with no session
 * id, and a roster that would not read. None of them is a member, and none of them throws.
 */
export async function onTeam(session: JoinSession, ctx: ExtensionContext): Promise<boolean> {
	return (await rosterAnswer(session, ctx)).kind === "held";
}

/**
 * The two doors onto the team, written once.
 *
 * Two sentences send a reader at them — the refusal a gated door prints, and the line a turn
 * start draws for a session on no team — and a pair that drifted would send half a reader at a
 * door their build does not have (`team` off leaves `/board`; a bus off leaves neither).
 */
export const JOIN_DOORS = "`/team join <label>`, or `/lead` to hold the seat";

/**
 * What a door says when the gate refuses: no record, nothing written, and where to go.
 *
 * One sentence for the four ways of not being on the team, because the guard cannot tell them
 * apart without spending a request, and a refusal that guessed would accuse the wrong thing.
 */
export const NOT_ON_TEAM = `Not on the team: the session bus has no live record of this session. Join with ${JOIN_DOORS}.`;

/**
 * Put one name in the active set, or take it out, leaving every other name where it is.
 *
 * Idempotent, and silent when the host already agrees: a `setActiveTools` call re-declares the
 * tool list to the model, so a sync that wrote every turn would spend a prompt delta on a state
 * that had not changed. `lib/tool-set.ts` owns the same surgery for a mode's whole set; this is
 * the one name a membership offer moves, kept beside its only caller.
 */
function setToolActive(host: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools">, name: string, on: boolean): void {
	const active = host.getActiveTools();
	if (active.includes(name) === on) return;
	host.setActiveTools(on ? [...active, name] : active.filter((entry) => entry !== name));
}

/** What the model's tool list is offered, and how to keep it in step with the team. */
export interface MemberTools {
	/**
	 * Offer the names when this session is on the team, withdraw them when it is not.
	 *
	 * Called where a turn starts, and idempotent: it writes only when the state it wants differs
	 * from the one it last applied, so a user who removes a tool through `/tools` keeps it
	 * removed until their membership changes. The answer is whether the names are offered now,
	 * for a caller that has something to say only while they are not — the board's door line.
	 */
	sync(ctx: ExtensionContext): Promise<boolean>;
}

/** What a surface says about itself: the names it offers, and whether a run with no bus keeps them. */
export interface MemberToolsOptions {
	/**
	 * Offer the names even with no bus loaded: the board is a work list before it is a team, so a
	 * solo session keeps it. A team verb has no such answer — nothing can be handed over.
	 */
	solo: boolean;
}

/**
 * The tool a session is offered, as the team's own question: on it, or not.
 *
 * The one place the model's tool list is decided for these surfaces. It asks `onTeam` — never the
 * standing, and never a join — so availability is the same fact the doors gate on, and it keeps
 * the last state it applied in its own closure: a level-triggered write every turn would undo a
 * user's `/tools` choice, which is the trap the worktree's overrides already warn about.
 */
export function createMemberTools(
	pi: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools" | "getAllTools">,
	session: JoinSession,
	names: readonly string[],
	options: MemberToolsOptions,
): MemberTools {
	/** The state last written, so a turn that changes nothing writes nothing. */
	let offered: boolean | undefined;
	return {
		async sync(ctx) {
			const wanted = (options.solo && !busLoaded(pi)) || (await onTeam(session, ctx));
			if (wanted === offered) return wanted;
			offered = wanted;
			for (const name of names) setToolActive(pi, name, wanted);
			return wanted;
		},
	};
}

/**
 * Whether the bus holds a live record for this session, and under which name.
 *
 * Two answers are not evidence against the standing, so both keep it rather than spend a
 * join on a guess: a host that reports no session id has no record to look for, and a
 * roster that cannot be read says nothing about the record it holds. Neither may throw —
 * this runs after a card was written, and a claim is not undone by a bus that would not say.
 *
 * The roster is read with this machine named (`ownRoster`), which is what makes the pid half of
 * `sessionRow` mean anything: through a read that names no machine every hosted row is foreign.
 */
async function rosterAnswer(session: JoinSession, ctx: ExtensionContext): Promise<RosterAnswer> {
	// Deferred for the reason `who()` is: a join is the call that needs the host's answer, not a start.
	const { sessionIdOf } = await import("../session/self.ts");
	const id = sessionIdOf(ctx);
	if (id === undefined) return { kind: "unknown", why: "no-session-id" };
	let roster: RosterSession[] | undefined;
	try {
		roster = await session.ownRoster(ctx.cwd);
	} catch {
		return { kind: "unknown", why: "unreadable" };
	}
	const record = sessionRow(roster, { id, pid: process.pid });
	if (record === undefined || rosterStateOf(record, session.now()) !== "live") return { kind: "absent" };
	return {
		kind: "held",
		here: ownRecord(record),
		held: {
			...(teammateOf(record.details)?.name === undefined ? {} : { name: teammateOf(record.details)?.name }),
			...(record.watching === undefined ? {} : { watching: record.watching }),
		},
	};
}

/**
 * The join to ask for, repeating the choice already made: the bus's record first, because a
 * re-ask through a door this process never asked still must not arm mail the user turned off,
 * and the standing after it, for a record the bus no longer holds.
 *
 * `armed: false` is the user's `register({listen: false})`, not a failure to repair, so the ask is
 * the same disarmed register. A watch that is armed — with wake or without — is asked for with wake,
 * because a team door is how work reaches this session, and an armed watch that cannot wake it
 * still needs a human turn.
 */
function askAgain(standing: TeamState | undefined, armed?: boolean): RegisterInput {
	const choice = armed ?? (standing !== undefined && !("error" in standing) ? standing.listening : undefined);
	if (choice === false) return { listen: false };
	return { wake: true };
}

/**
 * Membership: who is on the team, how a session gets on it, and what a member may reach.
 *
 * Three questions, one fact. `onTeam` reads the bus's own record for this session and answers yes or
 * no — the row its transcript id names, else the row this process serves, because a `/new` replaces
 * the transcript and keeps the record (#915); `joinTeam` puts a session on the team, and the doors
 * that mean to are the ones that ask it — `/team join` (the one door that renames, because a typed
 * label is a rename) and `/lead`, whose seat joins as the name it writes. `/board` joins nobody: it
 * reads this team and names the door (#1053). Mail, the seat and peer handoff ask `onTeam`
 * first; a solo card board does not require a team.
 *
 * The tool list follows the repository and membership: `card` is active in every git repository for
 * a solo board or a joined session, `team` joins it once the session is on the team, and neither is
 * offered outside a git repository. What is offered is derived from the live active set on every
 * boundary — never cached — so plan mode, `/tools`, a resume and a crash cannot leave a stale list
 * behind. The call gates stay: a stale in-flight call is refused by the same sentence the
 * description carries.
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
 * `lib/` is value-only, so the session and the join arrive as parameters, exactly as the store does
 * for the tools — and nothing here keeps per-process memory in a module variable.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { JOIN_DOORS } from "../round/round.ts";
import { moduleOf } from "../deferred.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { isPlanModeEnabled } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { CARD_TOOL, TEAM_TOOL } from "../names.ts";
import { type Membership, type MembershipSeams, membershipOf } from "../session/membership.ts";
import { type RosterSession, rosterStateOf } from "../session/roster.ts";
import { teammateOf } from "./name.ts";
import { NO_BUS_ERROR, type Register, type Registered, type RegisterInput } from "../session/client.ts";
import { stateOfRecord, type TeamState, type TeamStanding } from "./who.ts";
import type { NamePool, Wearer } from "./name.ts";
import { type Retirement } from "./retirement.ts";
import { readNames } from "./team-retired.ts";

export type { TeamState } from "./who.ts";

/**
 * The part of the session a join reads: where it stands, the clock, and this machine's roster.
 *
 * All three, because being on the team is one rule and neither caller may answer it with
 * a different roster: the standing is what the last ask did, the clock is what the roster's
 * liveness is judged by, and the records are the bus's word for this repository — read with this
 * machine named, so the pid in one of them can be compared with this process at all.
 */
export interface JoinSession {
	/** Where this session stands on the team: the answer the last ask recorded. */
	team: TeamStanding;
	/** This machine's roster, so a pid in one of its rows may be compared with this process's. */
	ownRoster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The clock a row's liveness is judged by. */
	now(): number;
	/**
	 * The one module a join loads for itself: the host's own answer about this session, deferred for
	 * the reason `who()` is — a join is the call that needs it, not a start.
	 */
	defer: JoinLoads;
	/**
	 * Test seam: the roster's process reads, so a case can say a pid was reused where this host
	 * cannot answer a start time. The product supplies nothing, and `membershipAt` is the only reader.
	 */
	seams?: MembershipSeams;
}

/** What a join defers: a structural face of the record an entry keeps, so both entries fit it. */
export interface JoinLoads {
	/** The host's own answer about this session, loaded where a name is asked for. */
	self: { get(): Promise<unknown> };
}

/** The part of the board's store a name read needs: where it is, its lock, and the team's settings. */
export interface NameStore {
	dir: string;
	lockDir(): string;
	/** The team's stated names, which a take may choose from. */
	config(): { names: readonly string[] };
}

/** What {@link namePool} reads a session for: this machine's roster, the store, and the clock. */
export type NameSession = Pick<JoinSession, "ownRoster" | "now"> & { store(cwd: string): Promise<NameStore> };

/**
 * The names a take may choose from, read from this repository in one pass.
 *
 * The three sets the rule compares, gathered where both extensions can ask for them: the live records
 * that wear a name, the project's stated list, and the names a person retired. `/team join` is the door
 * that names a session, because a take fed two different lists is a take that offers a name the other
 * door refuses.
 *
 * `ownRoster` names this machine, and this is the one place it matters for a name: a name dies with its
 * row, so a read that cannot judge a local pid counts a crashed session among the wearers and refuses the
 * name it held. The extensions reach this by `import()`, so a session that never names itself loads neither
 * this nor the retired record's file layer.
 */
export async function namePool(
	session: NameSession,
	cwd: string,
	mine: string | undefined,
): Promise<Omit<NamePool, "id" | "wanted" | "take">> {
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
		names: config.names,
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

/**
 * The roster's answer about this session, in `extensions/team/session/membership.ts`'s terms.
 *
 * That module owns the rule — which record is this session's, and whether its process is still one —
 * because the board, the footer and the tool list all need the same answer. This file reads the roster
 * with the caller's own machine named and hands the decision over, so a door cannot spend a join on a
 * row the footer would not draw. The two failures are the caller's, since they are reads and not rows:
 * a host that reports no session id has no record to look for, and a roster that would not read says
 * nothing about the record it holds.
 */

/** A state from the row this session is, with the standing filling in a listening fact it cannot say. */
function stateOfHeld(row: RosterSession, known: TeamState | undefined): TeamState {
	const name = teammateOf(row.details)?.name;
	const listening = row.watching?.armed ?? (known !== undefined && !("error" in known) ? known.listening : undefined);
	return {
		...(name === undefined ? {} : { name }),
		...(listening === undefined ? {} : { listening }),
	};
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
	const answer = await membershipAt(session, ctx);
	if (answer.kind === "member") {
		// A record that answers for its own watch is one fact: armed-and-waking needs no request, and
		// `armed: false` is the user's `listen: false`, which a team door never turns back on. A
		// record that says nothing is not a third answer but no answer yet — the boot write lands
		// before any register writes the field — so the door asks, and `askAgain` repeats a disarmed
		// standing while asking for wake otherwise.
		const watch = answer.row.watching;
		if (watch !== undefined && (watch.armed !== true || watch.wake)) return stateOfHeld(answer.row, standing);
	}
	// No word from the bus keeps a standing that landed: neither a host with no session id nor a
	// roster that would not read is evidence against the watch the standing already promises.
	if (answer.kind === "unknown" && standing !== undefined && !("error" in standing)) return standing;
	// The watch the record states is the only half `askAgain` needs: a disarmed watch is the user's
	// choice, and an armed one is asked for with wake.
	const joined = await ask(
		team,
		ctx,
		askAgain(standing, answer.kind === "member" ? answer.row.watching?.armed : undefined),
	);
	if (!joined.ok) {
		// The bus's own sentence, plus the one door that helps when it is not loaded at all: with the
		// extension off, `/team join` refuses in the very same words, so the advice is the switch.
		const refusal: TeamState = {
			error: joined.error,
			...(joined.error === NO_BUS_ERROR ? { fix: "Turn the `team` extension on with `pi config`." } : {}),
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
	return (await teamAnswer(session, ctx)).state;
}

/** A team question's two halves: the four causes, and the standing a record that cannot state one keeps. */
export interface TeamAnswer {
	/** `extensions/team/session/membership.ts`'s answer: what every refusal is worded from. */
	answer: Membership;
	/** The standing, when it is what the page's line prints. */
	state?: TeamState;
}

/**
 * What this session's team is now, in one read: the causes, and the standing behind them.
 *
 * `teamStatus` is this without the causes, and the `/board` clause asks for both — one roster read
 * for the member's line and, when there is no member, the cause its sentence names.
 */
export async function teamAnswer(session: JoinSession, ctx: ExtensionContext): Promise<TeamAnswer> {
	const standing = session.team.last();
	const answer = await membershipAt(session, ctx);
	if (answer.kind === "member") return { answer, state: stateOfHeld(answer.row, standing) };
	if (answer.kind === "unknown") return { answer, ...(standing === undefined ? {} : { state: standing }) };
	return { answer, ...(standing !== undefined && "error" in standing ? { state: standing } : {}) };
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
 * Whether this session is on the team: `extensions/team/session/membership.ts`'s answer, and the only one.
 *
 * A pure read of the roster — the answer is what the files say, not what a join once answered —
 * so it costs no request and can be asked at every turn. `absent` is every way of not being on
 * the team: no record of this session, a record whose heartbeat aged out, a host with no session
 * id, and a roster that would not read. None of them is a member, and none of them throws.
 */
export async function onTeam(session: JoinSession, ctx: ExtensionContext): Promise<boolean> {
	return (await membershipAt(session, ctx)).kind === "member";
}

/** One tool whose availability the repository — and, for some, membership — decides. */
export interface MemberToolSpec {
	readonly name: string;
	/** Offered only while the session is on the team; absent means the repository decides alone. */
	readonly needsJoin?: boolean;
}

/** The round's two tools: `card` for every git repository, `team` once the session joins. */
export const MEMBER_TOOL_SPECS: readonly MemberToolSpec[] = [{ name: CARD_TOOL }, { name: TEAM_TOOL, needsJoin: true }];

/** What the model's tool list is offered: a boundary reconcile, and an additions-only join hook. */
export interface MemberTools {
	/**
	 * Reconcile the active list with the repository at a run boundary (`session_start`,
	 * `session_tree`, `before_agent_start`): add the round's tools inside a git repository, withdraw
	 * them outside one, and never add while plan mode is engaged. The live set is the input, so a
	 * writer that removed a name is repaired, and a write happens only when the list actually moves.
	 */
	sync(ctx: ExtensionContext): Promise<void>;
	/**
	 * Add the round's tools after a join or take lands, additions-only and never while planning.
	 * A leave or lapse waits for the next boundary `sync` so an in-flight response cannot lose a tool.
	 */
	activate(ctx: ExtensionContext): Promise<void>;
}

/** What the tool list needs beyond the host and the session: the repository and membership facts. */
export interface MemberToolsOptions {
	/** Whether the working directory is inside a git repository: the round is offered there and nowhere else. */
	hasGit: (ctx: ExtensionContext) => Promise<boolean>;
	/** Whether this session is on the team, for the tools whose spec asks for it; absent is not joined. */
	joined?: (ctx: ExtensionContext) => Promise<boolean>;
	/** The tools the repository decides; the round's own two unless a suite names another set. */
	specs?: readonly MemberToolSpec[];
}

/**
 * The one place the repository decides the round's tool list.
 *
 * No cached `offered` flag: every call asks whether the directory is a git repository, reads
 * `getAllTools()` and the live `getActiveTools()`, derives the desired set and writes once only when
 * that set differs. The surviving order is kept; missing names are appended in the specs' order.
 * Plan mode stays authoritative — it is asked from the branch on every call, and nothing is
 * activated while it is on. Outside a git repository the round is closed, so neither tool is
 * offered, solo board included.
 */
export function createMemberTools(
	pi: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools" | "getAllTools">,
	options: MemberToolsOptions,
): MemberTools {
	const specs = options.specs ?? MEMBER_TOOL_SPECS;
	const registered = (): Set<string> => new Set(pi.getAllTools().map((tool) => tool.name));
	const write = (next: readonly string[]): void => {
		const active = pi.getActiveTools();
		if (next.length === active.length && next.every((name, index) => name === active[index])) return;
		pi.setActiveTools([...next]);
	};
	const joinWanted = async (ctx: ExtensionContext): Promise<boolean> =>
		options.joined === undefined ? false : await options.joined(ctx).catch(() => false);
	return {
		async sync(ctx) {
			const git = await options.hasGit(ctx).catch(() => false);
			const joined = git ? await joinWanted(ctx) : false;
			const names = registered();
			const planning = isPlanModeEnabled(ctx.sessionManager.getBranch());
			const wanted = (spec: MemberToolSpec): boolean =>
				git && names.has(spec.name) && (spec.needsJoin !== true || joined);
			const active = pi.getActiveTools();
			const drop = new Set(specs.filter((spec) => names.has(spec.name) && !wanted(spec)).map((spec) => spec.name));
			const next = active.filter((name) => !drop.has(name));
			if (!planning) {
				for (const spec of specs) {
					if (!wanted(spec) || next.includes(spec.name)) continue;
					next.push(spec.name);
				}
			}
			write(next);
		},
		async activate(ctx) {
			if (isPlanModeEnabled(ctx.sessionManager.getBranch())) return;
			if (!(await options.hasGit(ctx).catch(() => false))) return;
			const joined = await joinWanted(ctx);
			const names = registered();
			const active = pi.getActiveTools();
			const next = [...active];
			for (const spec of specs) {
				if (!names.has(spec.name) || next.includes(spec.name)) continue;
				if (spec.needsJoin === true && !joined) continue;
				next.push(spec.name);
			}
			write(next);
		},
	};
}

/**
 * The two doors onto the team, written once — on the floor, and re-exported here.
 *
 * They moved to `extensions/team/round/round.ts` when the tool descriptions became a reader: a description is
 * registered before any store is opened, so it may import a constant from the floor and may not
 * import the roster it was first written beside. Two sentences send a reader at these doors — the
 * refusal a gated door prints, and the line a turn start draws for a session on no team — and the
 * third is a surface that exists but is closed. A pair that drifted would send half a reader at a
 * door their build does not have (`team` off leaves `/board`; a bus off leaves neither).
 */
export { JOIN_DOORS };

/**
 * What a door says when the gate refuses: the cause, nothing written, and where to go.
 *
 * One clause per cause, because the four answers send a reader to three different acts: an unjoined
 * pane joins, a pane whose record names a dead process joins again, and a second pane holding this
 * transcript's id joins under an id of its own. The clause is the whole of this module's wording —
 * each door keeps its own frame around it, since `hand` refuses for a different reason than a claim
 * does and a seat for a third. `member` has no cause, so a caller that holds one answer never asks
 * twice.
 */
export function causeOf(answer: Membership): string | undefined {
	if (answer.kind === "member") return undefined;
	if (answer.kind === "gone") return "this session's record names a process that has ended, so a join writes a new one";
	if (answer.kind === "elsewhere")
		return "another pane holds this transcript's id (a `/resume` in a second terminal), so a join takes an id of its own";
	if (answer.kind === "unknown" && answer.why === "no-session-id")
		return "the host reports no session id, so there is no record to look for";
	if (answer.kind === "unknown") return "the roster could not be read, so the bus's store is the thing to check";
	return "the session bus has no record of this session";
}

/** The refusal a gated door prints: the cause, and the two doors, in the order a reader acts on them. */
export function notOnTeam(answer: Membership): string {
	return `Not on the team: ${causeOf(answer)}. Join with ${JOIN_DOORS}.`;
}

/**
 * What this session's roster says: `extensions/team/session/membership.ts`'s answer, read once.
 *
 * Exported because every not-on-team sentence is this answer's: `onTeam` spends it on a boolean, and
 * a door that then refuses needs the four causes back, which is what `causeOf` words. One read for
 * both questions is the point; a second roster read per refusal is what this replaces.
 *
 * Two answers are not evidence against the standing, so both keep it rather than spend a
 * join on a guess: a host that reports no session id has no record to look for, and a
 * roster that cannot be read says nothing about the record it holds. Neither may throw —
 * this runs after a card was written, and a claim is not undone by a bus that would not say.
 *
 * The roster is read with this machine named (`ownRoster`), so a row another machine wrote is
 * `foreign` and its pid is never compared with this one's.
 */
export async function membershipAt(session: JoinSession, ctx: ExtensionContext): Promise<Membership> {
	// Deferred for the reason `who()` is: a join is the call that needs the host's answer, not a start.
	const { sessionIdOf } = await moduleOf<typeof import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")>(
		session.defer.self,
	);
	const id = sessionIdOf(ctx);
	if (id === undefined) return { kind: "unknown", why: "no-session-id" };
	let roster: RosterSession[] | undefined;
	try {
		roster = await session.ownRoster(ctx.cwd);
	} catch {
		return { kind: "unknown", why: "unreadable" };
	}
	return membershipOf(roster, { id, pid: process.pid }, session.now(), session.seams);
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

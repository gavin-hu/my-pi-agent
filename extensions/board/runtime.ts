/**
 * The seat: a session holds the board's office, and the office is a lease in the store.
 *
 * `<board>/seat.json` (`lib/workflow/seat-lease.ts`) is the whole record, read live by `who()` and by
 * every door here — there is no session mode behind it and no branch entry beside it (#1133). That
 * is the difference from the mode this replaces: a `/resume` or a `/tree` cannot revive an office
 * nobody holds, because nothing on the branch can say who leads.
 *
 * - `acquire` takes the seat for a session the bus holds, or renews one it already holds, and the
 *   tools narrow with it. `drop` gives the seat back and touches nothing else: membership is
 *   `/team join`'s, and a drop that moved the roster was one door doing two jobs.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through: it reads the record,
 *   renews once two thirds of the term are spent — the heartbeat that keeps a busy lead seated and
 *   lets a dead one's seat fall free — and stands down for a lease somebody else holds, a record it
 *   cannot read, or a session the bus no longer holds.
 * - The tool set is the *session's*, not the seat's: a team member holding no `execute` card is a
 *   reader, one holding a card keeps a peer's tools, and a session off the team is untouched
 *   (`envelopeOf`). So the seat's arrival is a chip and a policy; the narrow is what a card says.
 *
 * While the seat is on, the tool set is narrowed to the coordination surface — the board, the team,
 * the session bus, the trackers, the readers, the read-only `git` tool, and a `subagent` pinned
 * read-only — and every other call is refused by a sentence that names the hatch. The gate denies
 * by default over that allow-list, so a tool nobody anticipated is refused rather than run — and
 * unlike plan mode the list is closed: the policy is built without an annotation lookup, because
 * `readOnlyHint` is self-declared by the extension or the MCP server, and a permission decision
 * cannot rest on the subject's own testimony about itself. Plan mode keeps that door, because it is
 * a read-only *tool* gate while this is a role admission.
 *
 * Work and the seat are exclusive on purpose: the seat refuses `edit`, `take` refuses a session
 * working a card, and the grant that once let both sit in one session is gone — a seat that works the
 * card it approved is the four eyes its own gate is about.
 *
 * This is a guard rail, not a sandbox: the seat stops accidents and keeps the session's attention
 * on the round, and the card's own gates — a claim refuses a held path, `done` needs a merge — carry
 * the enforcement.
 *
 * The runtime is loaded with `import()` by the extension, so its modules stay outside the entry's
 * static graph; every door that asks the question pays one read of a file that is usually not there.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../lib/core/errors.ts";
import { seatCannot } from "../../lib/workflow/answer.ts";
import { type TeammateRow, wordFor } from "../../lib/team/teammate.ts";
import { lastModeState } from "../../lib/host/mode-state.ts";
import {
	createRolePolicy,
	EFFECTS,
	ROLES,
	type RolePolicy,
	supportsReadOnlyDelegation,
} from "../../lib/host/policy.ts";
import { BASH_TOOL, GIT_TOOL, PLAN_TOOL, SUBAGENT_READ_ONLY_PARAM, SUBAGENT_TOOL } from "../../lib/host/tool-names.ts";
import { createToolSetFilter } from "../../lib/host/tool-set.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import {
	dropSeat,
	holderText,
	NO_ID_REFUSAL,
	RENEW_AFTER_MS,
	readSeat,
	refusalLine,
	renewedLine,
	renewSeat,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	sameSeat,
	seatLine,
	takeRefusedLine,
	takeSeat,
	tellDisplaced,
} from "../../lib/workflow/seat-lease.ts";

/** The seat's role, built once: a grant list over the effect table, and nothing the table cannot say. */
const SEAT_POLICY = createRolePolicy(ROLES.seat);

/**
 * What the seat may call, derived rather than written down.
 *
 * The role's grants — `none`, `session`, `board` — plus the one tool it judges itself (`subagent`
 * for the read-only pin), minus the three its board grant would otherwise admit and the round does
 * not keep. A tool added to the table is admitted or refused by this derivation, so no list here
 * can drift from the role.
 */
export const LEAD_ALLOWED_TOOLS: readonly string[] = Object.keys(EFFECTS).filter((name) => SEAT_POLICY.isAllowed(name));

/** The tools the seat keeps active in both modes: its plan file's writer, and the read-only repo reader. */
const MODE_TOOLS = [PLAN_TOOL, GIT_TOOL];

/** What a refusal adds when the tool name alone does not say where to go next. */
export const LEAD_GUIDANCE = "`/lead drop` gives every tool back.";

/**
 * Why the seat needs a team, in the words a model acts on (#1133).
 *
 * The seat is a role over a member, and the membership is its own door: a lead nobody can address
 * cannot be mailed, listed or handed a card, so `/lead` refuses an unjoined session instead of
 * joining it. One sentence, because the door it names is one word.
 */
export const NO_TEAM_REFUSAL =
	"`/team join <label>` first: the seat is a role over a member, and a lead nobody can address is no lead.";

/**
 * What the seat needs from the session around it.
 *
 * The runtime owns the role, not the board: where the lease lies and who this session is are the
 * session's facts, handed in so a suite drives the runtime without a repository.
 */
export interface LeadDeps {
	/** The board a call works on: its directory and its write lock's directory. */
	board(cwd: string): Promise<{ dir: string; lockDir: string }>;
	/**
	 * Who this session is on the seat: its id, and nothing a rename could leave stale.
	 *
	 * `undefined` is a host that reports no id, which is no seat at all: the doors print
	 * `NO_ID_REFUSAL` rather than recording a holder nobody can address.
	 */
	holder(ctx: ExtensionContext): Promise<SeatHolder | undefined>;
	/**
	 * The team's rows, for the word a sentence prints: one read per call that names a holder.
	 *
	 * A door hands rows rather than a resolver, because the read is the session's and the rule is
	 * `team/teammate.ts`'s: a lease records an id, so every surface resolves the word at print.
	 */
	rows(ctx: ExtensionContext): Promise<TeammateRow[]>;
	/**
	 * The one notice a displacement owes: a reason when it did not land, `undefined` when it did.
	 */
	notify(ctx: ExtensionContext, to: string, text: string): Promise<string | undefined>;
	/**
	 * Whether this session holds a card in `execute` — the one thing that widens the envelope (#1133).
	 *
	 * The envelope used to follow the seat's standing: `held` narrowed, `working` restored. It follows
	 * the card now, because the seat no longer says who may write — a session writing inside the paths
	 * it claimed is the whole permission, and one holding nothing but a seat is a coordinator.
	 */
	working(ctx: ExtensionContext): Promise<boolean>;
	/**
	 * Whether this session is on the board's team: whose envelope this is.
	 *
	 * A board with no bus, or a session that never joined, is somebody's own work list — the project's
	 * person editing with a board open is not a worker to leash. The envelope is the team's rule.
	 */
	onTeam(ctx: ExtensionContext): Promise<boolean>;
	/** The session's clock, so a suite owns the lease's term. */
	now(): number;
}

/** What giving the seat back answered: whether this session had it to give. */
export interface LeaveAnswer {
	/** Whether this session held the seat, so the door knows whether to draw a stand-down. */
	was: boolean;
}

/** What a take answered: which of the three things happened, and the seat's own line for a reader. */
export interface TakeAnswer {
	/** Taken, renewed, or refused with the sentence that says why. */
	kind: "taken" | "renewed" | "refused";
	/** The seat's line: who holds it, its term, and the word that gives it back. */
	text: string;
}

/** What the runtime exposes: the mode's state, its lease verbs, and its one sentence. */
export interface LeadRuntime {
	/** Whether the seat is held right now. */
	isEnabled(): boolean;
	/**
	 * Take the lease for a session the bus holds — or renew the one it has — and narrow the tool set
	 * with it. A lease the session already holds is renewed rather than taken, and another session's
	 * is refused unless the person typed `steal`: no model may displace a live lead (#1133).
	 */
	acquire(ctx: ExtensionContext, options?: { steal?: boolean }): Promise<TakeAnswer>;
	/**
	 * Give the seat back: the record first, then the tools. Nothing about the membership moves — that
	 * is `/team join`'s and `/team leave`'s, and a drop that did it was two jobs in one door.
	 */
	drop(ctx: ExtensionContext): Promise<LeaveAnswer>;
	/**
	 * Adopt what the store says: the door every turn, `/tree` and `/resume` ask, so the chip and the
	 * tool set can never outlive the lease. Nothing is written to the branch.
	 */
	reconcile(ctx: ExtensionContext): Promise<void>;
	/**
	 * The one clause this session does not own, when it does not: who holds the seat, why the record
	 * cannot be read, or why the seat's own team record did not land. `undefined` while it is held
	 * here, because the line says that instead.
	 */
	situation(): string | undefined;
	/** Why a call is refused while holding the seat, or undefined when it may proceed. */
	refusal(toolName: string, input: unknown): Promise<string | undefined>;
}

/** What one turn's envelope is: whether the tools narrow (#1133). */
export interface Envelope {
	/** Whether the session holds the readers this turn, because it holds no `execute` card. */
	narrow: boolean;
}

export function createLeadRuntime(pi: ExtensionAPI, deps: LeadDeps): LeadRuntime {
	const policy: RolePolicy = createRolePolicy(ROLES.seat, { guidance: LEAD_GUIDANCE });
	const tools = createToolSetFilter(pi, policy, MODE_TOOLS);
	/** Whether this session holds the seat, as the lease last said: the one fact every door reads. */
	let seated = false;
	/** Whether the envelope is engaged now, which is its `narrow` and the tools moved for it. */
	let narrowed = false;
	// Tools this hold has to put back. Nothing on the branch carries the list any more: the seat is a
	// live read, so a session that resumes and then stands down restores the set it found.
	let removed: string[] = [];
	/** The store's last word on a seat this session does not hold, for the turn line. */
	let aside: string | undefined;

	/**
	 * How a sentence spells a holder's id: the name the roster carries, else the id's tail.
	 *
	 * One read per call, and none for a call that names nobody — a take's success and a refusal that
	 * names another holder each pay it once, and a failure of the read is the id's tail rather than a
	 * turn that dies: a roster is another process's file, and a seat still reads without one.
	 */
	const namerOf = async (ctx: ExtensionContext): Promise<SeatNamer> => {
		const rows = await deps.rows(ctx).catch(() => []);
		return (id) => wordFor(id, rows);
	};

	/**
	 * The envelope for this turn, read from the session's cards rather than from the seat (#1133).
	 *
	 * A session on the team with no `execute` card holds the readers; one holding an `execute` card
	 * keeps a peer's tools, and the card's claimed paths are what bound it. A session off the team is
	 * nobody's worker — a board open beside somebody's own editing does not leash them.
	 *
	 * `undefined` is a read that raised, and it is not "holds no card": the direction is the gate's
	 * own — a board that cannot be read gates nothing — because the narrow is the half that costs the
	 * work, and a session leashed by a card nobody could read is a worker with no `bash` (#1151).
	 */
	const envelopeOf = async (ctx: ExtensionContext): Promise<Envelope | undefined> => {
		try {
			if (!(await deps.onTeam(ctx))) return { narrow: false };
			return { narrow: !(await deps.working(ctx)) };
		} catch {
			return undefined;
		}
	};

	const setStatus = (ctx: ExtensionContext): void => {
		ctx.ui.setStatus(STATUS_KEYS.leadMode, seated ? `${GLYPHS.lead} lead` : undefined);
	};

	/**
	 * Make this the seat, or not: the tool set and the chip.
	 *
	 * Nothing is written to the branch. The office is the lease on disk and `who()` reads it live, so
	 * a door that wants to know whether it may act asks the file — and a `/resume` onto a branch that
	 * once said `lead` cannot revive an office nobody holds (#1133). That is the whole reason the
	 * entry is gone: a view of the seat is a second answer to a question the store already answers.
	 */
	const apply = async (next: boolean, ctx: ExtensionContext): Promise<void> => {
		// No answer is no change: a set this session cannot justify narrowing stays as it is, and the
		// next turn or the next card write asks again.
		const envelope = await envelopeOf(ctx);
		if (envelope !== undefined) {
			if (envelope.narrow && !narrowed) {
				// The set this hold hides is the one that is there now, which is the user's own.
				removed = tools.capture();
				tools.enter();
				narrowed = true;
			} else if (!envelope.narrow && narrowed) {
				tools.leave(removed, { reAdd: true });
				if (!next) removed = [];
				narrowed = false;
			}
		}
		seated = next;
		setStatus(ctx);
	};

	/** The store and the lease as it lies — one read for one door. */
	const seatNow = async (
		ctx: ExtensionContext,
	): Promise<{
		board: { dir: string; lockDir: string };
		holder: SeatHolder | undefined;
		read: Awaited<ReturnType<typeof readSeat>>;
	}> => {
		const holder = await deps.holder(ctx);
		const board = await deps.board(ctx.cwd);
		return { board, holder, read: await readSeat(board.dir) };
	};

	/**
	 * The same read, with a board that cannot be opened answered rather than thrown.
	 *
	 * A store is git, a config file and a directory: each can fail, and a failure here is
	 * "no seat" rather than a turn that dies — the mode is a guard rail, and a guard rail that throws
	 * is worse than one that stands down.
	 */
	const seatOr = async (
		ctx: ExtensionContext,
	): Promise<{ seat: Awaited<ReturnType<typeof seatNow>> } | { error: string }> => {
		try {
			return { seat: await seatNow(ctx) };
		} catch (error) {
			return { error: messageOf(error) };
		}
	};

	/** The clause a displacement owes, sent through this extension's bus seam. */
	const tell = (
		ctx: ExtensionContext,
		displaced: SeatLease | undefined,
		taker: string,
		namer: SeatNamer,
	): Promise<string> => tellDisplaced((to, text) => deps.notify(ctx, to, text), displaced, taker, namer);

	return {
		isEnabled: () => seated,
		situation: () => aside,
		acquire: async (ctx, options = {}) => {
			const found = await seatOr(ctx);
			if ("error" in found) {
				return { kind: "refused", text: `seat: the board could not be read (${found.error}).` };
			}
			const { board, holder, read } = found.seat;
			// A host that reports no id holds no seat: one sentence rather than a lease nobody can address.
			if (holder === undefined) return { kind: "refused", text: `seat: ${NO_ID_REFUSAL}` };
			const now = deps.now();
			// A lease this session still holds is renewed rather than taken: a door a person may send twice
			// must not mean the opposite of itself the second time, and a lead that keeps working past half
			// the term says so by asking again.
			if (read.kind === "lease" && sameSeat(read.lease.holder, holder)) {
				const again = await renewSeat({ ...board, now, holder });
				const namer = await namerOf(ctx);
				return again.ok
					? { kind: "renewed", text: renewedLine(again.lease as SeatLease, namer, now) }
					: { kind: "refused", text: `seat: ${refusalLine(again.refusal, namer, now)}.` };
			}
			// The seat is a role over a member, and the membership is its own door (#1133): `/lead` takes no
			// roster in and gives none back, so a session on no team is refused here rather than joined
			// behind its back.
			if (!(await deps.onTeam(ctx).catch(() => false))) {
				return { kind: "refused", text: `seat: not taken — ${NO_TEAM_REFUSAL}` };
			}
			// The record first, the tools after it: a take that is refused must not have narrowed a
			// session that then holds nothing.
			const answer = await takeSeat({ ...board, now, holder, steal: options.steal === true });
			const namer = await namerOf(ctx);
			if (!answer.ok) {
				await apply(false, ctx);
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			await apply(true, ctx);
			aside = undefined;
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did: the seat it wrote, and who it told.
			return { kind: "taken", text: `${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},
		drop: async (ctx) => {
			const was = seated;
			const found = await seatOr(ctx);
			if ("error" in found) {
				await apply(false, ctx);
				return { was: false };
			}
			const { board, holder, read } = found.seat;
			// A session with no id holds nothing to drop: the record, if any, is somebody else's business.
			const mine = holder !== undefined && read.kind === "lease" && sameSeat(read.lease.holder, holder);
			const answer =
				holder === undefined ? { ok: true as const } : await dropSeat({ ...board, now: deps.now(), holder });
			// A refusal leaves the record where it is, but this session is still not the seat: the
			// mode follows this session, and the record is the next holder's business.
			aside = read.kind === "lease" && !mine ? holderText(read.lease, await namerOf(ctx), deps.now()) : undefined;
			await apply(false, ctx);
			// The seat goes back and nothing else moves: membership is `/team join`'s and `/team leave`'s,
			// and a drop that changed it was one door doing two jobs (#1133).
			return { was: answer.ok && was };
		},
		reconcile: async (ctx) => {
			const branch = lastModeState(ctx.sessionManager.getBranch());
			// Plan mode's guarantee is the stronger one: a branch that is planning is not a seat, and
			// the lease waits — leaving plan re-arms the same record on the next turn.
			if (branch.mode === "plan") {
				aside = undefined;
				await apply(false, ctx);
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				aside = `the board could not be read (${found.error}), so no session holds the seat`;
				await apply(false, ctx);
				return;
			}
			const { board, holder, read } = found.seat;
			const now = deps.now();
			const lease = read.kind === "lease" ? read.lease : undefined;
			const mine = lease !== undefined && holder !== undefined && sameSeat(lease.holder, holder);
			// A lease this session still owns is the seat, lapsed or not: nobody took it, and an idle
			// turn is the moment to say so by renewing rather than by standing down. Anyone else's is
			// not this session's seat, and a record nobody wrote is none.
			let next = mine;
			if (lease !== undefined && mine && holder !== undefined && lease.leaseUntil - now < RENEW_AFTER_MS) {
				const again = await renewSeat({ ...board, now, holder });
				// A renewal that failed is the store's answer, not this session's hope: it stands down.
				next = again.ok;
			}
			if (read.kind === "unreadable") next = false;
			aside =
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, await namerOf(ctx), now)
						: undefined;
			// A lead nobody can address is not a lead (#1067), and the record is now the session's own
			// business: a lease whose holder has left the team stands down here rather than holding an
			// office nobody can mail (#1133).
			if (next && !(await deps.onTeam(ctx).catch(() => false))) {
				aside = `this session is on no team, and the seat is a role over one — ${NO_TEAM_REFUSAL}`;
				next = false;
			}
			await apply(next, ctx);
		},
		refusal: async (toolName, input) => {
			if (!seated) return undefined;
			// The one write the seat sanctions: a card's plan file, whose verbs stay with
			// `plan`. Entering the mode itself is not the seat's move — planning strips the
			// contract and the signature the seat exists for.
			if (toolName === PLAN_TOOL) {
				const action = (input as { action?: unknown } | undefined)?.action;
				return action === "enter" ? seatCannot("entering plan mode") : undefined;
			}
			// A delegated child is forced read-only in place, the way plan mode pins it, so
			// the model cannot forget the flag; a child that cannot honour it is refused.
			if (toolName === SUBAGENT_TOOL) {
				if (!supportsReadOnlyDelegation(pi)) {
					return seatCannot(`delegating with a "${SUBAGENT_TOOL}" that cannot run read-only`);
				}
				if (typeof input === "object" && input !== null) {
					(input as Record<string, unknown>)[SUBAGENT_READ_ONLY_PARAM] = true;
				}
				return undefined;
			}
			// The seat has no shell: repository reads are the `git` tool's, and the tool-set filter
			// has already hidden this one. The sentence names both the reader and the hatch.
			if (toolName === BASH_TOOL) {
				return "The seat is coordination: `git` reads the repository; `/lead drop` gives the tools back before running a shell.";
			}
			// The class decides, and a tool with no row is a gap rather than a default: the seat is a
			// role admission, so a name nobody classified cannot be admitted by its own testimony.
			const kind = policy.classOf(toolName, input);
			if (kind === undefined) return seatCannot(`using "${toolName}", which has no effect class`);
			if (!policy.admits(toolName, input)) return seatCannot(`using "${toolName}", a ${kind}-class tool`);
			return undefined;
		},
	};
}

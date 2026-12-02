/**
 * Lead mode: a session holds the board's role, and the role is a lease in the store.
 *
 * The seat used to be the page's: `/board` served one, and `reconcile` asked whether this process
 * still did (`session.serving()`), so a closed tab stood the lead down and a crashed process left
 * the question unanswerable. It is now a record — `<board>/seat.json`, `lib/workflow/seat-lease.ts`
 * — and this runtime is the only thing that reads it on a turn's behalf:
 *
 * - `acquire` puts the session on the team when it has no record, takes the seat, and narrows the
 *   tool set; a take on a lease this session already holds is a renewal, never a stand-down. `drop`
 *   gives the seat back, and the membership only where this mode was what created it — the page is a
 *   view again: opening or closing one changes no grant.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through. It reads the store and
 *   writes the branch entry (`lead-mode`) to match, so the entry is this session's *view* of the
 *   seat and `holdsSeat` still answers every synchronous door. A session that holds the lease
 *   renews it once two thirds of the term are spent, which is the heartbeat that keeps a working lead seated
 *   and lets a dead one's seat fall free. It also puts a seated session back on the team when the
 *   bus has no record of it, which is the half a `/resume` would otherwise lose.
 * - A lease this build cannot read, or somebody else's, is **no seat**: the tool set comes back and
 *   the branch says so. Nothing here guesses at a record it could not read.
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
 * A lease carrying `work` is the same seat **not** narrowed: the tools come back, `refusal` answers
 * nothing, and the card's own gates carry the work. The grant is the permission the narrowing was
 * standing in for, so it is one standing with two consequences and never a second role.
 *
 * This is a guard rail, not a sandbox: the seat stops accidents and keeps the session's attention
 * on the round, and the card's own gates — a claim refuses a held path,
 * `done` needs a merge — carry the enforcement.
 *
 * The runtime is loaded with `import()` by the extension, so a session that never serves a page
 * pays nothing for it; `reconcile` runs on the first turn of a session whose branch already says
 * `lead`, which is why a `/resume` re-applies the seat without registration importing any of this.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { SeatStanding } from "../../lib/board/contract.ts";
import { messageOf } from "../../lib/core/errors.ts";
import { type TeammateRow, wordFor } from "../../lib/team/teammate.ts";
import { modeRefusal } from "../../lib/host/mode-entry.ts";
import { LEAD_MODE_ENTRY_TYPE, lastModeState } from "../../lib/host/mode-state.ts";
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
import type { LeaveFacts } from "../../lib/workflow/leave.ts";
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

/** What giving the seat back answered, as facts: the door that prints them decides the words. */
export interface LeaveAnswer {
	/** Whether this session held the seat, so the door knows the mode was on. */
	was: boolean;
	/**
	 * What the leave did, when the mode's own join is what put this session on the team. Absent when
	 * the roster is the one the mode found, which it leaves alone; a `blocked` answer here is a leave
	 * a card refused **after** the seat was already given back.
	 */
	facts?: LeaveFacts;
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
	 * Join the team when there is no record, then take the lease: narrow the tool set, publish the
	 * chip, record it on the branch. A lease this session already holds is renewed rather than taken,
	 * and another session's is refused — the seat is never taken from a live peer by a mode switch.
	 */
	acquire(ctx: ExtensionContext): Promise<TakeAnswer>;
	/**
	 * Give it back: the lease and the tool set first, then the team — the record, its claims and the
	 * slot — and only where this mode's own join is what put this session on it.
	 */
	drop(ctx: ExtensionContext): Promise<LeaveAnswer>;
	/**
	 * Adopt what the store says: the door every turn, `/tree` and `/resume` ask, so the mode cannot
	 * outlive the lease and the branch cannot outlive the store.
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
	/**
	 * What the seat is doing, as the lease and the branch say it: `held` narrows the tools, `working`
	 * does not, and `undefined` is a session without the seat.
	 */
	let standing: SeatStanding | undefined;
	/** Whether the envelope is engaged now, which is its `narrow` and the tools moved for it. */
	let narrowed = false;
	// Tools this leave has to put back; a branch carries the list it hid, so a resumed
	// seat restores the user's set rather than the mode's own.
	let removed: string[] = [];
	/** The store's last word on a seat this session does not hold, for the turn line. */
	let aside: string | undefined;

	/** The standing a lease means: the seat, and whether its grant says it works. */
	const standingOf = (lease: SeatLease | undefined): SeatStanding | undefined =>
		lease === undefined ? undefined : lease.work === true ? "working" : "held";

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
	 */
	const envelopeOf = async (ctx: ExtensionContext): Promise<Envelope> => {
		const member = await deps.onTeam(ctx).catch(() => false);
		if (!member) return { narrow: false };
		return { narrow: !(await deps.working(ctx).catch(() => false)) };
	};

	const setStatus = (ctx: ExtensionContext): void => {
		ctx.ui.setStatus(STATUS_KEYS.leadMode, standing === undefined ? undefined : `${GLYPHS.lead} lead`);
	};

	/**
	 * Make the mode this value: the tool set, the chip, and the branch entry that every synchronous
	 * door reads.
	 *
	 * The entry is written whenever it disagrees with the answer — not only when this process's own
	 * flag moved — because a `/resume` starts with the flag off and a branch that still says `lead`,
	 * and a reconcile that left that entry alone would let `holdsSeat` speak for a seat the store
	 * has taken away.
	 */
	/**
	 * Make the mode this standing: the tool set, the chip, and the branch entry that every synchronous
	 * door reads.
	 *
	 * The entry is written whenever it disagrees with the answer — not only when this process's own
	 * flag moved — because a `/resume` starts with the flag off and a branch that still says `lead`,
	 * and a reconcile that left that entry alone would let `holdsSeat` speak for a seat the store
	 * has taken away.
	 *
	 * The grant rides the same door. A session holding an `execute` card keeps a peer's tools; one that
	 * holds nothing — the seat's holder included — keeps the readers. The chip, the renewal and the lead
	 * doors are the seat's, not the narrowing's.
	 */
	const apply = async (
		next: SeatStanding | undefined,
		ctx: ExtensionContext,
		options: { reAdd?: boolean } = {},
	): Promise<void> => {
		const branch = lastModeState(ctx.sessionManager.getBranch());
		const { narrow } = await envelopeOf(ctx);
		if (narrow && !narrowed) {
			// A branch that already holds the seat carries the set it hid; a fresh acquisition hides
			// the one that is there now, which is the user's own.
			removed = branch.mode === "lead" ? [...(branch.removed ?? [])] : tools.capture();
			tools.enter();
			narrowed = true;
		} else if (!narrow && narrowed) {
			// The tools come back when the seat stops narrowing — a stand-down, or the grant that says this
			// seat works. A stand-down the host caused (a `/tree` onto another branch) re-adds nothing,
			// because that branch's set is already there; a grant that turned on always restores. The list
			// stays while the mode does, so a withdrawal hides the same tools again.
			tools.leave(removed, { reAdd: next === undefined ? (options.reAdd ?? branch.mode === "lead") : true });
			if (next === undefined) removed = [];
			narrowed = false;
		}
		standing = next;
		// Written every time the branch disagrees, and never "once per process": a `/tree` back to a
		// branch that named the seat before it was dropped restores exactly that disagreement, and the
		// only repair is this write — a process-level memory of what it announced would suppress the
		// one case the entry exists for. A write the host accepted changes the branch, so the next
		// pass finds nothing to say; one that did not land is retried on the next turn, which is the
		// behaviour a lost write wants.
		// `joined` is this mode's own footprint: the record it created, which `drop` gives back. It rides
		// the entry rather than the bus because it is the mode's fact — a `/resume` and a `/tree` carry it
		// with the branch, and a record the mode did not create is one a drop must leave alone.
		const says = branch.mode === "lead";
		const granted = branch.work === true;
		if (says !== (next !== undefined) || (next !== undefined && granted !== (next === "working"))) {
			pi.appendEntry(
				LEAD_MODE_ENTRY_TYPE,
				(next === undefined
					? { enabled: false }
					: { enabled: true, removed, ...(next === "working" ? { work: true } : {}) }) satisfies {
					enabled: boolean;
					removed?: string[];
					work?: boolean;
				},
			);
		}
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
		isEnabled: () => standing !== undefined,
		situation: () => aside,
		acquire: async (ctx) => {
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
			// `/lead` takes the coordination seat: a grant is asked for at the `board seat work` verb.
			await apply("held", ctx);
			const answer = await takeSeat({ ...board, now, holder });
			const namer = await namerOf(ctx);
			if (!answer.ok) {
				await apply(undefined, ctx, { reAdd: true });
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			aside = undefined;
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did: the seat it wrote, and who it told.
			return { kind: "taken", text: `${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},
		drop: async (ctx) => {
			const was = standing !== undefined;
			const found = await seatOr(ctx);
			if ("error" in found) {
				await apply(undefined, ctx);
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
			await apply(undefined, ctx, { reAdd: true });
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
				await apply(undefined, ctx);
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				aside = `the board could not be read (${found.error}), so no session holds the seat`;
				await apply(undefined, ctx);
				return;
			}
			const { board, holder, read } = found.seat;
			const now = deps.now();
			const lease = read.kind === "lease" ? read.lease : undefined;
			const mine = lease !== undefined && holder !== undefined && sameSeat(lease.holder, holder);
			// A lease this session still owns is the seat, lapsed or not: nobody took it, and an idle
			// turn is the moment to say so by renewing rather than by standing down. Anyone else's is
			// not this session's seat, and a record nobody wrote is none.
			let next: SeatStanding | undefined = mine ? standingOf(lease) : undefined;
			if (lease !== undefined && mine && holder !== undefined && lease.leaseUntil - now < RENEW_AFTER_MS) {
				const again = await renewSeat({ ...board, now, holder });
				// A renewal that failed is the store's answer, not this session's hope: it stands down.
				next = again.ok ? standingOf(again.lease) : undefined;
			}
			if (read.kind === "unreadable") next = undefined;
			aside =
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, await namerOf(ctx), now)
						: undefined;
			// A lead nobody can address is not a lead (#1067), and the record is now the session's own
			// business: a lease whose holder has left the team stands down here rather than holding an
			// office nobody can mail (#1133).
			if (next !== undefined && !(await deps.onTeam(ctx).catch(() => false))) {
				aside = `this session is on no team, and the seat is a role over one — ${NO_TEAM_REFUSAL}`;
				next = undefined;
			}
			await apply(next, ctx);
		},
		refusal: async (toolName, input) => {
			// A working seat is not narrowed: it holds a peer's tools, and the card's own gates are what
			// bound it (`extensions/board/write-gate.ts`). Only the coordination seat refuses here.
			if (standing !== "held") return undefined;
			// The one write the seat sanctions: a card's plan file, whose verbs stay with
			// `plan`. Entering the mode itself is not the seat's move — planning strips the
			// contract and the signature the seat exists for.
			if (toolName === PLAN_TOOL) {
				const action = (input as { action?: unknown } | undefined)?.action;
				return action === "enter" ? modeRefusal("lead", "entering plan mode") : undefined;
			}
			// A delegated child is forced read-only in place, the way plan mode pins it, so
			// the model cannot forget the flag; a child that cannot honour it is refused.
			if (toolName === SUBAGENT_TOOL) {
				if (!supportsReadOnlyDelegation(pi)) {
					return modeRefusal("lead", `delegating with a "${SUBAGENT_TOOL}" that cannot run read-only`);
				}
				if (typeof input === "object" && input !== null) {
					(input as Record<string, unknown>)[SUBAGENT_READ_ONLY_PARAM] = true;
				}
				return undefined;
			}
			// The seat has no shell: repository reads are the `git` tool's, and the tool-set filter
			// has already hidden this one. The sentence names both the reader and the hatch.
			if (toolName === BASH_TOOL) {
				return "Lead mode holds the seat: `git` reads the repository; `/lead drop` gives the tools back before running a shell.";
			}
			// The class decides, and a tool with no row is a gap rather than a default: the seat is a
			// role admission, so a name nobody classified cannot be admitted by its own testimony.
			const kind = policy.classOf(toolName, input);
			if (kind === undefined) return modeRefusal("lead", `using "${toolName}", which has no effect class`);
			if (!policy.admits(toolName, input)) return modeRefusal("lead", `using "${toolName}", a ${kind}-class tool`);
			return undefined;
		},
	};
}

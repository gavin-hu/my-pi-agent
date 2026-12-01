/**
 * Lead mode: a session holds the board's role, and the role is a lease in the store.
 *
 * The seat used to be the page's: `/board` served one, and `reconcile` asked whether this process
 * still did (`session.serving()`), so a closed tab stood the lead down and a crashed process left
 * the question unanswerable. It is now a record — `<board>/seat.json`, `lib/workflow/seat-lease.ts`
 * — and this runtime is the only thing that reads it on a turn's behalf:
 *
 * - `acquire` puts the session on the team when it has no record, takes the lead's name and then the
 *   lease, and narrows the tool set; a take on a lease this session already holds is a renewal, never
 *   a stand-down. `drop` gives the seat and the name back, and the membership only where this mode
 *   was what created it — the page is a view again: opening or closing one changes no grant.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through. It reads the store and
 *   writes the branch entry (`lead-mode`) to match, so the entry is this session's *view* of the
 *   seat and `holdsSeat` still answers every synchronous door. A session that holds the lease
 *   renews it once half the term is spent, which is the heartbeat that keeps a working lead seated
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
 * This is a guard rail, not a sandbox: the seat stops accidents and keeps the session's attention
 * on the round, and the card's own gates — a sign needs the lead, a claim refuses a held path,
 * `done` needs a merge — carry the enforcement.
 *
 * The runtime is loaded with `import()` by the extension, so a session that never serves a page
 * pays nothing for it; `reconcile` runs on the first turn of a session whose branch already says
 * `lead`, which is why a `/resume` re-applies the seat without registration importing any of this.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../lib/errors.ts";
import { type TeammateRow, wordFor } from "../../lib/team/teammate.ts";
import { modeRefusal } from "../../lib/mode-entry.ts";
import { LEAD_MODE_ENTRY_TYPE, lastModeState } from "../../lib/mode-state.ts";
import { createRolePolicy, EFFECTS, ROLES, type RolePolicy, supportsReadOnlyDelegation } from "../../lib/policy.ts";
import { sameWord } from "../../lib/session/who.ts";
import { BASH_TOOL, GIT_TOOL, PLAN_TOOL, SUBAGENT_READ_ONLY_PARAM, SUBAGENT_TOOL } from "../../lib/tool-names.ts";
import { createToolSetFilter } from "../../lib/tool-set.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import type { TeamState } from "../../lib/workflow/join.ts";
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

/** What naming this session did: why it did not land, and who it displaced when it did. */
export interface NameAttempt {
	/** The take refused the name; nothing was written. */
	refused?: string;
	/** The name this session took from somebody, who is owed a notice. */
	displaced?: string;
}

/**
 * What the seat needs from the session around it.
 *
 * The runtime owns the role, not the board: where the lease lies and who this session is are the
 * session's facts, handed in so a suite drives the runtime without a repository.
 */
export interface LeadDeps {
	/** The board a call works on: its directory, its write lock's directory, and the name a lead writes as. */
	board(cwd: string): Promise<{ dir: string; lockDir: string; lead: string }>;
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
	 * Give this session the name `to`, answering why it did not land when it could not, and who it
	 * displaced when it did. `take` displaces a live holder of that name.
	 *
	 * The name travels with the seat: a sign is decided by the name, so a seat under another one is a
	 * lead that cannot sign — which is why the name is taken before the lease. `to` absent is the other
	 * direction: a bare take, which keeps the word this session wears unless the seat's own name is all
	 * it has, and draws a free one instead. Nothing is remembered to put back — the record carries the
	 * name, so a stand-down asks again rather than restoring a ticket.
	 */
	name(ctx: ExtensionContext, to?: string): Promise<NameAttempt>;
	/**
	 * Put this session on the team, or answer why it could not be. `undefined` is nothing to do: a
	 * board with no bus behind it keeps a solo seat, and a session the bus already holds is not asked
	 * again — the seam decides that, from the roster, rather than this runtime guessing.
	 *
	 * The join is the seat's precondition: a lead nobody can address cannot be mailed, listed or
	 * assigned to, and every gate that writes a card reads this one record. An answer rather than
	 * `undefined` is this call's own join landing, which is the fact `drop` restores.
	 */
	join(ctx: ExtensionContext): Promise<TeamState | undefined>;
	/** Get this session off the team: the bus's record, the claims it held and the slot it stood in. */
	leave(ctx: ExtensionContext): Promise<LeaveFacts>;
	/** The one notice a displacement owes: a reason when it did not land, `undefined` when it did. */
	notify(ctx: ExtensionContext, to: string, text: string): Promise<string | undefined>;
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
	 * Join the team when there is no record, take the lead's name and then the lease: narrow the tool
	 * set, publish the chip, record it on the branch. A lease this session already holds is renewed
	 * rather than taken, and another session's is refused — the seat is never taken from a live peer
	 * by a mode switch.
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

export function createLeadRuntime(pi: ExtensionAPI, deps: LeadDeps): LeadRuntime {
	const policy: RolePolicy = createRolePolicy(ROLES.seat, { guidance: LEAD_GUIDANCE });
	const tools = createToolSetFilter(pi, policy, MODE_TOOLS);
	let enabled = false;
	// Tools this leave has to put back; a branch carries the list it hid, so a resumed
	// seat restores the user's set rather than the mode's own.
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

	const setStatus = (ctx: ExtensionContext): void => {
		ctx.ui.setStatus(STATUS_KEYS.leadMode, enabled ? `${GLYPHS.lead} lead` : undefined);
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
	const apply = (next: boolean, ctx: ExtensionContext, options: { reAdd?: boolean; joined?: boolean } = {}): void => {
		const branch = lastModeState(ctx.sessionManager.getBranch());
		if (next && !enabled) {
			// A branch that already holds the seat carries the set it hid; a fresh acquisition hides
			// the one that is there now, which is the user's own.
			removed = branch.mode === "lead" ? [...(branch.removed ?? [])] : tools.capture();
		}
		enabled = next;
		if (next) tools.enter();
		else {
			// A stand-down this session asked for brings its own tools back; one the host caused (a
			// `/tree` onto another branch) re-adds nothing, because that branch's set is already there.
			tools.leave(removed, { reAdd: options.reAdd ?? branch.mode === "lead" });
			removed = [];
		}
		// Written every time the branch disagrees, and never "once per process": a `/tree` back to a
		// branch that named the seat before it was dropped restores exactly that disagreement, and the
		// only repair is this write — a process-level memory of what it announced would suppress the
		// one case the entry exists for. A write the host accepted changes the branch, so the next
		// pass finds nothing to say; one that did not land is retried on the next turn, which is the
		// behaviour a lost write wants.
		// `joined` is this mode's own footprint: the record it created, which `drop` gives back. It rides
		// the entry rather than the bus because it is the mode's fact — a `/resume` and a `/tree` carry it
		// with the branch, and a record the mode did not create is one a drop must leave alone.
		if ((branch.mode === "lead") !== next) {
			pi.appendEntry(
				LEAD_MODE_ENTRY_TYPE,
				(next
					? { enabled, removed, ...(options.joined === true ? { joined: true } : {}) }
					: { enabled: false }) satisfies { enabled: boolean; removed?: string[]; joined?: boolean },
			);
		}
		setStatus(ctx);
	};

	/** The store, this session's name, and the lease as it lies — one read for one door. */
	const seatNow = async (
		ctx: ExtensionContext,
	): Promise<{
		board: { dir: string; lockDir: string };
		lead: string;
		holder: SeatHolder | undefined;
		read: Awaited<ReturnType<typeof readSeat>>;
	}> => {
		const holder = await deps.holder(ctx);
		const { lead, ...board } = await deps.board(ctx.cwd);
		return { board, lead, holder, read: await readSeat(board.dir) };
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
		isEnabled: () => enabled,
		situation: () => aside,
		acquire: async (ctx) => {
			const found = await seatOr(ctx);
			if ("error" in found) {
				return { kind: "refused", text: `seat: the board could not be read (${found.error}).` };
			}
			const { board, lead, holder, read } = found.seat;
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
			// The team first: a lead nobody can reach is not a lead, and a refused join has written nothing —
			// no entry, no name, no lease — so there is no half of this call to undo.
			const joined = await deps.join(ctx);
			if (joined !== undefined && "error" in joined) {
				return { kind: "refused", text: `seat: not taken — ${joined.error}` };
			}
			// The join is this mode's own footprint, and the only fact `drop` restores: a session the bus
			// already held is the teammate this mode found, and one it recruited is its to give back.
			const made = joined !== undefined;
			// The name first, because a seat under another one cannot sign, and a refused take writes nothing:
			// the record is the thing that holds a name, so there is nothing half-applied to undo here.
			apply(true, ctx, { joined: made });
			const answered = await deps.name(ctx, lead);
			if (answered.refused !== undefined) {
				// Nothing was named, so only the mode and the tool set undo.
				apply(false, ctx, { reAdd: true });
				return { kind: "refused", text: `seat: not taken — ${answered.refused}` };
			}
			// Read after the name landed, so what a reader gets is the word the record now yields rather than
			// the tail this session wore before the take. One read for both sentences below.
			const namer = await namerOf(ctx);
			if (answered.displaced !== undefined) {
				// A name taken from a session that is still working is the one take that owes a notice, and it
				// is owed by the same seam a seat displacement uses. The sentence is `team-name.ts`'s, loaded
				// here because a session that never takes a name pays nothing for it.
				const { takenNotice } = await import("../../lib/team/name.ts");
				await deps.notify(ctx, answered.displaced, takenNotice(lead, namer(holder.id))).catch(() => "the bus refused");
			}
			const answer = await takeSeat({ ...board, now, holder });
			if (!answer.ok) {
				// No lease, so the lead's word goes back to the role: the bare take draws this session's own
				// name again, and a record left wearing the seat's name would be a lead nobody can sign for.
				await deps.name(ctx).catch(() => undefined);
				apply(false, ctx, { reAdd: true });
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			aside = undefined;
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did, in the order a reader needs it: the membership it made, the seat it wrote,
			// and who it told.
			const team = made ? `on the team as ${namer(holder.id)} · ` : "";
			return { kind: "taken", text: `${team}${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},
		drop: async (ctx) => {
			const was = enabled;
			// Read before standing down: the entry is the only record of whether this mode is what put the
			// session on the team, and the write below is the one that forgets it.
			const joined = lastModeState(ctx.sessionManager.getBranch()).joined === true;
			const found = await seatOr(ctx);
			if ("error" in found) {
				apply(false, ctx);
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
			apply(false, ctx, { reAdd: true });
			// The seat always goes back — it is what the mode is — and the roster follows only as far as this
			// mode put it there: a session the bus already held is the teammate the mode found, so a drop leaves
			// it one. A card that refuses the leave is a clause with the seat already down, which is the one
			// partial a mode may leave rather than a mode that cannot end.
			if (!joined) return { was: answer.ok && was };
			const facts = await deps.leave(ctx);
			return { was: answer.ok && was, facts };
		},
		reconcile: async (ctx) => {
			const branch = lastModeState(ctx.sessionManager.getBranch());
			// Plan mode's guarantee is the stronger one: a branch that is planning is not a seat, and
			// the lease waits — leaving plan re-arms the same record on the next turn.
			if (branch.mode === "plan") {
				aside = undefined;
				apply(false, ctx);
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				aside = `the board could not be read (${found.error}), so no session holds the seat`;
				apply(false, ctx);
				return;
			}
			const { board, lead, holder, read } = found.seat;
			const now = deps.now();
			const lease = read.kind === "lease" ? read.lease : undefined;
			const mine = lease !== undefined && holder !== undefined && sameSeat(lease.holder, holder);
			// A lease this session still owns is the seat, lapsed or not: nobody took it, and an idle
			// turn is the moment to say so by renewing rather than by standing down. Anyone else's is
			// not this session's seat, and a record nobody wrote is none.
			let next = mine;
			if (lease !== undefined && mine && holder !== undefined && lease.leaseUntil - now < RENEW_AFTER_MS) {
				next = (await renewSeat({ ...board, now, holder })).ok;
			}
			if (read.kind === "unreadable") next = false;
			aside =
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, await namerOf(ctx), now)
						: undefined;
			// The team and the name are the seat's other halves, so they move with it: the join first, because a
			// lead nobody can address is not a lead (#1067), then the name before the mode, because a seat that
			// cannot sign is not the seat. Both are given up before the mode is dropped, so a crash between the
			// two ends with neither rather than with a name that owns nothing.
			if (next) {
				const joined = await deps.join(ctx);
				// A bus that will not take the seat is not this session's seat to keep, but the lease still is:
				// the record is the authority on who leads, so the mode stays and the line says what is missing.
				if (joined !== undefined && "error" in joined) aside = `the seat's team record did not land (${joined.error})`;
				else {
					const answered = await deps.name(ctx, lead);
					if (answered.refused !== undefined) {
						aside = `the lead's name did not land (${answered.refused})`;
						next = false;
					}
				}
			} else if (holder !== undefined && sameWord((await namerOf(ctx))(holder.id), lead)) {
				// The record still wears the seat's word, and this session no longer holds it: a bare take
				// gives it up. Asked only while the record says so, because a register every turn is a file a
				// sync client fights over.
				const answered = await deps.name(ctx);
				if (answered.refused !== undefined) aside = aside ?? `the lead's name was not given up (${answered.refused})`;
			}
			apply(next, ctx);
		},
		refusal: async (toolName, input) => {
			if (!enabled) return undefined;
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

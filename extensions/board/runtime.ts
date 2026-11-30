/**
 * Lead mode: a session holds the board's role, and the role is a lease in the store.
 *
 * The seat used to be the page's: `/board` served one, and `reconcile` asked whether this process
 * still did (`session.serving()`), so a closed tab stood the lead down and a crashed process left
 * the question unanswerable. It is now a record — `<board>/seat.json`, `lib/workflow/seat-lease.ts`
 * — and this runtime is the only thing that reads it on a turn's behalf:
 *
 * - `acquire` takes the lead's name and then the lease, and narrows the tool set; `drop` gives both
 *   back; `hand` gives the lease to a peer in one write. The page is a view again: opening or closing
 *   one changes no grant.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through. It reads the store and
 *   writes the branch entry (`lead-mode`) to match, so the entry is this session's *view* of the
 *   seat and `holdsSeat` still answers every synchronous door. A session that holds the lease
 *   renews it once half the term is spent, which is the heartbeat that keeps a working lead seated
 *   and lets a dead one's seat fall free.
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
import { modeRefusal } from "../../lib/mode-entry.ts";
import { LEAD_MODE_ENTRY_TYPE, lastModeState } from "../../lib/mode-state.ts";
import { createRolePolicy, EFFECTS, ROLES, type RolePolicy, supportsReadOnlyDelegation } from "../../lib/policy.ts";
import { normalizeLabel } from "../../lib/session-label.ts";
import { BASH_TOOL, GIT_TOOL, PLAN_TOOL, SUBAGENT_READ_ONLY_PARAM, SUBAGENT_TOOL } from "../../lib/tool-names.ts";
import { createToolSetFilter } from "../../lib/tool-set.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import { notToldLine } from "../../lib/workflow/lead.ts";
import { takenNotice } from "../../lib/workflow/standing.ts";
import type { NameAnswer } from "./lead-slot.ts";
import {
	dropSeat,
	handedNotice,
	handSeat,
	holderText,
	RENEW_AFTER_MS,
	readSeat,
	renewSeat,
	type SeatHolder,
	type SeatLease,
	sameSeat,
	seatLine,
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
export const LEAD_GUIDANCE = "`/lead` gives every tool back.";

/**
 * What the seat needs from the session around it.
 *
 * The runtime owns the role, not the board: where the lease lies and who this session is are the
 * session's facts, handed in so a suite drives the runtime without a repository.
 */
export interface LeadDeps {
	/** The board a call works on: its directory, its write lock's directory, and the name a lead writes as. */
	board(cwd: string): Promise<{ dir: string; lockDir: string; lead: string }>;
	/** Who this session is, as the name a sign records and the id that outlives a rename. */
	holder(ctx: ExtensionContext): Promise<SeatHolder>;
	/**
	 * Put this session on the bus under `to`, answering why it did not land when it could not.
	 *
	 * The name travels with the seat: a sign is decided by the label, so a seat under another name is a
	 * lead that cannot sign — which is why the name is taken before the lease and given back with it.
	 * `undefined` is the bus saying it landed.
	 */
	/**
	 * Give this session the name `to`, answering why it did not land when it could not, and who it
	 * displaced when it did. `take` displaces a live holder of that name.
	 *
	 * The name travels with the seat: a sign is decided by the name, so a seat under another one is a
	 * lead that cannot sign — which is why the name is taken before the lease and given back with it.
	 */
	name(ctx: ExtensionContext, to: string, options?: { take?: boolean }): Promise<NameAnswer>;
	/** The one notice a displacement owes: a reason when it did not land, `undefined` when it did. */
	notify(ctx: ExtensionContext, to: string, text: string): Promise<string | undefined>;
	/** The session's clock, so a suite owns the lease's term. */
	now(): number;
}

/** What the runtime exposes: the mode's state, its lease verbs, and its one sentence. */
export interface LeadRuntime {
	/** Whether the seat is held right now. */
	isEnabled(): boolean;
	/**
	 * Take the lead's name and then the lease: narrow the tool set, publish the chip, record it on the
	 * branch. `steal` displaces a live holder; the ticket is the name this session is wearing now.
	 */
	acquire(ctx: ExtensionContext, options?: { steal?: boolean }): Promise<string>;
	/** Leave it: drop the lease, put the tool set back, give the name back, and answer what happened. */
	drop(ctx: ExtensionContext): Promise<{ was: boolean; leftover?: string }>;
	/** Give it to a peer in one write, and stand down. */
	hand(ctx: ExtensionContext, to: string): Promise<string>;
	/**
	 * Adopt what the store says: the door every turn, `/tree` and `/resume` ask, so the mode cannot
	 * outlive the lease and the branch cannot outlive the store.
	 */
	reconcile(ctx: ExtensionContext): Promise<void>;
	/**
	 * The one clause this session does not own, when it does not: who holds the seat, or why the
	 * record cannot be read. `undefined` while it is held here, because the line says that instead.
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
	const apply = (next: boolean, ctx: ExtensionContext, options: { reAdd?: boolean; as?: string } = {}): void => {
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
		//
		// The ticket rides the same entry: a fresh acquisition is given one by its caller, because the
		// entry has to land before the rename it protects, and a reconcile re-asserts the branch's own.
		const as = next ? (options.as ?? branch.as) : undefined;
		if ((branch.mode === "lead") !== next || (next && as !== branch.as)) {
			pi.appendEntry(
				LEAD_MODE_ENTRY_TYPE,
				(next ? { enabled, removed, ...(as === undefined ? {} : { as }) } : { enabled: false }) satisfies {
					enabled: boolean;
					removed?: string[];
					as?: string;
				},
			);
		}
		setStatus(ctx);
	};

	/** The ticket the branch carries: the name this session held before it took the seat. */
	const ticketOf = (ctx: ExtensionContext): string | undefined => lastModeState(ctx.sessionManager.getBranch()).as;

	/**
	 * Give a name back, answering why the bus kept it when it did.
	 *
	 * Best effort on purpose: the mode ends either way, because a mode a session cannot leave is a trap,
	 * and the label is a separate truth the line carries on its own.
	 */
	const unname = async (ctx: ExtensionContext, as: string | undefined): Promise<string | undefined> =>
		as === undefined ? undefined : (await deps.name(ctx, as)).refused;

	/** The store, this session's name, and the lease as it lies — one read for one door. */
	const seatNow = async (
		ctx: ExtensionContext,
	): Promise<{
		board: { dir: string; lockDir: string };
		lead: string;
		holder: SeatHolder;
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
	const tell = (ctx: ExtensionContext, displaced: SeatLease | undefined, taker: string): Promise<string> =>
		tellDisplaced((to, text) => deps.notify(ctx, to, text), displaced, taker);

	return {
		isEnabled: () => enabled,
		situation: () => aside,
		acquire: async (ctx, options = {}) => {
			const found = await seatOr(ctx);
			if ("error" in found) return `seat: the board could not be read (${found.error}).`;
			const { board, lead, holder } = found.seat;
			// The ticket is the name this session is wearing now, or the one the branch already kept from the
			// acquisition a resume is re-entering — never the lead's, which is the name being taken.
			const as = ticketOf(ctx) ?? holder.label;
			// The entry first, because it is the only thing that remembers what to undo: a crash after this
			// line leaves a branch saying "on, was tom", and the next reconcile stands it down and gives the
			// name back. The tool set narrows with it, so a refused name widens it again below.
			apply(true, ctx, { as });
			const answered = await deps.name(ctx, lead, { take: options.steal === true });
			if (answered.refused !== undefined) {
				// Nothing was renamed, so there is no name to give back: only the mode and the tool set undo.
				apply(false, ctx, { reAdd: true });
				return `seat: not taken — ${answered.refused}`;
			}
			if (answered.displaced !== undefined) {
				// A name taken from a session that is still working is the one take that owes a notice, and it
				// is owed by the same seam a seat displacement uses.
				await deps.notify(ctx, answered.displaced, takenNotice(lead, holder.label)).catch(() => "the bus refused");
			}
			const answer = await takeSeat({ ...board, now: deps.now(), holder, steal: options.steal === true });
			if (!answer.ok) {
				// No lease, so no name: the two halves are one state, which is what "not taken" means.
				const kept = await unname(ctx, as);
				apply(false, ctx, { reAdd: true });
				return `seat: ${answer.error}${kept === undefined ? "" : ` · the bus kept the name (${kept})`}`;
			}
			aside = undefined;
			const told = await tell(ctx, answer.displaced, holder.label);
			// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
			return `${seatLine(answer.lease as SeatLease, deps.now())}.${told}`;
		},
		drop: async (ctx) => {
			const was = enabled;
			const as = ticketOf(ctx);
			const found = await seatOr(ctx);
			if ("error" in found) {
				apply(false, ctx);
				return { was: false };
			}
			const { board, holder, read } = found.seat;
			const answer = await dropSeat({ ...board, now: deps.now(), holder });
			// A refusal leaves the record where it is, but this session is still not the seat: the
			// mode follows this session, and the record is the next holder's business.
			aside =
				read.kind === "lease" && !sameSeat(read.lease.holder, holder) ? holderText(read.lease, deps.now()) : undefined;
			apply(false, ctx, { reAdd: true });
			// The name goes back with the seat: a session that kept it would answer the lead's mail under a
			// name that is nobody's seat, and hold a label the next lead cannot take. A refusal to drop is
			// still no seat here, which is what the answer has always meant.
			const leftover = await unname(ctx, as);
			const held = answer.ok && was;
			return leftover === undefined ? { was: held } : { was: held, leftover };
		},
		hand: async (ctx, to) => {
			const label = normalizeLabel(to, "");
			if (label === "") return "seat: hand needs the name to hand it to.";
			const found = await seatOr(ctx);
			if ("error" in found) return `seat: the board could not be read (${found.error}).`;
			const { board, holder } = found.seat;
			const answer = await handSeat({ ...board, now: deps.now(), holder, to: { label } });
			if (!answer.ok) return `seat: ${answer.error}`;
			aside = undefined;
			const as = ticketOf(ctx);
			apply(false, ctx, { reAdd: true });
			const leftover = await unname(ctx, as);
			const reason = await deps.notify(ctx, label, handedNotice(holder.label)).catch(() => "the bus refused");
			const line =
				reason === undefined
					? `seat: ${label} · handed from ${holder.label}`
					: `seat: ${label} · handed from ${holder.label} · ${notToldLine(label, reason)}`;
			return leftover === undefined ? line : `${line} · the bus kept the name (${leftover})`;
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
			const mine = lease !== undefined && sameSeat(lease.holder, holder);
			// A lease this session still owns is the seat, lapsed or not: nobody took it, and an idle
			// turn is the moment to say so by renewing rather than by standing down. Anyone else's is
			// not this session's seat, and a record nobody wrote is none.
			let next = mine;
			if (lease !== undefined && mine && lease.leaseUntil - now < RENEW_AFTER_MS) {
				next = (await renewSeat({ ...board, now, holder })).ok;
			}
			if (read.kind === "unreadable") next = false;
			aside =
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, now)
						: undefined;
			// The name is the seat's other half, so it moves with it: taken before the mode, because a seat
			// that cannot sign is not the seat, and given back before the mode is dropped, so a crash between
			// the two ends with neither rather than with a name that owns nothing. Only the branch's ticket
			// can give it back: an entry written before this build carries none and says so rather than
			// guessing at a name to rejoin.
			if (next) {
				const answered = await deps.name(ctx, lead);
				if (answered.refused !== undefined) {
					aside = `the lead's name did not land (${answered.refused})`;
					next = false;
				}
			} else {
				const kept = await unname(ctx, branch.as);
				if (kept !== undefined) aside = aside ?? `the bus kept the lead's name (${kept})`;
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
				return "Lead mode holds the seat: `git` reads the repository; `/lead` gives the tools back before running a shell.";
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

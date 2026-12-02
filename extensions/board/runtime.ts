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
	effectOf,
	EFFECTS,
	isReadCall,
	type Judge,
	type Mode,
	pinReadOnlySubagent,
	stack,
} from "../../lib/host/policy.ts";
import { BASH_TOOL, GIT_TOOL, PLAN_TOOL, SUBAGENT_TOOL } from "../../lib/host/tool-names.ts";
import { BOARD_VERBS, CARD_VERBS, type Verbs, writeRefusal } from "../../lib/workflow/actions.ts";
import { createToolSetNarrowings } from "../../lib/host/tool-set.ts";
import { ENVELOPE_ENTRY_TYPE, readEnvelope } from "./envelope-entry.ts";
import type { EnvelopeNotice } from "./envelope-line.ts";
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

/**
 * The three names the seat's board grant would admit and the round does not keep.
 *
 * Written here because the table's rows are the tool names and these three extensions register them:
 * the memory store, the user's editor, and the review page — none of them the round's.
 */
const SEAT_DENY = ["memory", "open_path", "code_review"] as const;

/**
 * The shell's refusal, as the seat has always printed it: the reader it does hold, and the door that
 * gives the tools back. A judge's reason is the mode's own, so this sentence is not prefixed again.
 */
const SHELL_REFUSAL =
	"The seat is coordination: `git` reads the repository; `/lead drop` gives the tools back before running a shell.";

/**
 * One of the board's two tools, judged by its verb: a read verb passes, and a write verb is refused in
 * the board's own words — the sentence beside the table, not a second copy of which verbs write.
 *
 * A call whose `action` the table does not name is neither: it is not a write this record can describe,
 * and the tool's own normalization refuses it. Only the verbs are the board's to judge.
 */
function verbJudge(verbs: Verbs<string>): Judge {
	return {
		tools: [verbs.tool],
		clause: "",
		admit: (input) => {
			const action = (input as { action?: unknown } | undefined)?.action;
			if (isReadCall(verbs, input)) return undefined;
			if (!(verbs.actions as readonly unknown[]).includes(action)) return undefined;
			// The board's sentence ends where its guidance would start, so the record appends nothing twice.
			return writeRefusal(verbs, action, "").trimEnd();
		},
	};
}

/**
 * The seat as one record over the effect table: the classes its role grants (`none`, `session`,
 * `board`), the three names it declines, the four calls a class cannot read (`subagent` pinned,
 * the shell, and the board's two verb tables), no annotation door, and no appended hatch.
 *
 * `annotations: false` is the difference from plan mode, and the reason this is a role and not a
 * read-only tool gate: `readOnlyHint` is the extension's or the MCP server's testimony about itself,
 * and an admission cannot rest on the subject's word. No `tools` lookup is handed to `stack` for the
 * same reason — with the door shut there is nothing to resolve.
 *
 * The hatch is empty because every sentence this seat prints carries `/lead drop` as a clause:
 * `seatCannot` builds the line whole, and the shell's judge states its own. An appended hatch would
 * name the door twice in one refusal.
 *
 * The child's pin is handed in rather than looked up here, so the record can be built where no host
 * exists: `stack`'s `allows` is a name-level question and never runs a judge's `admit`.
 */
export function seatMode(pin: (input: unknown) => string | undefined): Mode {
	return {
		name: "seat",
		grants: ["none", "session", "board"],
		deny: SEAT_DENY,
		annotations: false,
		hatch: "",
		judges: [
			{
				tools: [SUBAGENT_TOOL],
				clause: "",
				admit: (input) => {
					const why = pin(input);
					return why === undefined
						? undefined
						: seatCannot(`delegating with a "${SUBAGENT_TOOL}" that cannot run read-only`);
				},
			},
			{ tools: [BASH_TOOL], clause: "", admit: () => SHELL_REFUSAL },
			verbJudge(BOARD_VERBS),
			verbJudge(CARD_VERBS),
		],
	};
}

/**
 * What the seat may call, derived rather than written down.
 *
 * The record's grants — `none`, `session`, `board` — plus the `subagent` it judges itself, minus the
 * three its board grant would otherwise admit and the round does not keep. A tool added to the table
 * is admitted or refused by this derivation, so no list here can drift from the record.
 */
const SEAT_ALLOWS = stack([seatMode(() => undefined)]);

/**
 * Whether the seat's set may carry a name: what the record allows, but never the shell.
 *
 * A judged name stays active so it can be judged — the child is pinned in place — while the shell is
 * judged only to word a call already in flight: the seat holds no shell, so the set never offers one.
 */
const inSeatSet = (name: string): boolean => name !== BASH_TOOL && SEAT_ALLOWS.allows(name);

export const LEAD_ALLOWED_TOOLS: readonly string[] = Object.keys(EFFECTS).filter(inSeatSet);

/** The tools the seat keeps active in both modes: its plan file's writer, and the read-only repo reader. */
const MODE_TOOLS = [PLAN_TOOL, GIT_TOOL];

/**
 * The name this extension's narrowing answers to in the host's registry.
 *
 * Several modes narrow one set, so an engagement is named by the mode that owns it — and a re-engage
 * under the same name is how a mode whose answer changed moves the set (#1154).
 */
const ENVELOPE_OWNER = "board-envelope";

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
 * What the store says about this session's cards: whether it holds `execute`, and what would lift
 * the envelope if it does not.
 */
export interface WorkAnswer {
	/** Whether this session holds a card in `execute` — the one fact that widens the envelope. */
	holding: boolean;
	/** What would widen it, when nothing does: the write the turn line names. */
	widen?: EnvelopeNotice;
}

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
	 * What the store says about this session's cards: the one read behind the envelope and its line.
	 *
	 * The envelope used to follow the seat's standing: `held` narrowed, a card restored. It follows the
	 * card now, because the seat no longer says who may write — a session writing inside the paths it
	 * claimed is the whole permission, and one holding nothing but a seat is a coordinator (#1133). The
	 * answer carries the `widen` because the turn line has to name the write that lifts the narrow, and
	 * a second read of the same cards is how a set and its explanation start disagreeing (#1157).
	 */
	work(ctx: ExtensionContext): Promise<WorkAnswer>;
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
	/** What would widen the set, as the last derive said: the turn line's notice, or none while wide. */
	narrowed(): EnvelopeNotice | undefined;
	/** Why a call is refused while holding the seat, or undefined when it may proceed. */
	refusal(toolName: string, input: unknown): Promise<string | undefined>;
}

/**
 * What one turn's envelope is: whether the tools narrow (#1133), and what the line owes when it does
 * not — the write that lifts the narrow, or the door that restores a set that came back short.
 *
 * The wide arm carries `holding` because the two ways to be wide are not the same fact: a session
 * holding an `execute` card is the one that owes a shell, and one off the team is nobody's worker.
 */
export type Envelope =
	| { readonly narrow: false; readonly holding: boolean }
	| { readonly narrow: true; readonly widen: EnvelopeNotice };

/**
 * What the seat may call, derived rather than written down.
 *
 * The record's grants — `none`, `session`, `board` — plus the `subagent` it judges itself, minus the
 * three its board grant would otherwise admit and the round does not keep. A tool added to the table
 * is admitted or refused by this derivation, so no list here can drift from the record.
 */
export function createLeadRuntime(pi: ExtensionAPI, deps: LeadDeps): LeadRuntime {
	// The gate is the record: `stack` runs the seat's judges and the class decision, so the call that
	// is refused and the line the model reads come from one body. Built once here, because the child's
	// pin probes the host's registry.
	const gate = stack([seatMode((input) => pinReadOnlySubagent(pi, input))]);
	const tools = createToolSetNarrowings(pi);
	/** Whether this session holds the seat, as the lease last said: the one fact every door reads. */
	let seated = false;
	/**
	 * What would widen the set, as the last derive said: the turn line's notice, and nothing else.
	 *
	 * Kept across a derive that could not answer — #1151's direction, that no answer is no change —
	 * because the line describes the set the session holds, not the read that most recently failed.
	 */
	let widen: EnvelopeNotice | undefined;
	/** The store's last word on a seat this session does not hold, for the turn line. */
	let aside: string | undefined;
	/**
	 * What the branch says this mode hid, as the entry last read or written.
	 *
	 * The memory a process does not take with it (#1156): a reload restores the transcript's declared
	 * set, and a fresh registry that only ever gives back what it hid returns nothing, so the session
	 * is left without the shell its card exists for. Read once — a reload raises no event to hang a
	 * read on — and then kept in step with what this process writes, so it is the branch's answer
	 * rather than a snapshot of the first turn.
	 */
	let memory: readonly string[] | undefined;
	/** Whether this process has adopted that memory: the first door that answers pays the seed. */
	let adopted = false;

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
			if (!(await deps.onTeam(ctx))) return { narrow: false, holding: false };
			const work = await deps.work(ctx);
			// A member holding nothing widens on a write, and the answer names which one — `take` when the
			// store could name none, so the line always has a move rather than a silence.
			return work.holding ? { narrow: false, holding: true } : { narrow: true, widen: work.widen ?? { kind: "take" } };
		} catch {
			return undefined;
		}
	};

	/**
	 * What the branch carries, in step with what this process hid: written only when it moved.
	 *
	 * `setActiveTools` re-declares the list to the model, and so does an entry: this is one more write
	 * per change of the set, not per turn, which is why the value is compared here rather than at the
	 * call. An entry saying `[]` is written too — the envelope stood aside, and a stale list would be
	 * a set this process gives back to a session that never earned it.
	 */
	const remember = (hidden: readonly string[]): void => {
		const was = memory ?? [];
		memory = [...hidden];
		if (was.length === hidden.length && was.every((name, index) => name === hidden[index])) return;
		pi.appendEntry(ENVELOPE_ENTRY_TYPE, { hidden: [...hidden] });
	};

	/**
	 * The notice as the line prints it: a card records an owner's id and the roster carries the word, so
	 * the one state that names somebody resolves it here — at the derive, and only then, because a
	 * notice nothing reads never pays for a roster read.
	 */
	const printed = async (notice: EnvelopeNotice, ctx: ExtensionContext): Promise<EnvelopeNotice> =>
		notice.kind === "release" ? { ...notice, owner: (await namerOf(ctx))(notice.owner) } : notice;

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
			// The memory first, and only names: a reload restores the set the last process declared and a
			// fresh registry gives back only what it hid itself, so the list a gone process wrote is the
			// one thing that makes the widening possible at all (#1156).
			memory ??= readEnvelope(ctx.sessionManager.getBranch())?.hidden ?? [];
			// Adopted on the first door that answers, and again while narrowing with nothing remembered:
			// another owner's `reset` replaces the registry's list, and the entry is the source it cannot
			// replace. The wide arm never re-adopts, so a `/tools` removal is the person's to keep.
			if (!adopted || (envelope.narrow && tools.hidden(ENVELOPE_OWNER).length === 0)) {
				tools.adopt(memory);
				adopted = true;
			}
			// This door says which rule applies; how the set is derived from every engaged mode is the
			// registry's question (#1154), so a plan mode engaged beside this one keeps its own hides.
			if (envelope.narrow) {
				widen = await printed(envelope.widen, ctx);
				tools.engage({ owner: ENVELOPE_OWNER, policy: { isAllowed: inSeatSet }, tools: MODE_TOOLS });
			} else {
				tools.disengage(ENVELOPE_OWNER);
				// A card in `execute` owes a shell, and the set is the one thing no mode can put back when the
				// memory is gone: the line names the host's door, which is the only one that adds a tool no
				// extension remembers hiding.
				widen = envelope.holding && !pi.getActiveTools().includes(BASH_TOOL) ? { kind: "tools" } : undefined;
			}
			remember(tools.hidden(ENVELOPE_OWNER));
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
		narrowed: () => widen,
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
			// The class decides, and a tool with no row is a gap rather than a default: the seat is a
			// role admission, so a name nobody classified cannot be admitted by its own testimony.
			const kind = effectOf(toolName, input);
			if (kind === undefined) return seatCannot(`using "${toolName}", which has no effect class`);
			const blocked = gate.check(toolName, input);
			if (blocked === undefined) return undefined;
			// A judge words its own refusal — the shell, the child's pin, the board's verbs — and its
			// sentence already carries the hatch. A tool the grants do not admit is refused with the
			// class the table gave it, which is the fact the model acts on.
			return gate.allows(toolName) ? blocked.reason : seatCannot(`using "${toolName}", a ${kind}-class tool`);
		},
	};
}

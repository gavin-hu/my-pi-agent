/**
 * The round's seat wiring: the lazy lead runtime, its session dependencies, the lead door and
 * `/lead`'s command. The event wiring and the lane gate read the seat's state through this
 * collaborator instead of each holding a copy of the runtime.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { actorOf, type BoardSession } from "../card/session.ts";
import { LEAD_COMMAND, leadCompletions } from "../command/board.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { LeadDoor } from "../command/lead.ts";
import type { LeadDeps, LeadRuntime } from "../lead/runtime.ts";
import { busLoaded, createDeliver } from "../session/client.ts";

/** Whether this directory is outside a git repository, and the round's one refusal sentence. */
export async function outsideGit(pi: ExtensionAPI, ctx: ExtensionContext): Promise<string | undefined> {
	const { teamGitRefusal } = await import("../board/open.ts");
	return teamGitRefusal(pi, ctx.cwd);
}

/** What the round hands the lead wiring. */
export interface RoundLeadDeps {
	session: BoardSession;
	deferred: BoardDeferred;
	activate?: (ctx: ExtensionContext) => Promise<void>;
	outsideGit(ctx: ExtensionContext): Promise<string | undefined>;
}

/** What the event wiring and shutdown read from the lead wiring. */
export interface RoundLeadWiring {
	seatHeld(ctx: ExtensionContext): Promise<LeadRuntime | undefined>;
	situation(): string | undefined;
	disarm(): void;
	/** Register `/lead`, after the round's tools and commands are in place. */
	registerCommand(): void;
}

export function createRoundLead(pi: ExtensionAPI, input: RoundLeadDeps): RoundLeadWiring {
	const { session, deferred, activate, outsideGit: outside } = input;
	// The bus seam a seat owes the team: the notice a displacement sends. One construction, so every
	// door reaches the bus the same way.
	const deliver = createDeliver(pi);

	/**
	 * What the seat needs from this session: where the lease lies, who this session is, and the bus a
	 * displacement owns a notice to. Handed in rather than reached for, so the runtime keeps no store
	 * of its own and a suite drives it without a repository.
	 */
	const leadDeps: LeadDeps = {
		board: async (cwd) => {
			const store = await session.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir() };
		},
		holder: async (ctx) => {
			// The id, and nothing else: a lease records the identity a rename cannot move, and every line that
			// prints the word resolves it from the roster at the moment it prints. The rule is `import()`ed,
			// like the runtime it belongs to, so a session that never seats pays nothing for it.
			const { seatHolderOf } = await deferred.seatLease.get();
			return seatHolderOf(await session.who(ctx, ctx.cwd));
		},
		// The word for a holder's id, from the roster the bus already keeps: one read per call that names
		// somebody, and the id's tail when the bus is off or cannot be read — a seat still reads without one.
		rows: async (ctx) => {
			const { namedRows } = await deferred.teammate.get();
			return namedRows((await session.roster(ctx.cwd)) ?? []);
		},
		notify: async (ctx, to, text) => {
			const sent = await deliver.send(ctx, { kind: "event", to, text });
			return sent.ok ? undefined : sent.error;
		},
		// Membership, the same fact the tool list and the gate read: the seat is a role over a member,
		// and a board with no bus is somebody's own work list. The answer, not a boolean: the refusal a
		// teamless door prints is worded from its cause (`runtime.ts`'s `noTeamRefusal`).
		membership: async (ctx) => (await deferred.join.get()).membershipAt(session, ctx),
		now: () => session.now(),
	};

	/**
	 * The seat, loaded on first use: `/board` taking it, or a branch that already says
	 * `lead` on the session's first turn. The runtime is `import()`ed rather than
	 * registered with, so a session that never serves a page pays nothing for the mode
	 * and the entry's registration graph keeps its size.
	 */
	let leadRuntime: LeadRuntime | undefined;
	/**
	 * The runtime, reconciled with what the branch and the page say together.
	 *
	 * Every door that reaches the runtime comes through here, so no turn or branch change can leave
	 * the mode, the tool set and the chip telling three stories: `reconcile` is the one place that
	 * decides, and it is idempotent — which is why there is no "restored once per session" note left
	 * to go stale when the branch moves under it.
	 */
	const lead = async (ctx: ExtensionContext): Promise<LeadRuntime> => {
		leadRuntime ??= (await deferred.runtime.get()).createLeadRuntime(leadDeps);
		// The store decides and the branch follows: a turn, a `/resume` and a `/tree` all come through
		// here, so a seat the store has taken away cannot outlive it in a branch entry.
		await leadRuntime.reconcile(ctx);
		return leadRuntime;
	};
	/**
	 * The seat, or undefined when the lease does not name this session.
	 *
	 * There is no branch to ask first any more (#1133): the office is `<board>/seat.json`, and the only
	 * way to know whether this session holds it is to read the record — which the runtime's reconcile
	 * does, and which is one file read per door. The runtime is still `import()`ed rather than
	 * registered with, so its modules stay outside this entry's static graph; what it costs a session
	 * that never seats is a read of a file that is not there.
	 */
	const seatHeld = async (ctx: ExtensionContext): Promise<LeadRuntime | undefined> => {
		const runtime = await lead(ctx);
		return runtime.isEnabled() ? runtime : undefined;
	};
	/**
	 * What a card this session works says about taking the seat.
	 *
	 * The seat is not a work grant: `lead.ts`'s `seatTakes` refuses a card to whoever holds it, because
	 * the session that approves a contract must not be the one that builds it. One door takes the seat —
	 * `/lead` — so the question and its sentence are the seat's own module's; this door supplies the store
	 * and the session and asks once.
	 */
	const seatBusy = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const store = await session.store(ctx.cwd);
		const me = actorOf(await session.who(ctx, ctx.cwd));
		const { seatTakeRefusal } = await deferred.seatLease.get();
		return seatTakeRefusal({ store, me });
	};
	const leadDoor: LeadDoor = {
		async withoutTeam(ctx) {
			// The two causes, in the order a reader can act on: no bus is no team to join, so the switch is the answer
			// rather than a membership nobody has. Read fresh at the keystroke, never the gate's per-turn memo (#1252).
			const { NO_BUS_REFUSAL, noTeamRefusal } = await deferred.runtime.get();
			if (!busLoaded(pi)) return { text: `lead: ${NO_BUS_REFUSAL}`, tone: "warning" };
			const answer = await leadDeps.membership(ctx).catch(() => ({ kind: "unknown", why: "unreadable" }) as const);
			if (answer.kind === "member") return undefined;
			return { text: `lead: not on the team — ${noTeamRefusal(answer)}`, tone: "warning" };
		},
		async seat(ctx) {
			// The same reconcile every door comes through, then one read of the record and one of the roster: the
			// chip is the standing truth, so a lease this session is not in force over is reported, not claimed.
			const runtime = await lead(ctx);
			const store = await session.store(ctx.cwd);
			const [{ readSeat }, { wordFor }, { seatReport }] = await Promise.all([
				deferred.seatLease.get(),
				deferred.teammate.get(),
				import("../lead/read.ts"),
			]);
			const rows = await leadDeps.rows(ctx).catch(() => []);
			return seatReport({
				seated: runtime.isEnabled(),
				read: await readSeat(store.dir),
				holder: await leadDeps.holder(ctx),
				aside: runtime.situation(),
				namer: (id) => wordFor(id, rows),
				now: session.now(),
			});
		},
		async take(ctx, options) {
			// Refused before anything is written, so a take that cannot work a card never leaves a seat whose
			// stand-down would be a partial.
			const busy = await seatBusy(ctx);
			if (busy !== undefined) return { kind: "refused", text: `lead: not taken — ${busy}` };
			// Planning strips the contract and the signature the seat exists for, so entering
			// the seat leaves plan mode first: the one cross-mode sequence the table allows.
			const { isPlanModeEnabled } = await deferred.modeState.get();
			if (isPlanModeEnabled(ctx.sessionManager.getBranch())) {
				const { requestPlanLeave } = await import("@gavin-hu/pi-bytefly/lib/host/mode-entry.ts");
				await requestPlanLeave(pi, ctx);
			}
			const answer = await (await lead(ctx)).acquire(ctx, { steal: options?.steal === true });
			// A taken or renewed seat confirms membership; joining also keeps the round's tools active.
			if (answer.kind !== "refused") await activate?.(ctx).catch(() => undefined);
			return answer;
		},
		async drop(ctx) {
			// The reconcile may have already stood the seat down — a lease another session took, a record
			// that cannot be read — so the answer says what happened, and the bus's facts ride with it.
			return (await lead(ctx)).drop(ctx);
		},
		async hand(ctx, to) {
			// One write and one notice: the lease, the roster it resolves the name from, and the bus the
			// taker is told on. The runtime reads the new holder at its next reconcile.
			const store = await session.store(ctx.cwd);
			const { handAnswer } = await import("../card/seat-answer.ts");
			return handAnswer({
				session,
				store,
				ctx,
				me: actorOf(await session.who(ctx, ctx.cwd)),
				deliver: createDeliver(pi),
				now: session.now(),
				to,
			});
		},
	};

	/** Register `/lead`, the mode's one door, because this is where the seat's door lives. */
	const registerCommand = (): void => {
		pi.registerCommand(LEAD_COMMAND, {
			description:
				"Report the board's seat, and move it: `/lead` says who holds it and for how long, `take` takes or renews it, `drop` gives it back, `steal` displaces a live holder who is told, and `hand <peer>` passes it on. The seat is a licence, not a filter — it removes no tool and refuses no call; on a `team.pen.authority: lead` board it also holds the pen.",
			getArgumentCompletions: leadCompletions,
			handler: async (args, ctx) => {
				const refused = await outside(ctx);
				if (refused !== undefined) {
					ctx.ui.notify(plainDoor(refused), "warning");
					return;
				}
				const { runLead } = await import("../command/lead.ts");
				const answer = await runLead({ door: leadDoor, ctx }, args);
				ctx.ui.notify(plainDoor(answer.text), answer.tone);
			},
		});
	};

	return {
		seatHeld,
		situation: () => leadRuntime?.situation(),
		disarm: () => leadRuntime?.disarm(),
		registerCommand,
	};
}

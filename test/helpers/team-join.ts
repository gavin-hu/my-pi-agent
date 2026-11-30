/**
 * The `/team` command's cases' shared harness: a fake join, the door, and the slots a case writes.
 *
 * Two suites read this — `join.test.ts` for the words a person types, `standing.test.ts` for the
 * slot those words take — so the harness lives here rather than in one of them: the shared-helper
 * guard refuses a body two test files carry, and a suite that re-declared its own `joinCommand`
 * would be exactly that drift.
 */

import { type Deliver, type JoinResult, type TeamJoin, type TeamJoinInput } from "../../lib/session-tool.ts";
import { takeStanding, retireStanding } from "../../lib/workflow/standing.ts";
import { TEAM_COMMAND, registerCommands } from "../../extensions/team/commands.ts";
import { boardHarness } from "./board.ts";
import { writeBusRecord } from "./bus.ts";
import { createFakePi, type FakePiOptions } from "./fakes.ts";

/** A team join that records what it was asked and answers with `answer`. */
export function fakeTeam(
	answer: (label: string | undefined) => JoinResult = (label) => ({
		ok: true,
		label: label ?? "billing-lead",
		watching: { armed: true, wake: false },
	}),
) {
	const labels: Array<string | undefined> = [];
	const inputs: TeamJoinInput[] = [];
	const wakes: Array<boolean | undefined> = [];
	const team: TeamJoin = {
		join: async (_ctx, input = {}) => {
			labels.push(input.label);
			inputs.push(input);
			wakes.push(input.wake);
			return answer(input.label);
		},
	};
	return { team, labels, inputs, wakes };
}

/** The `/team` command over one harness, with the join and the notice send injected. */
export function joinCommand(
	board: ReturnType<typeof boardHarness>,
	team?: TeamJoin,
	host: FakePiOptions = {},
	deps: { deliver?: Deliver } = {},
) {
	const fake = createFakePi(host);
	registerCommands(fake.pi, board.runtime, { ...(team === undefined ? {} : { team }), ...deps });
	const command = fake.commands.get(TEAM_COMMAND);
	if (!command) throw new Error("the team command was not registered");
	return command;
}

/** A deliver that records what was sent, and answers that it landed. */
export function fakeDeliver(sent: Array<{ to: string; text: string }>): Deliver {
	return {
		send: async (_ctx, input) => {
			sent.push({ to: input.to, text: input.text });
			return { ok: true, delivered: [input.to], failed: [] };
		},
		peers: async () => undefined,
	};
}

/** Put `labels` on this repository's bus, the way another session's join would. */
export async function heldLabels(
	board: ReturnType<typeof boardHarness>,
	labels: readonly string[],
	now: number,
): Promise<void> {
	const dir = await board.runtime.busDir(board.cwd);
	for (const label of labels) writeBusRecord(dir, { id: `s-${label}`, label, lastSeen: now });
}

/** A slot on this board, held by `holder`, written the way a join writes one. */
export async function heldSlot(
	board: ReturnType<typeof boardHarness>,
	label: string,
	holder: string,
	now: number,
): Promise<void> {
	const store = await board.runtime.store(board.cwd);
	const taken = await takeStanding({
		dir: store.dir,
		lockDir: store.lockDir(),
		now,
		label,
		holder: { id: `s-${holder}`, label: holder },
		roster: undefined,
		grants: [],
	});
	if (!taken.ok) throw new Error(taken.error);
}

/** A slot a person retired, written the way the lead's verb writes it. */
export async function retiredSlot(
	board: ReturnType<typeof boardHarness>,
	label: string,
	why: string,
	ask: string,
	now: number,
): Promise<void> {
	const store = await board.runtime.store(board.cwd);
	const retired = await retireStanding({ dir: store.dir, lockDir: store.lockDir(), now, label, why, ask, roster: [] });
	if (!retired.ok) throw new Error(retired.error);
}

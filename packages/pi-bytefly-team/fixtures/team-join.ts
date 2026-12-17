/**
 * The `/team` command's cases' shared harness: a fake join, the door, and the names a case writes.
 *
 * Two suites read this — `join.test.ts` for the words a person types, `standing.test.ts` for the name
 * those words take — so the harness lives here rather than in one of them: the shared-helper guard
 * refuses a body two test files carry, and a suite that re-declared its own `joinCommand` would be
 * exactly that drift. A name lives on a session's record since #1099, so a case writes records and a
 * retirement, and no directory of slots.
 */

import { registerCommands, TEAM_COMMAND } from "@gavin-hu/pi-bytefly-team/extensions/team/member/commands.ts";
import { readRoster } from "@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts";
import { teammateOf } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import {
	type Deliver,
	type Register,
	type Registered,
	type RegisterInput,
} from "@gavin-hu/pi-bytefly-team/extensions/team/session/client.ts";
import { retireName } from "@gavin-hu/pi-bytefly-team/extensions/team/roster/team-retired.ts";
import { boardHarness } from "./board.ts";
import { registeredRecord, writeBusRecord, writeJoinedRecord } from "../../../test/helpers/bus.ts";
import { createFakePi, type FakePiOptions } from "../../../test/helpers/fakes.ts";
import { teamDeferred } from "./team.ts";

/**
 * A team register that records what it was asked, and writes the record a real one would.
 *
 * A register names nothing (#1098): it asks for a watch and hands over a details block, so the name a
 * session wears is inside the block a case can assert (#1099). Given a board, the fake writes the row
 * the bus would have written — which is what a later `who` reads, and what makes a line's pool real.
 */
export function fakeTeam(
	board?: ReturnType<typeof boardHarness>,
	answer: (wake: boolean | undefined) => Registered = () => ({
		ok: true,
		record: registeredRecord("billing-lead"),
	}),
) {
	const inputs: RegisterInput[] = [];
	const wakes: Array<boolean | undefined> = [];
	const team: Register = {
		register: async (_ctx, input = {}) => {
			inputs.push(input);
			wakes.push(input.wake);
			const answered = answer(input.wake);
			if (board === undefined || !answered.ok) return answered;
			const name = nameOfPatch(input.details);
			writeJoinedRecord(await board.runtime.busDir(board.cwd), {
				id: "s-lead",
				label: name ?? "s-lead",
				lastSeen: board.now,
				...(name === undefined ? {} : { details: { team: { name } } }),
			});
			return {
				...answered,
				record: {
					...answered.record,
					label: name ?? answered.record.label,
					...(name === undefined ? {} : { details: { team: { name } } }),
				},
			};
		},
	};
	return { team, inputs, wakes };
}

/** The name a details patch carries, which is the half of the block this fixture reads back. */
function nameOfPatch(details: RegisterInput["details"]): string | undefined {
	const team = details?.team;
	if (typeof team !== "object" || team === null) return undefined;
	const name = (team as { name?: unknown }).name;
	return typeof name === "string" && name !== "" ? name : undefined;
}

/** The `/team` command over one harness, with the join and the notice send injected. */
export function joinCommand(
	board: ReturnType<typeof boardHarness>,
	team?: Register,
	host: FakePiOptions = {},
	deps: { deliver?: Deliver } = {},
) {
	const fake = createFakePi(host);
	registerCommands(
		fake.pi,
		{ ...board.runtime, defer: teamDeferred() },
		{ ...(team === undefined ? {} : { team }), ...deps, defer: teamDeferred() },
	);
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

/** Put `names` on this repository's bus, the way another session's join would. */
export async function heldNames(
	board: ReturnType<typeof boardHarness>,
	names: readonly string[],
	now: number,
): Promise<void> {
	const dir = await board.runtime.busDir(board.cwd);
	for (const name of names) {
		writeBusRecord(dir, { id: `s-${name}`, label: name, lastSeen: now, details: { team: { name } } });
	}
}

/** The names this board's records carry, the way the round reads them. */
export async function heldNamesOnBus(board: ReturnType<typeof boardHarness>): Promise<string[]> {
	const roster = await readRoster(await board.runtime.busDir(board.cwd));
	return (roster ?? []).flatMap((row) => teammateOf(row.details)?.name ?? []);
}

/** A name on this board, worn by `holder`, written the way a join writes one. */
export async function heldName(
	board: ReturnType<typeof boardHarness>,
	name: string,
	holder: string,
	now: number,
): Promise<void> {
	const dir = await board.runtime.busDir(board.cwd);
	writeBusRecord(dir, { id: `s-${holder}`, label: name, lastSeen: now, details: { team: { name } } });
}

/** A name a person retired, written the way the lead's verb writes it. */
export async function retiredName(
	board: ReturnType<typeof boardHarness>,
	label: string,
	why: string,
	ask: string,
	now: number,
): Promise<void> {
	const store = await board.runtime.store(board.cwd);
	const retired = await retireName({ dir: store.dir, lockDir: store.lockDir(), now, label, why, ask, worn: [] });
	if (!retired.ok) throw new Error(retired.error);
}

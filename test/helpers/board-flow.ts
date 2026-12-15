/**
 * Driving a card through the board's gates, for the tests that are not about the gates.
 *
 * A card cannot reach `execute` without the lead's approval, and cannot be finished without the
 * lead's spot-check, so a suite that wants a card in a lane would otherwise repeat four
 * operations — and repeat them slightly differently. The helpers here perform exactly what the
 * tool does, through `store.mutate`, so a test that seeds a board cannot seed a state the rules
 * would refuse. Both signatures are the person at the keyboard's, which is the one actor no board
 * has to be configured to accept; a suite that means a session's signature drives the tool
 * instead. The plan proof is the one fact a helper cannot mint for the tool: a suite that seeds
 * here and then drives `card resume` passes `planPath` inside its own plan directory, because the
 * tool re-checks that the file is there.
 */

import { isPerson, personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { DEFAULT_WIP, effectiveAuthority, MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";

/**
 * A store whose per-session cap is out of the way.
 *
 * A fixture that seeds a whole board moves several cards under one owner, which the one-card rule
 * refuses. The rule is `one-card.test.ts`'s subject; every other suite takes this store.
 */
export function permissiveStore(dir: string, options: Parameters<typeof createStore>[1] = {}) {
	const config = options.config ?? boardConfig({ wip: { ...DEFAULT_WIP, perOwner: MAX_WIP } });
	return createStore(dir, { ...options, config });
}

/** Who a seeded card belongs to. */
export interface Seeded {
	owner: Actor;
	/**
	 * The plan file the seed records, proved as the tool proves it.
	 *
	 * Absent means `<id>.md` — a plan name, which the store resolves inside itself, so the
	 * record has the shape `contract` accepts even though no file is there. A suite that
	 * lets the tool re-check the store passes a path inside its own plan directory.
	 */
	planPath?: string;
	/**
	 * The run the spot-check records, for the suites that read what a run says.
	 *
	 * The contract names its command, because a run the contract did not ask for is the one write
	 * a sign refuses — a suite seeding around the gates would find out the hard way.
	 */
	run?: Verification;
}

/** A contract a test card can carry: four lines, and nothing about the feature. */
export const TEST_CONTRACT = {
	goal: "The feature does what the card says",
	acceptance: "A reader can tell it is done",
	scopeOut: "Everything the card does not name",
	verify: "bun run check",
};

/**
 * Move `id` to `lane`, performing the gates on the way, as the person signs them.
 *
 * The lane is a target, not a path: the helper reads where the card is and applies only the
 * operations that are still owed, so `advance(store, id, "done")` works from the pool or
 * from `execute`. A refusal is thrown rather than returned: a seed that the rules refuse is
 * a broken fixture, and a silent one would make every assertion after it a guess.
 */
export async function advance(store: BoardStore, id: string, lane: Lane, who: Seeded, now: number): Promise<void> {
	const plan = who.planPath ?? `${id}.md`;
	const fail = (error: string): never => {
		throw new Error(`seeding #${id} for ${lane}: ${error}`);
	};
	const read = async () => {
		const card = await store.read(id);
		if (card === undefined) throw new Error(`seeding #${id}: the card is not on the board`);
		return card;
	};
	const apply = async (op: Parameters<BoardStore["mutate"]>[1]): Promise<void> => {
		const result = await store.mutate(id, op, who.owner, now);
		if (!result.ok) fail(result.error);
	};

	if (lane === "backlog") return;
	if (lane === "blocked") {
		if ((await read()).lane === "backlog") await apply({ kind: "claim" });
		const card = await read();
		const pen = effectiveAuthority(store.config().authority, card.contract);
		const needsReason = !isPerson(who.owner) && (pen === "person" || (pen === "lead" && who.owner.seat !== undefined));
		await apply({
			kind: "move",
			lane: "blocked",
			why: "a person has to decide",
			...(needsReason ? { reason: "judgment" } : {}),
		});
		return;
	}
	if ((await read()).lane === "backlog") await apply({ kind: "claim" });
	if (lane === "plan") return;
	const planned = await read();
	if (planned.contract === undefined) {
		// The artifact is the fact the tool proves; a seed records the path it names.
		const asked = who.run === undefined ? {} : { verify: who.run.cmd };
		await apply({ kind: "contract", artifact: { record: plan }, ...TEST_CONTRACT, ...asked });
	}
	const written = await read();
	if (written.contract?.approved === undefined) {
		// An approval covers the plan the card names, so the seed proves what the record holds —
		// the same fact the tool would have proved from the file.
		const proof = written.planPath === undefined ? {} : { artifact: { record: written.planPath } };
		const asked = await store.mutate(id, { kind: "present", sign: "approve", ...proof }, who.owner, now);
		if (!asked.ok) fail(asked.error);
		const result = await store.mutate(id, { kind: "approve", ...proof }, personActor(), now);
		if (!result.ok) fail(result.error);
	}
	const contract = (await read()).planPath;
	if ((await read()).lane === "plan") {
		await apply({ kind: "move", lane: "execute", artifact: { record: contract ?? plan } });
	}
	if (lane === "execute") return;
	if ((await read()).review === undefined) {
		// The contract names the command a sign is evidence for, so a seed that signs without a run is
		// refused — the gate this helper exists to walk through rather than to trip over.
		const named = (await read()).contract?.verify;
		const run = who.run ?? (named === undefined ? undefined : { cmd: named, exit: 0, at: now });
		const asked = await store.mutate(
			id,
			{ kind: "present", sign: "review", ...(run === undefined ? {} : { verified: run }) },
			who.owner,
			now,
		);
		if (!asked.ok) fail(asked.error);
		const result = await store.mutate(id, { kind: "review" }, personActor(), now);
		if (!result.ok) fail(result.error);
	}
	// The landing a `done` asks for, read from the card's own review: a door would have gathered the
	// chain, and a seed that skipped it would be refused by the gate it exists to walk through.
	await apply({
		kind: "move",
		lane: "done",
		artifact: { record: contract ?? plan },
		landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
	});
}

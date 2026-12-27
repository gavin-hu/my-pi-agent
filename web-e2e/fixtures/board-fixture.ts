/**
 * The working board the team page's e2e suites drive: two cards to do, one being worked, two
 * waiting on the seat, and seven finished.
 *
 * Seven rather than six is what puts the Done lane past its fold. The card being worked carries a
 * plan, a contract, its approval, a priority, two path hints and a note, so a picture of it is the
 * record at its fullest. It is seeded through the store and `advance`, so a suite given this board
 * cannot be handed a state the rules would refuse.
 */

import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { boardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts";
import type { Actor, Verification } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import type { Lane } from "@gavin-hu/pi-bytefly-team/extensions/team/board/lane.ts";
import { isPerson, personActor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/sign.ts";
import { DEFAULT_WIP, effectiveAuthority, MAX_WIP } from "@gavin-hu/pi-bytefly-team/extensions/team/board/settings.ts";

/** The two sessions the fixture's cards belong to. */
export const LEAD: Actor = { id: "s-lead", label: "billing-lead" };
export const CORE: Actor = { id: "s-core", label: "billing-core" };

/** The plan the card being worked is executed against, as the tool records it. */
const WORKING_PLAN =
	"~/.pi/agent/plans/8872d3adda0e/2026-10-26-1105-the-card-dialog-reads-like-the-record-it-carries.md";

/** The plan a planned card names, so the record has one wherever the page reads a plan path. */
const PLANNED_PLAN = "~/.pi/agent/plans/8872d3adda0e/2026-10-27-0900-the-queue-lists-only-the-seats-own-moves.md";

/** The session the fixture leaves a card in the hands of. */
const ORPHAN: Actor = { id: "s-gone", label: "ops-gone" };

/** A contract a test card can carry: four lines, and nothing about the feature. */
export const TEST_CONTRACT = {
	goal: "The feature does what the card says",
	acceptance: "A reader can tell it is done",
	scopeOut: "Everything the card does not name",
	verify: "bun run check",
};

/** A store whose per-session cap is out of the way: a fixture seeds many cards under one owner. */
export function permissiveStore(dir: string, options: Parameters<typeof createStore>[1] = {}) {
	const config = options.config ?? boardConfig({ wip: { ...DEFAULT_WIP, perOwner: MAX_WIP } });
	return createStore(dir, { ...options, config });
}

/** Who a seeded card belongs to. */
interface Seeded {
	owner: Actor;
	planPath?: string;
	run?: Verification;
}

/**
 * Move `id` to `lane`, performing the gates on the way, as the person signs them.
 *
 * A refusal is thrown rather than returned: a seed that the rules refuse is a broken fixture.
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
		const asked = who.run === undefined ? {} : { verify: who.run.cmd };
		await apply({ kind: "contract", artifact: { record: plan }, ...TEST_CONTRACT, ...asked });
	}
	const written = await read();
	if (written.contract?.approved === undefined) {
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
	await apply({
		kind: "move",
		lane: "done",
		artifact: { record: contract ?? plan },
		landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
	});
}

/** Take the seat for one id on a store, so a page marks that row the lead and a failure is loud. */
export async function seatFor(store: { dir: string; lockDir(): string }, id: string, now: number): Promise<void> {
	const seated = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now, holder: { id } });
	if (!seated.ok) throw new Error(seated.refusal.kind);
}

/** The card a queue case asks about: an execution nobody has written to for longer than the window. */
const RECORD = "~/.pi/agent/plans/8872d3adda0e/silent.md";

export async function untouchedExecution(
	store: BoardStore,
	owner: Actor,
	at: number,
	title = "Quiet execution",
): Promise<{ id: string; at: number }> {
	const card = await store.create({ title, paths: ["src/quiet"] }, LEAD, at);
	const steps: Array<Parameters<BoardStore["mutate"]>[1]> = [
		{ kind: "claim" },
		{
			kind: "contract",
			artifact: { record: RECORD },
			goal: "The feature does what the card says",
			acceptance: "A reader can tell it is done",
			scopeOut: "Everything the card does not name",
			verify: "bun run check",
		},
	];
	for (const [index, op] of steps.entries()) {
		const done = await store.mutate(card.id, op, owner, at + index * 1_000);
		if (!done.ok) throw new Error(done.error);
	}
	const asked = await store.mutate(
		card.id,
		{ kind: "present", sign: "approve", artifact: { record: RECORD } },
		owner,
		at + 2_500,
	);
	if (!asked.ok) throw new Error(asked.error);
	const approved = await store.mutate(
		card.id,
		{ kind: "approve", artifact: { record: RECORD } },
		personActor(),
		at + 3_000,
	);
	if (!approved.ok) throw new Error(approved.error);
	const moved = await store.mutate(
		card.id,
		{ kind: "move", lane: "execute", artifact: { record: RECORD } },
		owner,
		at + 4_000,
	);
	if (!moved.ok) throw new Error(moved.error);
	return { id: card.id, at: at + 4_000 };
}

/** Seed the working board every page suite reads. */
export async function seedWorkingBoard(store: BoardStore, now: number): Promise<void> {
	const todo = [
		{ title: "Export orders as CSV", paths: ["src/reports"] },
		{ title: "Invoice totals round the wrong way", paths: ["src/billing/totals"] },
	];
	for (const [index, spec] of todo.entries()) {
		await store.create({ ...spec, note: "from the support thread" }, LEAD, now - index * 60_000);
	}
	const doing = await store.create(
		{
			title: "Billing webhook accepts orders",
			paths: ["src/billing", "src/api"],
			note: "routes wired",
			priority: "high",
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 120_000,
	);
	await store.mutate(doing.id, { kind: "claim" }, CORE, now - 119_000);
	await store.mutate(
		doing.id,
		{
			kind: "contract",
			artifact: { record: WORKING_PLAN },
			goal: "A webhook order is stored once",
			acceptance: "A retried delivery leaves one order",
			scopeOut: "No refunds",
			verify: "bun run check",
		},
		CORE,
		now - 119_500,
	);
	await store.mutate(
		doing.id,
		{ kind: "present", sign: "approve", artifact: { record: WORKING_PLAN } },
		CORE,
		now - 118_600,
	);
	await store.mutate(doing.id, { kind: "approve", artifact: { record: WORKING_PLAN } }, personActor(), now - 118_500);
	await store.mutate(doing.id, { kind: "note", text: "no retries yet" }, CORE, now - 118_000);
	const planned = await store.create(
		{
			title: "Round invoice totals at the boundary",
			paths: ["src/billing/totals"],
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 90_000,
	);
	await store.mutate(planned.id, { kind: "claim" }, CORE, now - 89_000);
	await store.mutate(
		planned.id,
		{
			kind: "contract",
			artifact: { record: PLANNED_PLAN },
			goal: "A total is rounded once",
			acceptance: "A two-line invoice totals to the cent",
			scopeOut: "No currency conversion",
			verify: "bun test extensions/board",
		},
		CORE,
		now - 88_000,
	);
	const orphan = await store.create(
		{ title: "Retry branches merge cleanly", paths: ["src/retry"] },
		LEAD,
		now - 80_000,
	);
	await store.mutate(orphan.id, { kind: "claim" }, ORPHAN, now - 79_000);
	for (let index = 1; index <= 7; index++) {
		const card = await store.create(
			{ title: `Shipped change ${index}`, paths: ["src/old"] },
			LEAD,
			now - index * 300_000,
		);
		await advance(
			store,
			card.id,
			"done",
			{
				owner: CORE,
				...(index === 1
					? {
							run: {
								cmd: "bun run check",
								exit: 0,
								at: now - 299_000,
								root: "/Users/someone/my-pi-agent",
								sha: "3ccd9cdb",
								branch: "main",
								checkout: true as const,
							},
						}
					: {}),
			},
			now - index * 300_000 + 1_000,
		);
	}
}

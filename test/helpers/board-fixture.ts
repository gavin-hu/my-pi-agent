/**
 * The working board two page suites drive: two cards to do, one being worked, two waiting on the
 * seat, and seven finished.
 *
 * Seven rather than six is what puts the Done lane past its fold, which is a lane's state the
 * reader has to click to see. The card being worked carries a plan, a contract, its approval, a
 * priority, two path hints, and two notes, so a picture of it is the record at its fullest.
 *
 * It is seeded through the store and `advance`, so a suite given this board cannot be handed a
 * state the rules would refuse. One owner for one fixture: the page's behaviour suite and the
 * card dialog's suite read the same board, and a second copy of it is how the two drift.
 */

import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { advance } from "./board-flow.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts";

/** The two sessions the fixture's cards belong to. */
export const LEAD: Actor = { id: "s-lead", label: "billing-lead" };
export const CORE: Actor = { id: "s-core", label: "billing-core" };

/** The plan the card being worked is executed against, as the tool records it. */
export const WORKING_PLAN =
	"~/.pi/agent/plans/8872d3adda0e/2026-10-26-1105-the-card-dialog-reads-like-the-record-it-carries.md";

/** The plan a planned card names, so the record has one wherever the page reads a plan path. */
export const PLANNED_PLAN =
	"~/.pi/agent/plans/8872d3adda0e/2026-10-27-0900-the-queue-lists-only-the-seats-own-moves.md";

/**
 * The session the fixture leaves a card in the hands of.
 *
 * A suite that declares this id gone reads the `gone` ask; the label is the one the page suites
 * already declare that way, so one fixture answers both kinds the queue files.
 */
export const ORPHAN: Actor = { id: "s-gone", label: "ops-gone" };

/** Take the seat for one id on a store, so a page marks that row the lead and a failure is loud. */
export async function seatFor(store: { dir: string; lockDir(): string }, id: string, now: number): Promise<void> {
	const seated = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now, holder: { id } });
	if (!seated.ok) throw new Error(seated.refusal.kind);
}

/** The board, seeded. */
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
			// The card the face and its dialog are read from, so it carries both of the card's
			// kinds of fact: what it changes, and that an existing user must act.
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 120_000,
	);
	await store.mutate(doing.id, { kind: "claim" }, CORE, now - 119_000);
	// A contract and its approval, so the card can be executing: the page draws the plan
	// path from the dialog's ladder, and the lane the gates put it in.
	await store.mutate(
		doing.id,
		{
			kind: "contract",
			artifact: { record: WORKING_PLAN },
			goal: "A webhook order is stored once",
			acceptance: "A retried delivery leaves one order",
			scopeOut: "No refunds",
			// The optional fourth line, so the dialog's own row has a card that names one: the page
			// and the transcript read this field, which is what the case is there to hold.
			verify: "bun run check",
		},
		CORE,
		now - 119_500,
	);
	// The holder presents and the person signs, which is the only order a gate takes now.
	await store.mutate(
		doing.id,
		{ kind: "present", sign: "approve", artifact: { record: WORKING_PLAN } },
		CORE,
		now - 118_600,
	);
	await store.mutate(doing.id, { kind: "approve", artifact: { record: WORKING_PLAN } }, personActor(), now - 118_500);
	// The approval opened `execute`; a note from the holder is the last write, so the card keeps a
	// holder's name on its `by` row rather than the keyboard's.
	await store.mutate(doing.id, { kind: "note", text: "no retries yet" }, CORE, now - 118_000);
	// The two asks the seat owns and nobody else can finish, so the queue is drawn from a board that
	// holds one of each: a complete contract nobody has read, and a card left in a session the
	// suites declare gone. Everything else this fixture seeds is somebody else's work, which is the
	// point of the rule the queue follows.
	const planned = await store.create(
		{
			title: "Round invoice totals at the boundary",
			paths: ["src/billing/totals"],
			// A kind and a breaking marker: the ask row wears the same label the card face does, and
			// the fixture keeps one row that carries both and one that carries neither.
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 90_000,
	);
	// A holder writes it, never the lead: the seat approves a contract it does not hold, which is
	// the rule the sign enforces (`#4 is held by … A lead releases a card before signing it`).
	await store.mutate(planned.id, { kind: "claim" }, CORE, now - 89_000);
	await store.mutate(
		planned.id,
		{
			kind: "contract",
			artifact: { record: PLANNED_PLAN },
			goal: "A total is rounded once",
			acceptance: "A two-line invoice totals to the cent",
			scopeOut: "No currency conversion",
			// All four lines: a contract missing one is still being written, and the queue asks
			// for its approval only once there is something to approve.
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
				// One finished card carries the run its contract named, taken where the work lands: the
				// dialog's reviewed row is read from a record that names a tree, not only a commit.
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

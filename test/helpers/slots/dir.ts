/**
 * Where the machine's capacity lives, and the budget every run reads.
 *
 * One directory per machine rather than one per checkout, because the contended resource is the
 * machine: several sessions share one temp directory and one set of cores. It is keyed by the user
 * and by a schema number, so two builds on one host cannot read each other's leases, and a build
 * that meets another schema treats the directory as absent rather than as somebody else's.
 *
 * Nothing here holds state: the directory is read and written, and a caller passes the root it was
 * given. That is the same rule `lib/` follows, and the reason the suite can drive every case
 * through one root of its own.
 */

import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The lease record's shape, as a number: a reader that meets another treats the directory as absent. */
export const SLOT_SCHEMA = 1;

/** What one machine allows, and how patient a waiter is. */
export interface Budget {
	/** How many expensive children the machine may hold at once. */
	slots: number;
	/** How old a lease may be before a waiter may reclaim it, whatever its pid says. */
	leaseTtlMs: number;
	/** How often a waiter looks again. */
	pollMs: number;
	/** How long a waiter asks before it runs outside the lease. */
	waitMs: number;
}

/**
 * The budget a machine gets when it has written none.
 *
 * `slots` is one per worker an eight-core box runs, because the pool this replaced kept exactly one
 * browser for the machine and every file now boots its own: two panes at `--parallel=4` measured a
 * suite's hook timing out at four. `waitMs` is a fifth of the shortest hook budget (10 s), so a
 * waiter that cannot be seated runs outside the lease rather than dying against its own hook — that
 * failure is what the first two-pane run after the pool went produced, and it cost a whole suite.
 * `budget.json` in the same directory is what a person who measured writes.
 */
export const DEFAULT_BUDGET: Budget = {
	slots: 8,
	leaseTtlMs: 10 * 60_000,
	pollMs: 250,
	waitMs: 5_000,
};

/**
 * The machine's slot directory: `<tmpdir>/pi-<uid>-<schema>`.
 *
 * The uid is the OS's own answer to "whose temp directory is this", and `0` is what a platform
 * without one reports — the same directory the lock used, under a name that carries the build's
 * schema so an older run's record is never read as this one's.
 */
export function slotsRoot(base?: string): string {
	const uid = typeof process.getuid === "function" ? process.getuid() : 0;
	return join(base ?? tmpdir(), `pi-${uid}-slots-v${SLOT_SCHEMA}`);
}

/** The directory one slot owns: the record and, when it boots one, the browser's own files. */
/** The name a slot's own directory takes: one seat per index, beside its record. */
export const SLOT_PREFIX = "slot-";

export function slotDir(root: string, index: number): string {
	return join(root, `${SLOT_PREFIX}${index}`);
}

/** The lease record a slot writes, and the one file a claimant touches. */
export function recordPath(root: string, index: number): string {
	return join(slotDir(root, index), "lease.json");
}

/** Whether a value is a whole number a budget may hold. */
function positive(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** What a directory's `budget.json` allows, falling back to {@link DEFAULT_BUDGET} a field at a time. */
export function readBudget(root: string): Budget {
	const path = join(root, "budget.json");
	let text: string;
	try {
		text = readFileSync(path, "utf-8");
	} catch {
		return DEFAULT_BUDGET;
	}
	const value = ((): unknown => {
		try {
			return JSON.parse(text);
		} catch {
			return undefined;
		}
	})();
	if (typeof value !== "object" || value === null) return DEFAULT_BUDGET;
	const held = value as Partial<Record<keyof Budget, unknown>>;
	return {
		slots: positive(held.slots) ? held.slots : DEFAULT_BUDGET.slots,
		leaseTtlMs: positive(held.leaseTtlMs) ? held.leaseTtlMs : DEFAULT_BUDGET.leaseTtlMs,
		pollMs: positive(held.pollMs) ? held.pollMs : DEFAULT_BUDGET.pollMs,
		waitMs: positive(held.waitMs) ? held.waitMs : DEFAULT_BUDGET.waitMs,
	};
}

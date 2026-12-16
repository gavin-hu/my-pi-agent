/**
 * The role words mail may be addressed by: `lead`, `reviewer`, and `person`.
 *
 * A role is resolved at send time, against the seat and the roster the send already read. It is not
 * a name: `lead` is whoever holds the live lease, `reviewer` is one deterministic eligible session,
 * and `person` is the shared human queue rather than any session. A vacant session role is parked in
 * a synthetic inbox whose id is reserved here, so the existing Unheld/Unaccounted surfaces can show
 * it without a second bucket.
 *
 * Pure: one call resolves one address over rows and a seat snapshot, and the caller writes the file.
 */

import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";

/** The role vocabulary, in the order a status line lists it. */
export const ROLE_WORDS = ["lead", "reviewer", "person"] as const;

/** One role address word. */
export type RoleAddress = (typeof ROLE_WORDS)[number];

/** Codepoint comparison, never the locale's: the one order standby and dispatch share. */
export function byCodepoint(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** The reserved prefix of a vacant role's synthetic inbox. */
export const ROLE_INBOX_PREFIX = "role:";

/** The human queue's id in a resolution and in the message it stores. */
export const HUMAN_QUEUE_ID = "person";

/** The human queue's display word. */
export const HUMAN_QUEUE_LABEL = "human queue";

const ROLE_SET: ReadonlySet<string> = new Set(ROLE_WORDS);

/**
 * The role word an address names, after trim and case-fold, or nothing when it names no role.
 *
 * Exact after the fold: `lead` is a role, `lead-2` or `leads` is a name.
 */
export function roleAddressOf(raw: string): RoleAddress | undefined {
	const folded = raw.trim().toLowerCase();
	return ROLE_SET.has(folded) ? (folded as RoleAddress) : undefined;
}

/** The synthetic inbox id a vacant session role parks in. */
export function roleInboxId(address: RoleAddress): string {
	return `${ROLE_INBOX_PREFIX}${address}`;
}

/** One roster row as role resolution reads it. */
export interface RolePeer {
	id: string;
	label: string;
	state?: RosterState;
	startedAt?: number;
	turnAt?: number;
}

/** The seat as a send reads it: the holder and when the lease lapses. */
export interface RoleSeat {
	holder: string;
	leaseUntil: number;
}

/** What one role resolution is asked. */
export interface RoleQuery {
	address: RoleAddress;
	peers: readonly RolePeer[];
	sender: string;
	now: number;
	seat?: RoleSeat;
	/** Session ids the reviewer pool must skip, so a caller can pass the card holder (#1801). */
	exclude?: readonly string[];
}

/** Where a role address lands: a session inbox, the synthetic Unheld inbox, or the human queue. */
export type RoleOutcome = "session" | "unheld" | "human";

/** One resolved role address. */
export interface RoleResolution {
	address: RoleAddress;
	outcome: RoleOutcome;
	/** Resolved recipient ids: session ids, `role:<word>`, or `person`. */
	recipients: string[];
	/** Display labels matching {@link recipients}. */
	labels: string[];
}

/** The vacancy of a session role: parked under its reserved synthetic inbox. */
function vacant(address: RoleAddress): RoleResolution {
	return {
		address,
		outcome: "unheld",
		recipients: [roleInboxId(address)],
		labels: ["vacant (Unheld)"],
	};
}

/** Reviewer order: idle first, then oldest start, then id. */
function reviewerOrder(a: RolePeer, b: RolePeer): number {
	const aIdle = a.turnAt === undefined ? 0 : 1;
	const bIdle = b.turnAt === undefined ? 0 : 1;
	if (aIdle !== bIdle) return aIdle - bIdle;
	const aStart = a.startedAt ?? Number.POSITIVE_INFINITY;
	const bStart = b.startedAt ?? Number.POSITIVE_INFINITY;
	if (aStart !== bStart) return aStart - bStart;
	return a.id.localeCompare(b.id);
}

/**
 * Resolve one role word against the rows, the seat and the clock.
 *
 * `lead` needs a live lease whose holder's row is present and not `gone`; `reviewer` is the idle-first,
 * oldest-start, id-ordered eligible session, excluding the sender and any caller-named ids; `person`
 * always goes to the human queue. A vacant session role parks under `role:<word>`.
 */
export function resolveRoleAddress(query: RoleQuery): RoleResolution {
	const { address, peers, sender, now, seat } = query;
	if (address === "person") {
		return {
			address,
			outcome: "human",
			recipients: [HUMAN_QUEUE_ID],
			labels: [HUMAN_QUEUE_LABEL],
		};
	}
	if (address === "lead") {
		const holder =
			seat !== undefined && now < seat.leaseUntil ? peers.find((peer) => peer.id === seat.holder) : undefined;
		if (holder !== undefined && holder.state !== "gone") {
			return { address, outcome: "session", recipients: [holder.id], labels: [holder.label] };
		}
		return vacant(address);
	}
	const excluded = new Set<string>([sender, ...(query.exclude ?? [])]);
	const eligible = peers.filter((peer) => !excluded.has(peer.id) && peer.state !== "gone");
	const picked = [...eligible].sort(reviewerOrder)[0];
	if (picked === undefined) return vacant(address);
	return { address, outcome: "session", recipients: [picked.id], labels: [picked.label] };
}

/** How one role resolution reads in a status line or a send result. */
export function roleResolutionText(resolution: RoleResolution): string {
	if (resolution.outcome === "session") {
		const who = resolution.labels[0] ?? resolution.recipients[0] ?? "session";
		return `${resolution.address} → ${who}`;
	}
	if (resolution.outcome === "unheld") return `${resolution.address} → vacant (Unheld)`;
	return `${resolution.address} → human queue (NEEDS YOU)`;
}

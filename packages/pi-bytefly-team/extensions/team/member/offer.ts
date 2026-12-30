/**
 * The one peer hint: when another session is live on this repository's round and this session is
 * not on the team, the TUI tells this session once where the join door is. It never writes a
 * membership row: `/team join` is the only join door, so the hint names it.
 *
 * The hint is TUI-only and at most once per session. It runs after the member tools have
 * reconciled, and a session that stays solo keeps its tools inactive.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession, RosterSeams } from "../session/roster.ts";
import { rosterStateOf, SESSION_TTL_MS } from "../session/roster.ts";
import type { TeamWindow } from "./window.ts";

/** This session's identity for the own-row filter. */
export interface OfferMe {
	id?: string;
	pid?: number;
}

/** Whether the roster holds a non-gone record that belongs to another session. */
export function hasLivePeer(
	rows: readonly RosterSession[] | undefined,
	now: number,
	me: OfferMe,
	seams: RosterSeams = {},
): boolean {
	if (rows === undefined || rows.length === 0) return false;
	return rows.some((row) => {
		if (rosterStateOf(row, now, SESSION_TTL_MS, seams) === "gone") return false;
		if (me.id !== undefined && row.id === me.id) return false;
		if (row.foreign !== true && me.pid !== undefined && row.pid === me.pid) return false;
		return true;
	});
}

/** What the hint needs from the entry and its tests. */
export interface PeerOfferDeps {
	session: TeamWindow;
	busLoaded?: () => boolean;
	seams?: RosterSeams;
	pid?: number;
}

/** A once-per-session offer; `reset` lets the entry begin a new session cleanly. */
export interface PeerOffer {
	offer(ctx: ExtensionContext): Promise<void>;
	reset(): void;
}

export function createPeerOffer(deps: PeerOfferDeps): PeerOffer {
	let offered = false;
	const { session } = deps;
	return {
		reset() {
			offered = false;
		},
		async offer(ctx) {
			if (offered || ctx.mode !== "tui" || !ctx.hasUI || deps.busLoaded?.() === false) return;
			const membership = await session.defer.join
				.get()
				.then((join) => join.membershipAt(session, ctx))
				.catch(() => undefined);
			if (membership?.kind === "member") {
				offered = true;
				return;
			}
			if (membership?.kind === "unknown") return;
			const rows = await session.ownRoster(ctx.cwd).catch(() => undefined);
			const me = await session.who(ctx, ctx.cwd).catch(() => ({}) as { id?: string; name?: string });
			if (
				!hasLivePeer(
					rows,
					session.now(),
					{ ...(me.id === undefined ? {} : { id: me.id }), pid: deps.pid ?? process.pid },
					deps.seams,
				)
			) {
				return;
			}
			offered = true;
			ctx.ui.notify(
				"Another session is working in this repository. Run `/team join <label>` to join the round.",
				"info",
			);
		},
	};
}

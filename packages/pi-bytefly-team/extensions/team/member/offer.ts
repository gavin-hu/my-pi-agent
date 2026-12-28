/**
 * The one peer offer: when another session is live on this repository's round and this session is
 * not on the team, the TUI asks once whether to join. Joining records the standing and reuses the
 * same register and name selection as `/team join`; staying solo writes nothing.
 *
 * The prompt is TUI-only and at most once per session. It runs only after the member tools have
 * reconciled, so the round's tools are already active when the choice lands.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession, RosterSeams } from "../session/roster.ts";
import { rosterStateOf, SESSION_TTL_MS } from "../session/roster.ts";
import { membershipAt } from "../roster/join.ts";
import { stateOfRecord } from "../roster/who.ts";
import type { Register } from "../session/client.ts";
import type { TeamWindow } from "./window.ts";
import { moduleOf } from "../deferred.ts";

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

/** What the offer needs from the entry and its tests. */
export interface PeerOfferDeps {
	session: TeamWindow;
	team: Register;
	activate?: (ctx: ExtensionContext) => Promise<void>;
	announce?: (ctx: ExtensionContext) => Promise<void>;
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
	const { session, team } = deps;
	return {
		reset() {
			offered = false;
		},
		async offer(ctx) {
			if (offered || ctx.mode !== "tui" || !ctx.hasUI || deps.busLoaded?.() === false) return;
			const membership = await membershipAt(session, ctx).catch(() => undefined);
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
			const { namePool } = await moduleOf<typeof import("../roster/join.ts")>(session.defer.join);
			const { takeName, teamPatch } = await moduleOf<typeof import("../roster/name.ts")>(
				session.defer.teammate,
			);
			const pool = await namePool(session, ctx.cwd, me.name);
			const answer = takeName({ ...pool, ...(me.id === undefined ? {} : { id: me.id }) });
			if (answer.kind === "refused") return;
			const name = answer.kind === "take" || answer.kind === "kept" ? answer.name : undefined;
			const joinLabel = name === undefined ? "Join the round" : `Join the round as ${name}`;
			const choice = await ctx.ui
				.select("Another session is working in this repository. Join the round?", [joinLabel, "Stay solo"])
				.catch(() => undefined);
			if (choice !== joinLabel) return;
			const joined = await team
				.register(ctx, { wake: true, ...(name === undefined ? {} : { details: teamPatch(name) }) })
				.catch(() => ({ ok: false as const, error: "the session bus did not answer." }));
			if (!joined.ok) {
				ctx.ui.notify(`Could not join the round: ${joined.error}`, "warning");
				return;
			}
			const joinedName = (
				await moduleOf<typeof import("../roster/name.ts")>(session.defer.teammate)
			).teammateOf(joined.record.details)?.name;
			session.team.record(stateOfRecord(joined.record, joinedName));
			await deps.activate?.(ctx).catch(() => undefined);
			await deps.announce?.(ctx).catch(() => undefined);
			ctx.ui.notify(`Joined the round as ${joinedName ?? name ?? "the new session"}.`, "info");
		},
	};
}

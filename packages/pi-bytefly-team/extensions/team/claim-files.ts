/**
 * What this session holds, read from the bus's own claim files.
 *
 * A claim outlives the card that earned it: dropped, archived, handed to a peer, reclaimed, or
 * landed by another pane, and the path stays claimed until the process ends, because the bus frees
 * a session's claims at shutdown, on `/team leave`, and in its TTL sweep when the owner's record is
 * gone — never while the pane runs. So the turn start asks the files what it holds instead of
 * inferring it from the cards it happens to own this tick (#1308).
 *
 * The board may read these files: `BoardSession.busDir` is documented as a path rather than a
 * dependency, so a board with `session-bus` unloaded reads nothing and behaves as before, and the
 * format has one parser, `parseClaimRecord`, so this reader cannot drift from the store's.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { busPaths } from "./session/layout.ts";
import { type ClaimRecord, parseClaimRecord } from "./session/pane.ts";
import type { SessionName } from "./roster/who.ts";

/** What a claim read needs from the session: who it is and where its bus records sit. */
interface HeldSession {
	who(ctx: ExtensionContext, cwd: string): Promise<SessionName>;
	busDir(cwd: string): Promise<string>;
}

/**
 * The paths this session holds a claim on, or `undefined` when it cannot say.
 *
 * `undefined` is the ordinary answer and the safe one — no bus directory, no session id, a file the
 * machine will not read — because a caller that gets it keeps the rule it had rather than releasing
 * on a guess. A row another machine wrote is this session's when it names this session's id: a
 * claim is owner-scoped on the bus, and the host only decides whose rows are worth holding.
 */
export async function heldClaimPaths(
	session: HeldSession,
	ctx: ExtensionContext,
): Promise<string[] | undefined> {
	try {
		const me = (await session.who(ctx, ctx.cwd)).id;
		if (me === undefined) return undefined;
		const { claims } = busPaths(await session.busDir(ctx.cwd));
		const held: string[] = [];
		for (const name of readdirSync(claims)) {
			if (!name.endsWith(".json")) continue;
			const record = claimRecordAt(join(claims, name));
			if (record !== undefined && record.owner === me) held.push(record.path);
		}
		return held;
	} catch {
		// No bus here, or a directory this machine cannot read: nothing it can name.
		return undefined;
	}
}

/** One claim file, or `undefined` for a name that is not one or a file that will not read. */
function claimRecordAt(path: string): ClaimRecord | undefined {
	try {
		return parseClaimRecord(JSON.parse(readFileSync(path, "utf-8")));
	} catch {
		return undefined;
	}
}

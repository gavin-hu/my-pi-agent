/**
 * The one write a retirement takes: `<board>/team.json` under the board's lock.
 *
 * The document — its shape, its parser, its path — is [`../team/retirement.ts`](../team/retirement.ts);
 * this module is the rules a write owes it, because a retirement is a person's decision and both files
 * that carry one (`seat-text.ts`) are written the same way:
 *
 * - **One writer.** Every verb runs under the board's lock, writes a temp file, renames it and reads
 *   the bytes back. A rival that renamed over the name is refused rather than forced.
 * - **A decision is one write.** Retiring and lifting replace the record whole, so no instant holds
 *   half a set.
 * - **Fail closed.** A record this build cannot read is refused, not repaired: debris is a person's
 *   decision, and a take that cannot tell what is retired would offer a name somebody barred.
 *
 * What this deliberately is not: liveness. Whether a retired name is *worn* is the roster's answer,
 * handed in by the caller — this file says only what a person decided.
 *
 * Value-only, and no state: the clock and the paths are the caller's.
 */

import { readFile } from "node:fs/promises";
import { hasErrorCode, messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { asTeamNames, TEAM_VERSION, teamFile, type TeamNames } from "./retirement.ts";
import { publishRecord, type RecordFile, underBoardLock } from "../board/record-write.ts";

/** What a read found: no record at all, one this build understands, or one it cannot use. */
export type TeamNamesRead =
	| { kind: "none" }
	| { kind: "names"; names: TeamNames }
	| { kind: "unreadable"; why: string };

/** What a write did, or why it wrote nothing. */
export type TeamNamesWrite = { ok: true; names: TeamNames } | { ok: false; error: string };

/** What every verb needs: the record file's protocol, plus the clock the verb acts at. */
export interface TeamFile extends RecordFile {
	/** The moment the verb acts at, as epoch milliseconds. */
	now: number;
}

/** The retired names one board holds, or why it cannot be read. A missing file is an empty set. */
export async function readNames(dir: string): Promise<TeamNamesRead> {
	let text: string;
	try {
		text = await readFile(teamFile(dir), "utf-8");
	} catch (error) {
		// Nothing there is the ordinary answer: no name was ever retired on this board.
		return hasErrorCode(error, "ENOENT") ? { kind: "none" } : { kind: "unreadable", why: messageOf(error) };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { kind: "unreadable", why: messageOf(error) };
	}
	const names = asTeamNames(parsed);
	return names === undefined
		? { kind: "unreadable", why: "it is not a team record this build understands" }
		: { kind: "names", names };
}

/**
 * Retire one name: a person's decision, with the reason a reader is owed and the person to ask.
 *
 * A name a live session wears is refused rather than retired under it — the session has to give the
 * name up first, or a lifted retirement would find it still there.
 */
export async function retireName(
	file: TeamFile & { label: string; why: string; ask: string; worn: readonly string[] },
): Promise<TeamNamesWrite> {
	return underLock(file, (current) => {
		const key = labelKey(file.label);
		if (current.retired[key] !== undefined) return { ok: false, error: `"${file.label}" is already retired.` };
		if (file.worn.some((name) => labelKey(name) === key)) {
			return { ok: false, error: `"${file.label}" is worn by a live session, so it has to exit first.` };
		}
		const names: TeamNames = {
			v: TEAM_VERSION,
			retired: { ...current.retired, [key]: { why: file.why, ask: file.ask, at: file.now } },
		};
		return writeNames(file, names);
	});
}

/** Run one write under the board's lock, handing it the record as it stands. */
async function underLock(
	file: TeamFile,
	run: (current: TeamNames) => TeamNamesWrite | Promise<TeamNamesWrite>,
): Promise<TeamNamesWrite> {
	const locked = await underBoardLock(file, async () => {
		const read = await readNames(file.dir);
		if (read.kind === "unreadable") return { kind: "unreadable" as const, why: read.why };
		const current: TeamNames = read.kind === "names" ? read.names : { v: TEAM_VERSION, retired: {} };
		return { kind: "ready" as const, value: await run(current) };
	});
	if (locked.kind === "busy")
		return { ok: false, error: "the team's names are being written by another session; ask again." };
	if (locked.kind === "failed")
		return { ok: false, error: `the team's names could not be locked (${locked.why}).` };
	if (locked.value.kind === "unreadable") {
		return {
			ok: false,
			error: `the team's names cannot be read (${locked.value.why}), so this build changes nothing.`,
		};
	}
	return locked.value.value;
}

/** Publish one record, then prove it is the record that landed. */
async function writeNames(file: TeamFile, names: TeamNames): Promise<TeamNamesWrite> {
	const target = teamFile(file.dir);
	const text = `${JSON.stringify(names, null, "\t")}\n`;
	const outcome = await publishRecord(target, text, {
		...(file.afterWrite === undefined ? {} : { afterWrite: file.afterWrite }),
	});
	if (outcome.kind === "written") return { ok: true, names };
	if (outcome.kind === "conflict") {
		return {
			ok: false,
			error:
				"another session wrote the team's names in the same instant, so this write was refused rather than forced over it — read it again.",
		};
	}
	return { ok: false, error: `the team's names could not be written (${outcome.why}).` };
}

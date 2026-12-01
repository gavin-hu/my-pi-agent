/**
 * The one write a retirement takes: `<board>/team.json` under the board's lock.
 *
 * The document — its shape, its parser, its path — is [`../team/retirement.ts`](../team/retirement.ts);
 * this module is the rules a write owes it, because a retirement is a person's decision and both files
 * that carry one (`seat-lease.ts`) are written the same way:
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

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { hasErrorCode, messageOf } from "../errors.ts";
import { ensurePrivateDir, FILE_MODE } from "../json.ts";
import { labelKey } from "../session/who.ts";
import { asTeamNames, TEAM_VERSION, teamFile, type TeamNames } from "../team/retirement.ts";
import { type BoardLock, lockBoard } from "../board/lock.ts";
import { renameInto } from "../board/write.ts";

/** What a read found: no record at all, one this build understands, or one it cannot use. */
export type TeamNamesRead =
	| { kind: "none" }
	| { kind: "names"; names: TeamNames }
	| { kind: "unreadable"; why: string };

/** What a write did, or why it wrote nothing. */
export type TeamNamesWrite = { ok: true; names: TeamNames } | { ok: false; error: string };

/** What every verb needs: the board's directory, its lock's directory, and the clock. */
export interface TeamFile {
	/** The board's directory, where the record lies. */
	dir: string;
	/** The board lock's directory: this machine's, never the store a sync client replicates. */
	lockDir: string;
	/** The moment the verb acts at, as epoch milliseconds. */
	now: number;
	/**
	 * A suite's seam: runs after the record is renamed into place and before it is read back.
	 *
	 * That instant is the one a local lock cannot order — the window a sync client delivers the other
	 * machine's copy in — so a case stands here and writes the rival it means to lose to. The product
	 * supplies nothing.
	 */
	afterWrite?: (path: string) => Promise<void>;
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
		return write(file, names);
	});
}

/** Lift one retirement: the name is joinable again. */
export async function liftName(file: TeamFile & { label: string }): Promise<TeamNamesWrite> {
	return underLock(file, (current) => {
		const key = labelKey(file.label);
		if (current.retired[key] === undefined) return { ok: false, error: `there is no retirement for "${file.label}".` };
		const retired = { ...current.retired };
		delete retired[key];
		// The record stays with an empty set: a board that retired nothing is still a board, and a delete
		// here would be one more write that can lose to a rival.
		return write(file, { v: TEAM_VERSION, retired });
	});
}

/** Run one write under the board's lock, handing it the record as it stands. */
async function underLock(
	file: TeamFile,
	run: (current: TeamNames) => TeamNamesWrite | Promise<TeamNamesWrite>,
): Promise<TeamNamesWrite> {
	ensurePrivateDir(file.dir);
	let lock: BoardLock | undefined;
	try {
		lock = await lockBoard(file.lockDir);
	} catch (error) {
		return { ok: false, error: `the team's names could not be locked (${messageOf(error)}).` };
	}
	if (lock === undefined)
		return { ok: false, error: "the team's names are being written by another session; ask again." };
	try {
		const read = await readNames(file.dir);
		if (read.kind === "unreadable") {
			return { ok: false, error: `the team's names cannot be read (${read.why}), so this build changes nothing.` };
		}
		return await run(read.kind === "names" ? read.names : { v: TEAM_VERSION, retired: {} });
	} finally {
		await lock.release();
	}
}

/** Publish one record, then prove it is the record that landed. */
async function write(file: TeamFile, names: TeamNames): Promise<TeamNamesWrite> {
	const target = teamFile(file.dir);
	const temp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
	const text = `${JSON.stringify(names, null, "\t")}\n`;
	try {
		await writeFile(temp, text, { mode: FILE_MODE });
		await renameInto(temp, target);
		if (file.afterWrite !== undefined) await file.afterWrite(target);
	} catch (error) {
		await rm(temp, { force: true });
		return { ok: false, error: `the team's names could not be written (${messageOf(error)}).` };
	}
	const landed = await readFile(target, "utf-8").catch(() => undefined);
	if (landed === text) return { ok: true, names };
	return {
		ok: false,
		error:
			"another session wrote the team's names in the same instant, so this write was refused rather than forced over it — read it again.",
	};
}

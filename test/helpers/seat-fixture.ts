/**
 * A board directory of one case's own, and the record a case reads back from it.
 *
 * Two suites stand on a seat's record — the record's own and the words the board's doors print from it —
 * so the temporary directory and the on-disk read are one body here rather than two that drift. The
 * clock is the caller's, because each suite writes its fixtures at its own instant.
 */

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEAT_FILE, type SeatFile } from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";

/** A directory for one suite, removed by the suite's own `afterAll`. */
export function seatRoot(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

/** One board directory under `root`, with the lock beside it as the product files it. */
export function seatBoardIn(root: string, name: string, now: number): SeatFile {
	const dir = join(root, name);
	return { dir, lockDir: join(root, `${name}-presence`), now };
}

/** The record as the file holds it, untrusted, for cases about what is actually on disk. */
export function seatOnDisk(file: SeatFile): unknown {
	return JSON.parse(readFileSync(join(file.dir, SEAT_FILE), "utf-8"));
}

/**
 * Every name in a board's directory, and the one place outside it a board keeps state.
 *
 * A board is a directory — `<agent-dir>/board/<repo-key>/cards/0004.json` — so these are the
 * names a reader follows rather than an index: `cards/` is the board, `archive/` is where a
 * finished card is set aside, `ended/` keeps the record of a `drop` alone, and the counter
 * beside them is the id two machines agree through (`id.ts`).
 *
 * The write lock lives in a fourth place: this machine's, keyed like the board, because a
 * store a sync client replicates must not carry a lock a peer on another machine reads as
 * local. {@link presenceDirFor} names it.
 *
 * Names only: no file is opened, stat'd or written here, which is why the floor's own modules
 * can agree about the layout without any of them reading the disk.
 */

import { join } from "node:path";
import { PRESENCE_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";

/** The directory under the agent directory that holds every board. */
export const BOARD_DIR_NAME = "board";

/** The subdirectory one board's cards live in. */
export const CARDS_DIR_NAME = "cards";

/** The subdirectory a dropped card leaves its record in. */
export const ENDED_DIR_NAME = "ended";

/**
 * The subdirectory a finished card is set aside in.
 *
 * A second pile, not a second state: the file is moved here unchanged, so its notes and plan
 * stay readable, and the board's own reads stop opening it.
 */
export const ARCHIVE_DIR_NAME = "archive";

/** The counter beside the piles: the highest id any machine has issued from this board. */
export const NEXT_ID_FILE = "next-id.json";

/** One board's three piles, joined once so no caller re-spells the layout. */
export function boardPaths(dir: string): { cards: string; ended: string; archive: string } {
	return {
		cards: join(dir, CARDS_DIR_NAME),
		ended: join(dir, ENDED_DIR_NAME),
		archive: join(dir, ARCHIVE_DIR_NAME),
	};
}

/** Where one repository's board lives. */
export function boardDirFor(agentDir: string, key: string): string {
	return join(agentDir, BOARD_DIR_NAME, key);
}

/**
 * The directory a board's write lock lives in: this machine's, never the shared store's.
 *
 * Keyed like every other per-repository location, so a worktree and its checkout reach one
 * lock — and outside anything a sync client replicates, so a holder on another machine is not
 * mistaken for a local one.
 */
export function presenceDirFor(agentDir: string, key: string): string {
	return join(agentDir, PRESENCE_DIR_NAME, key);
}

/** `<id>.json`, zero-padded to four digits so a directory lists in card order. */
export function fileNameFor(id: string): string {
	if (!/^[0-9]+$/.test(id)) throw new Error(`fileNameFor: "${id}" is not a card id`);
	return `${id.padStart(4, "0")}.json`;
}

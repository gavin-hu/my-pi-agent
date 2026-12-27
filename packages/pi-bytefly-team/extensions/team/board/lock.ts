/**
 * One board's write lock: the file a mutation holds across the read of the board, the check it
 * makes against that read, and the write that follows.
 *
 * **The unit is the board, not the card.** A mutation reads the whole board because the rules
 * ask about *other* cards — would this link close a loop, does anything still wait on the card
 * being dropped, has this lane a slot left — so a per-card lock guarded half of one question:
 * two writers on two cards held two locks, read two snapshots, and both passed a rule neither
 * could have passed alone. `#1 dependsOn [2]` beside `#2 dependsOn [1]` closed a loop that
 * `wouldCycle` refuses for one caller, and two claims each read `plan: 2/3` and both entered.
 * One name per board is the smallest window those questions fit in, and a board is tens of
 * files, so what the wider window costs is the contention of one rename.
 *
 * The exclusive create is the decision, not a read before it: two sessions that both see a
 * free lock cannot both write it, because the second `wx` fails. A holder needs one board read
 * and one rename, so a file still there seconds later is a process that died inside that
 * window — it is taken over rather than waited on, and only the holder's own token lets it
 * release a file.
 *
 * Neither removal here is a plain unlink. A stat and a removal are two instants, and so are a
 * read and a removal: by the second one, the name may hold a rival's fresh file instead of the one
 * that was judged, and removing it frees the board for two writers at once. So both the takeover
 * and the release remove through `removeIfProven`, which proves the file it moved aside — the one
 * that was really there — and puts a fresh rival's back.
 *
 * Three things this lock is deliberately not. `create` takes none: it allocates an id nobody
 * has used and reads directory names, so it cannot break a board-wide rule, and an add landing
 * beside a claim is the one pair that is free. Reads take none: a snapshot is a read, and the
 * next one is true. And a mutation must not start another while it holds this lock — it would
 * wait out its own window and its own retries — which is why `store.mutate`'s suite seam is
 * called before the lock is taken, not inside it.
 */

import { randomUUID } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";

/**
 * The board's writer, loaded with the first call that needs one.
 *
 * A lock is taken and given back inside a write, and nothing a reveal needs; keeping it off the
 * registration path keeps each entry's static graph small, and this one loader
 * is the entry's only deferral of the writer. The module cache makes the ask after the first one free.
 */
let writer: Promise<typeof import("./write.ts")> | undefined;
export const writerOf = () => (writer ??= import("./write.ts"));

/** How long one acquisition waits for a live holder before answering nothing. */
const LOCK_WAIT_MS = 750;

/** An age past which a lock is abandoned: a board read and a rename never take this long. */
const LOCK_STALE_MS = 2_000;

/** The first wait between attempts, doubling to the cap below. */
const BACKOFF_START_MS = 2;

/** The most one retry sleeps, so contention still answers within the wait. */
const BACKOFF_MAX_MS = 25;

/** How many abandoned locks one acquisition clears before it stops trying. */
const TAKEOVERS = 2;

/** The lock's one name, in whichever directory holds it. */
/**
 * The file holding the store's one write lock.
 *
 * Named for the root it guards rather than for the board that first needed it. The name changed
 * with the root, so an outdated pane holding the old name does not exclude this one: the upgrade is
 * a restart of every pane, which is what this package says about any release that moves a store.
 */
export const RECORD_LOCK_NAME = ".lock-team";

/** What one holder wrote: who, and the token that makes it theirs. */
interface Held {
	pid: number;
	token: string;
}

/** A lock this acquisition holds, and the one call that gives it back. */
export interface BoardLock {
	/** Remove the lock file, if it still carries this acquisition's token. */
	release(): Promise<void>;
}

/**
 * The lock file for one board, in the directory a caller keeps it in.
 *
 * That directory is a board's own only when the store is built by hand over one. The product
 * keeps it in the agent directory's `presence/`, because a lock *inside* the store is the one
 * thing a sync client must not replicate: a live holder on another machine would be read as a
 * local process and taken over after the age rule, while a replicated idle lock would block a
 * writer here for that same window.
 */
export function lockPathFor(dir: string): string {
	return join(dir, RECORD_LOCK_NAME);
}

/** What a caller may vary: a suite proves the age rule without waiting for it. */
export interface LockOptions {
	/** How long to wait for a live holder. */
	waitMs?: number;
	/** The age past which a lock is abandoned. */
	staleMs?: number;
	/** The clock, in epoch milliseconds. */
	now?: () => number;
	/**
	 * A suite's seam: the wait between attempts. Product code sleeps with a timer; a case hands a
	 * fake that advances its clock and answers a release without arming a real timer.
	 */
	sleep?: (ms: number) => Promise<void>;
	/**
	 * A suite's seam: the exclusive create, so a case can hand the loop the errno a platform
	 * answers. `EPERM` cannot be provoked on macOS or Linux, and it is the one refusal this
	 * module reads that a suite could not otherwise reach. The product supplies nothing.
	 */
	create?: CreateLock;
	/**
	 * A suite's seam: runs after the age check answered and before the abandoned lock is removed,
	 * which is the one window a case cannot otherwise reach. A rival's create fires before the
	 * check, so a lock written from that seam is never stale; the window opens only once the stat
	 * has been made and the name may already be somebody else's file.
	 */
	beforeTakeOver?: (path: string) => Promise<void>;
}

/** The exclusive create one acquisition makes at the lock's name. */
type CreateLock = (path: string, text: string) => Promise<void>;

/** The product's create: the file appears only if nobody else's did. */
const createLock: CreateLock = (path, text) =>
	writeFile(path, text, { encoding: "utf-8", flag: "wx", mode: FILE_MODE });

/**
 * Take the board's write lock, or answer nothing when a live writer held it for the whole wait.
 *
 * The answer is the lock itself: a caller that got one holds the board, and a caller that got
 * nothing has not written and is free to read again.
 */
export async function lockBoard(dir: string, options: LockOptions = {}): Promise<BoardLock | undefined> {
	const path = lockPathFor(dir);
	const waitMs = options.waitMs ?? LOCK_WAIT_MS;
	const staleMs = options.staleMs ?? LOCK_STALE_MS;
	const now = options.now ?? Date.now;
	const create = options.create ?? createLock;
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const held: Held = { pid: process.pid, token: randomUUID() };
	const text = JSON.stringify(held);
	// The directory may be one the store does not otherwise use — `presence/` is created on the
	// first write — so the create is asked to make it: a missing directory would fail as an
	// error, not as a taken name. Owner-only like every other store, which is what narrows a
	// `presence/` a session from before this policy left at the umask's mode.
	ensurePrivateDir(dir);
	const deadline = now() + waitMs;
	let takeovers = 0;
	let delay = BACKOFF_START_MS;
	for (;;) {
		try {
			await create(path, text);
			return { release: () => clearLock(path, held.token) };
		} catch (error) {
			if (!inTheWay(error)) throw error;
		}
		// Somebody's file is in the way. A fresh one is theirs to keep; an abandoned one is
		// cleared so that the next create — the decision — can be made again.
		if (takeovers < TAKEOVERS && (await abandoned(path, now, staleMs))) {
			takeovers += 1;
			await options.beforeTakeOver?.(path);
			// The stat above and this removal are two instants, and the file at the name by the
			// second one may be the fresh lock these two calls were racing to write. Removing it
			// is how both writers entered: the loser's create then succeeded on the name the
			// winner had just taken, and neither learned that the other was in. So the removal
			// proves the age rule again on the copy it moved aside — a fresh lock goes back, and
			// the create that follows is what decides between this call and that rival.
			const { removeIfProven } = await writerOf();
			await removeIfProven(path, (moved) => abandoned(moved, now, staleMs));
			continue;
		}
		if (now() >= deadline) return undefined;
		await sleep(delay);
		delay = Math.min(delay * 2, BACKOFF_MAX_MS);
	}
}

/**
 * Whether a refused create means somebody's file is in the way.
 *
 * `EEXIST` is the POSIX answer. `EPERM` is Windows' answer to the same race: a rival's create
 * and `rm` overlap, the name is still delete-pending, and the create is refused as access denied
 * rather than as existing — libuv maps `ERROR_ACCESS_DENIED` to `EPERM`. It cannot be told from a
 * directory this process may not write, so the wait is what separates them: contention clears
 * within a poll or two, and a permission problem answers nothing at the deadline instead of
 * throwing an errno out of a write nobody made.
 */
function inTheWay(error: unknown): boolean {
	return hasErrorCode(error, "EEXIST") || hasErrorCode(error, "EPERM");
}

/** Whether the file at `path` is older than the bar a held lock may pass. */
async function abandoned(path: string, now: () => number, staleMs: number): Promise<boolean> {
	const info = await stat(path).catch(() => undefined);
	return info !== undefined && now() - info.mtimeMs > staleMs;
}

/**
 * Give the lock back, if it is still this acquisition's.
 *
 * A takeover leaves the old holder with a token that is no longer in the file, so its release
 * finds somebody else's record and leaves it: the writer that took over is the one that holds
 * the board now, and a late release must not open it to a third.
 */
async function clearLock(path: string, token: string): Promise<void> {
	const raw = await readFile(path, "utf-8").catch(() => undefined);
	if (raw === undefined || tokenOf(raw) !== token) return;
	// A read and an unlink are two instants, and a takeover that landed between them would lose
	// the lock it had just written — leaving two writers holding it. So the file is moved aside
	// and the token asked again on the copy that was really there, which is one instant.
	const { removeIfProven } = await writerOf();
	await removeIfProven(path, async (moved) => tokenOf(await readFile(moved, "utf-8").catch(() => "")) === token);
}

/** The token a lock file carries, or nothing when it is unreadable or not a lock. */
function tokenOf(raw: string): string | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null) return undefined;
	const token = (parsed as { token?: unknown }).token;
	return typeof token === "string" ? token : undefined;
}

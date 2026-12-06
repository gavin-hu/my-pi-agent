/**
 * Where a browser boot's Playwright profile goes, and the window that puts it there.
 *
 * `chromium.launchServer` keeps a profile for the browser's life and creates it under
 * `os.tmpdir()` — that is, `TMPDIR` — so a directory a caller owns is reachable only by pointing
 * that variable at it for the length of the call. Two things follow, and both live here rather
 * than in `chrome.ts`:
 *
 * - the name Playwright gives the directory, because the lease's reclaim and `sweep-profiles.ts`
 *   read it, and neither should load a browser driver to look at a string;
 * - the window, because `TMPDIR` is the process's and not the call's: a second boot inside the
 *   first boot's window would read the first's value, so a window is one launch wide and its end
 *   is a `finally` — a launch that throws still puts the old value back.
 */

/** The prefix of the profile directory Playwright creates under the temp directory it is handed. */
export const PROFILE_PREFIX = "playwright_chromiumdev_profile-";

/** The windows asked for so far, so a second one waits for the first to close. */
let windows: Promise<unknown> = Promise.resolve();

/**
 * Run `body` with `TMPDIR` pointing at `dir`, once every window before it has closed.
 *
 * The restore is a `finally` inside the turn, so the old value goes back whether the body resolves,
 * rejects, or throws before its first await, and it covers every await the body makes: the turn
 * does not close until the body has. The queue's own link swallows a rejection so the next window
 * still opens, while the caller receives it unchanged.
 */
export function withTempDir<T>(dir: string, body: () => Promise<T>): Promise<T> {
	const turn = windows.then(async () => {
		const saved = process.env.TMPDIR;
		process.env.TMPDIR = dir;
		try {
			return await body();
		} finally {
			if (saved === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = saved;
		}
	});
	windows = turn.catch(() => undefined);
	return turn;
}

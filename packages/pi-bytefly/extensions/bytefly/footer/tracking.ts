/**
 * The branch's tracking state, read off frame.
 *
 * `⎇ main` says where the work lands; `+2` says whether it has. The counts are a git read, so they
 * follow the anchor's rule — the bar draws a held value and the read is a session event — with one
 * difference that matters: a directory is a property of the checkout and stays put, while a count moves
 * on every commit and every fetch. So this reader keeps no directory key at all. It is asked to look
 * again at each settle point (an install, a turn's start, its end, and a branch change) and pays one
 * `rev-list` there; a frame only ever asks {@link TrackingReader.value}.
 *
 * A failed read is not a zero. The last counts stand, because "cannot tell" and "nothing to push" are
 * the two answers a reader acts on differently, and a bar that blinked between them on every slow `git`
 * would be worse than one that is a commit behind. A branch with no upstream answers with nothing at
 * all — that is the ordinary state of a fresh branch, and it draws no count rather than `+0 −0`.
 *
 * The module loads by `import()` from the footer's install, so a bar nobody has drawn pays nothing.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";

/** Host seams, injected by the composition root and by tests. */
export interface TrackingDeps {
	/**
	 * The branch's distance from the commit it tracks for `cwd`, or `undefined` when nothing tracks it.
	 *
	 * Absent, this asks git once: `rev-list --left-right --count @{upstream}...HEAD`.
	 */
	read?: (cwd: string) => Promise<Tracking | undefined>;
}

/** What the footer asks this for: the counts to draw, and the moment to look again. */
export interface TrackingReader {
	/** The counts to draw, or `null` before a read lands, after one failed, or with no upstream. */
	value(): Tracking | null;
	/** Read again; `true` when the counts the bar would draw changed. */
	sync(ctx: ExtensionContext): Promise<boolean>;
	/** Forget the counts, so the next session reads its own. */
	clear(): void;
}

/** The production read: one `rev-list` through the host's execution seam. */
function gitTracking(pi: Pick<ExtensionAPI, "exec">): (cwd: string) => Promise<Tracking | undefined> {
	return async (cwd) => {
		const [{ createExecRunner }, { tracking }] = await Promise.all([
			import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts"),
			import("@gavin-hu/pi-bytefly/lib/host/git/read.ts"),
		]);
		return tracking(createExecRunner(pi), cwd);
	};
}

export function createTrackingReader(pi: Pick<ExtensionAPI, "exec">, deps: TrackingDeps = {}): TrackingReader {
	const read = deps.read ?? gitTracking(pi);
	let held: Tracking | null = null;

	return {
		value: () => held,
		sync: async (ctx) => {
			let next: Tracking | undefined;
			try {
				next = await read(realPathOfNearest(resolveEffectiveCwd(ctx.cwd)));
			} catch {
				// Keep the last counts: a failed read is not a branch that caught up.
				return false;
			}
			const value = next ?? null;
			const changed = held?.ahead !== value?.ahead || held?.behind !== value?.behind;
			held = value;
			return changed;
		},
		clear: () => {
			held = null;
		},
	};
}

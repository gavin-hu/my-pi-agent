/**
 * The session's one shared page holder.
 *
 * The page's shapes live in `page/types.ts`; this module is the state a holder keeps and the
 * deferred open that creates the page on the first door that needs it. A tree-only page is
 * shared across replacement sessions through `page/workspace.ts`; a review page stays here
 * with its session.
 */

import type { Teardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import type { Page, PageEnd, PageHolder, PageOutcome, PageStopOptions, ReviewPart, ReviewSeam } from "./types.ts";

/**
 * A seam that answers one part to both questions.
 *
 * What a caller mounts when the diff's state is already in hand — a suite's stub, a shot's fixture —
 * rather than the session's, which makes the part on the first request for one.
 */
export function heldReview(part: ReviewPart): ReviewSeam {
	return { read: () => part, ready: async () => part };
}

/** One holder, made by the entry and handed to both doors. */
export function createPageHolder(): PageHolder {
	let held: Page | undefined;
	let seam: ReviewSeam | undefined;
	let teardown: Teardown | undefined;
	const ends = new Set<(reason: PageEnd) => void | Promise<void>>();

	const teardownOf = async (): Promise<Teardown> =>
		(teardown ??= (await import("@gavin-hu/pi-bytefly/lib/host/teardown.ts")).createTeardown());
	const finish = async (reason: PageEnd, options: PageStopOptions = {}): Promise<void> => {
		const page = held;
		held = undefined;
		if (page !== undefined) {
			if (reason === "release") await page.close();
			else {
				const close = await teardownOf();
				await close.close(
					"codebase",
					() => page.close(),
					options.notify === undefined ? {} : { notify: options.notify },
				);
			}
		}
		for (const cleanup of [...ends]) await cleanup(reason);
	};
	const holder: PageHolder = {
		current: () => held,
		async ensure(options): Promise<PageOutcome> {
			if (held !== undefined) return { kind: "served", page: held };
			// The page is the whole surface, so it arrives with the first door that needs it; the tree's
			// config comes with it, so no second module of this entry defers the loader.
			const [{ openPage }, { loadConfig }] = await Promise.all([import("../page.ts"), import("../config/browse.ts")]);
			const filled = options.config === undefined ? { ...options, config: loadConfig(options.cwd ?? "") } : options;
			// The holder's seam, not the caller's: whichever door mounted the page, the address it
			// claimed serves both drawings.
			const installed = options.review ?? seam;
			const outcome = await openPage({
				...filled,
				...(installed === undefined ? {} : { review: installed }),
				// One abandonment path for the whole page, not whichever door asked for it first.
				onAbandoned: () => void holder.stop("abandoned"),
				page: holder,
			});
			if (outcome.kind === "served") held = outcome.page;
			return outcome;
		},
		attachReview(installed) {
			seam = installed;
		},
		review: () => seam,
		onPageEnd(cleanup) {
			ends.add(cleanup);
			return () => {
				ends.delete(cleanup);
			};
		},
		release: () => finish("release"),
		stop: (reason = "stop", options) => finish(reason, options),
	};
	return holder;
}

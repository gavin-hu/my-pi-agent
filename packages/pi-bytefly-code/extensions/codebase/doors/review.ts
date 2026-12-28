/**
 * review — the diff door: a change served as a page a person comments on, line by line.
 *
 * Registers the `code_review` tool and the `/review` command. The page lives on
 * the session's one port, mounted when a call opens it; the comments a reviewer
 * sends come back as one notice at the session's next turn, and the tool reads
 * them back in full. Nothing is written to the working tree: the review is the
 * session's, and its comments leave through the transcript.
 *
 * Loaded by ./index.ts, which owns the one enable switch.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { Launch } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import { lazy, type Lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import { registerReviewCommand } from "../command.ts";
import { REVIEW_EXPAND, reviewBurst, type ReviewSend } from "../comment/report.ts";
import type { ReviewSession } from "../comment/session.ts";
import { registerReviewTool } from "../tools.ts";
import type { PageHolder } from "../page/types.ts";
import { createPageHolder } from "./holder.ts";

export interface CodeReviewDeps {
	/** Test seam: skip git readers outside a repository or when a suite says so. */
	repo?: RepoHint;
	/** Record the tab a page asks for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
}

/**
 * The two questions a page asks of the diff's owner: what it holds, and make it exist.
 *
 * `peek` is the door's own loaded value, so a request that only reads the tree never loads the
 * review's modules; `load` is the same ensure a `/review` runs, so a page that gains its diff from
 * a request and the command that names it share one session, one store and one review.
 */
export interface ReviewSource {
	/** The session this process loaded already, or nothing. Synchronous, and never a load. */
	peek(): ReviewSession | undefined;
	/** The session, loaded only when this process has a session context to give it. */
	load(): Promise<ReviewSession | undefined>;
}

/**
 * Give the session's page its diff's half, before any door can mount it.
 *
 * A page mounted by `/browse` used to be the tree alone for the rest of its life, and `/review`
 * refused rather than replace it; the seam is what makes the address serve both drawings whichever
 * door claimed it. Installed at registration, so no mount can be made before it is here.
 */
export function attachReviewSeam(pages: PageHolder, source: ReviewSource): void {
	pages.attachReview({
		read: () => source.peek()?.part(),
		ready: async () => (await source.load())?.part(),
	});
}

/**
 * The diff's door.
 *
 * `pages` is the session's one page, shared with the tree's door: `/browse` and `/review` open the
 * same address, so a door opened on its own gets a holder of its own and the entry passes one.
 */
export function reviewDoor(pi: ExtensionAPI, deps: CodeReviewDeps = {}, pages: PageHolder = createPageHolder()): void {
	/** The session the page serves as, set on every `session_start`. */
	let current: ExtensionContext | undefined;
	/** The comments waiting for a turn to be read in. */
	const sends: ReviewSend[] = [];
	const session: { slot?: Lazy<ReviewSession> } = {};

	/**
	 * The session's page, loaded on the first call.
	 *
	 * The page, its routes, and its view are weight a session that never reviews
	 * should not pay, so the module arrives with the first `code_review` or
	 * `/review`; a shutdown asks `peek` and never starts the load.
	 */
	const ensure = async (ctx?: ExtensionContext): Promise<ReviewSession> => {
		if (ctx !== undefined) current = ctx;
		if (current === undefined) throw new Error("code review needs a running session before it can serve a page");
		const context = current;
		session.slot ??= lazy(async () => {
			const { createReviewSession } = await import("../comment/session.ts");
			return createReviewSession({
				pi,
				ctx: context,
				page: pages,
				...(deps.repo === undefined ? {} : { repo: deps.repo }),
				...(deps.open === undefined ? {} : { open: deps.open }),
				...(deps.launch === undefined ? {} : { launch: deps.launch }),
				onSent: (comments, id) => {
					sends.push({
						id,
						comments: comments.map((comment) => ({
							rel: comment.rel,
							line: comment.line,
							side: comment.side,
							body: comment.body,
						})),
						at: Date.now(),
					});
				},
			});
		});
		return session.slot.get();
	};

	// The page's diff's half, installed before either door can mount the address: a `/browse` that
	// took `/code` first is the reason this is not passed with an `ensure` call.
	attachReviewSeam(pages, {
		peek: () => session.slot?.peek(),
		load: () => (current === undefined ? Promise.resolve(undefined) : ensure()),
	});

	registerReviewTool(pi, ensure);
	registerReviewCommand(pi, ensure);

	// The page's dialog says "at its next turn", so this burst never asks for one:
	// `wake` is absent, and the drain reports it when a turn does start.
	registerPendingChannel(pi, {
		source: "code-review",
		expand: REVIEW_EXPAND,
		runtime: {
			load: (ctx) => {
				current = ctx;
			},
			shutdown: async () => {
				const loaded = session.slot?.peek();
				session.slot = undefined;
				current = undefined;
				await loaded?.close();
			},
		},
		pending: () => (sends.length === 0 ? undefined : reviewBurst([...sends])),
		settle: (ids) => {
			for (const id of ids) {
				const index = sends.findIndex((send) => send.id === id);
				if (index >= 0) sends.splice(index, 1);
			}
		},
	});
}

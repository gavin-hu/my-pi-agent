/**
 * code-review — serve a diff as a page a person comments on, line by line.
 *
 * Registers the `code_review` tool and the `/review` command. The page lives on
 * the session's one port, mounted when a call opens it; the comments a reviewer
 * sends come back as one notice at the session's next turn, and the tool reads
 * them back in full. Nothing is written to the working tree: the review is the
 * session's, and its comments leave through the transcript.
 *
 * Load with:  pi --extension ./extensions/code-review
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Launch } from "../../lib/surface/browser.ts";
import { isExtensionEnabled } from "../../lib/kernel/host/env.ts";
import { lazy, type Lazy } from "../../lib/kernel/core/lazy.ts";
import { registerPendingChannel } from "../../lib/kernel/host/pending-source.ts";
import { registerReviewCommand } from "./command.ts";
import { REVIEW_EXPAND, reviewBurst, type ReviewSend } from "./report.ts";
import type { ReviewSession } from "./review/session.ts";
import { registerReviewTool } from "./tools.ts";

export interface CodeReviewDeps {
	/** Record the tab a page asks for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
}

export default function codeReview(pi: ExtensionAPI, deps: CodeReviewDeps = {}): void {
	if (!isExtensionEnabled("code-review")) return;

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
		current ??= ctx;
		if (current === undefined) throw new Error("code review needs a running session before it can serve a page");
		const context = current;
		session.slot ??= lazy(async () => {
			const { createReviewSession } = await import("./review/session.ts");
			return createReviewSession({
				pi,
				ctx: context,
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

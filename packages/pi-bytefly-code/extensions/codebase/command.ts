/**
 * `/review`: serve a comparison as a review page, and drive it.
 *
 * Bare `/review` opens the whole change; a preset word opens that comparison instead, and
 * is refused while the page holds a draft or a mark — the same rule the page's own tabs
 * apply, since sent comments survive a scope change. `status` prints the address and what
 * it holds, `stop` closes the page — the page's own comments stay readable through the
 * `code_review` tool either way.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { EnsureSession } from "./tools.ts";
import { statusLine } from "./tools.ts";
import { isReviewPreset, REVIEW_PRESETS } from "./diff/scope.ts";
import { plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

/** The words `/review` completes, in the order it lists them. */
export const REVIEW_WORDS: readonly string[] = [...REVIEW_PRESETS, "status", "stop"];

/** The same words in one line, so a preset added to `REVIEW_PRESETS` cannot leave the usage behind. */
const WORD_LIST = REVIEW_WORDS.join("|");

/** What a bare `/review` does, and what each word after it does. */
export const REVIEW_USAGE = `usage: /review [${WORD_LIST}]`;

export function registerReviewCommand(pi: Pick<ExtensionAPI, "registerCommand">, ensure: EnsureSession): void {
	pi.registerCommand("review", {
		description: `Serve the working tree as a review page and open it: /review [${WORD_LIST}]`,
		getArgumentCompletions: (prefix) => {
			const text = prefix.trimStart();
			if (text.includes(" ")) return null;
			const items = REVIEW_WORDS.filter((word) => word.startsWith(text));
			return items.length > 0 ? items.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const word = args.trim().split(/\s+/)[0] ?? "";
			if (word !== "" && !isReviewPreset(word) && word !== "status" && word !== "stop") {
				ctx.ui.notify(`review: ${REVIEW_USAGE}`, "error");
				return;
			}
			const session = await ensure(ctx);
			if (word === "status") {
				ctx.ui.notify(`review: ${statusLine(await session.status())}`, "info");
				return;
			}
			if (word === "stop") {
				const status = await session.status();
				await session.close();
				ctx.ui.notify(
					status.url === undefined
						? "review: not running"
						: `review: stopped — ${plural(status.sent, "comment")} sent this session`,
					"info",
				);
				return;
			}
			// The page prints its own address and the reason it has no diff; nothing is
			// repeated here, so one open is one pair of lines.
			await session.open({ ...(isReviewPreset(word) ? { scope: word } : {}) }, ctx);
		},
	});
}

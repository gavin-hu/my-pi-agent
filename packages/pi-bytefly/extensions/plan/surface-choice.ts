/**
 * The one place a plan's reading surface is asked for.
 *
 * Both doors use the same two labels and the same parser, so `present`'s review and `/plans`' read
 * cannot disagree about what “Terminal” or “Browser page” means. A dismissal takes the terminal:
 * the reader is already there, and the screen's own `Esc` is the explicit way to stop.
 */

import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { dialogLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import {
	parseSurfaceOption,
	type ReviewSurface,
	surfaceOptions,
	surfaceQuestion,
	viewSurfaceQuestion,
} from "./render/dialog.ts";

async function askSurfaceQuestion(
	ctx: ExtensionToolContext,
	question: (language: "en" | "zh") => string,
): Promise<ReviewSurface> {
	const language = dialogLanguage(ctx);
	const answer = await ctx.ui.select(question(language), surfaceOptions(language));
	return parseSurfaceOption(answer ?? "") ?? "terminal";
}

/** Ask where a plan review opens: terminal or browser page. */
export function askReviewSurface(ctx: ExtensionToolContext): Promise<ReviewSurface> {
	return askSurfaceQuestion(ctx, surfaceQuestion);
}

/** Ask where a stored plan is read from `/plans`: terminal or browser page. */
export function askViewSurface(ctx: ExtensionToolContext): Promise<ReviewSurface> {
	return askSurfaceQuestion(ctx, viewSurfaceQuestion);
}

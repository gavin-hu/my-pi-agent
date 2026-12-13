/**
 * The island one page request is answered with, built where the round's facts already live.
 *
 * It is a factory rather than a function of arguments because every fact it needs is a *live* one:
 * the plan a round serves, the baseline the previous review left, the round's own number and whether
 * this round may approve. A snapshot of any of them is the bug this shape exists to avoid — the page
 * outlives the round that built it.
 *
 * A comparison is the same island with another text as its baseline, which is why the module takes
 * no diff code: the marks the page draws are the island's, so a picked revision is compared by the
 * reading that compares every review.
 */

import type { ReviewPageData } from "../web-payload.ts";
import { reviewPageData } from "../web-payload.ts";
import type { InteractionLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import type { SectionDigest } from "../../doc/digest.ts";
import type { ReviewCaller } from "../../types.ts";
import type { ApprovalEffects } from "../../types.ts";
import { comparedBaseline, readRevisionText, type RevisionText } from "./revisions.ts";

/** What the island reads of the round it belongs to: every member is read per request. */
export interface IslandFacts {
	/** The page's mount, e.g. `/plan/3f9c21aa`. */
	base(): string;
	/** The plan's path as the store knows it, for the page's own title. */
	path(): string;
	/** The plan's file name for the round being served. */
	planPath(): string;
	/** The text this request renders, re-read from the store. */
	content(): Promise<string>;
	/** The section digests the previous review left. */
	baseline(): SectionDigest[] | undefined;
	/** The words that review showed, when this branch keeps them. */
	baselineText(): string | undefined;
	/** The round this request belongs to, which is what makes a page wait on the right ask. */
	round(): number;
	/** Whether this round may approve. */
	canApprove(): boolean;
	/** The chat's language, so the page's words are the session's. */
	language(): InteractionLanguage | undefined;
	/** What approving would do, for the dialog's own words. */
	approval(): ApprovalEffects | undefined;
	/** The revision to compare against, when the page named one. */
	against?(id: string): Promise<RevisionText | undefined>;
}

/**
 * Build the island for one request, or `undefined` when the page named a revision that is gone.
 *
 * `against` is a revision id: the island is then built as a review of *that* text, so the page's own
 * changed marks and replaced words draw the difference and no second implementation of one exists.
 */
export function islandBuilder(facts: IslandFacts) {
	return async (caller: ReviewCaller, token: string, against?: string): Promise<ReviewPageData | undefined> => {
		const content = await facts.content();
		const picked = against === undefined ? undefined : await readRevisionText(facts.planPath(), against);
		if (against !== undefined && picked === undefined) return undefined;
		const baseline = facts.baseline();
		const baselineText = facts.baselineText();
		const approval = facts.approval();
		return reviewPageData({
			base: facts.base(),
			path: facts.path(),
			content,
			...(picked === undefined
				? { ...(baseline === undefined ? {} : { baseline }), ...(baselineText === undefined ? {} : { baselineText }) }
				: comparedBaseline(picked)),
			caller,
			token,
			round: facts.round(),
			canApprove: facts.canApprove(),
			...(facts.language() === undefined ? {} : { language: facts.language() }),
			...(approval === undefined ? {} : { approval }),
		});
	};
}

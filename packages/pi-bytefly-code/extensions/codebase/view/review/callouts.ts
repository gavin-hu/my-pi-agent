/**
 * The review pane's callouts: one `bf-notice` each, with the review's own class for placement.
 *
 * The notice owns the shape and tone; this module only words the five states the pane can be in —
 * the omitted-file cap, a stale diff, a refused switch, the rail filter's note and the orphans list —
 * so `page.ts` places them without spelling a box.
 */

import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { button, notice } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";

/** What a refused switch says, as the page carries it. */
interface Refusal {
	title: string;
	message: string;
	asked?: string;
}

/** The five notices the review's pane places. */
export interface ReviewCallouts {
	/** The file cap's warning, or `""` when the page listed every file. */
	omitted: string;
	/** The stale-diff warning, or `""` when the tree has not moved. */
	banner: string;
	/** The refusal band, or `""` when the address asked for nothing refused. */
	refused: string;
	/** The hidden rail-filter note. */
	filterNote: string;
	/** The hidden list of comments and drafts whose line is gone. */
	orphans: string;
}

/** The review page's five notices, each the kit's callout with its own placement class. */
export function reviewCallouts(input: {
	notice?: Refusal;
	omitted: number;
	files: number;
	stale: boolean;
}): ReviewCallouts {
	const omitted =
		input.omitted > 0
			? notice({
					tone: "warn",
					className: "rv-banner",
					caption: `${input.omitted} more file${input.omitted === 1 ? "" : "s"}`,
					sentence: `changed in this scope — the page lists the first ${input.files}. Review the rest in a narrower scope.`,
				})
			: "";
	const banner = input.stale
		? notice({
				tone: "warn",
				className: "rv-banner",
				caption: "The diff moved",
				sentence: "since this review started — comments stay on the line they named.",
			})
		: "";
	const refused =
		input.notice === undefined
			? ""
			: notice({
					tone: "danger",
					className: "rv-banner",
					caption: input.notice.title,
					sentence: `${input.notice.message}${input.notice.asked === undefined ? "" : ` Asked for ${input.notice.asked}.`}`,
				});
	const filterNote = notice({
		tone: "accent",
		id: "rv-filter-note",
		className: "rv-filter-note",
		hidden: true,
		sentenceId: "rv-filter-note-text",
		action: button({ label: "Clear", id: "rv-filter-clear" }),
	});
	const orphans = notice({
		tone: "warn",
		id: "rv-orphans",
		className: "rv-orphans",
		hidden: true,
		captionId: "rv-orphans-head",
		body: raw(`<div class="rv-orphans__list" id="rv-orphans-list"></div>`),
	});
	return { omitted, banner, refused, filterNote, orphans };
}

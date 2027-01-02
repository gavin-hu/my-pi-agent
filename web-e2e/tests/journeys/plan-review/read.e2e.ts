/**
 * The served plan review page: its blocks, keyboard steps, view filter, outline jump and the
 * read-only viewer page, driven in headless Chrome over the review page object.
 *
 * Carries the kept browser cases of `web-behaviour.e2e.ts` (the retired `web-behaviour.test.ts`,
 * `web-jump.test.ts`'s served cases and `web-view.test.ts`'s served case). The step-item and
 * empty-block markup claims live in `web-markup.test.ts`; the static geometry is the plan visual
 * matrix's.
 */

import { beforeEach, describe, expect, test } from "../../../fixtures/test.ts";
import type { ReviewCaller } from "@gavin-hu/pi-bytefly/extensions/plan/types.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import {
	mountReview,
	openPlanTab,
	openReview,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../../fixtures/plan.ts";
import { harness } from "../../../fixtures/test.ts";
import { ReviewPage } from "../../../pages/review.page.ts";

const VIEWER: ReviewCaller = { role: "viewer" };
const VIEWER_PAGE: Partial<ReviewPageData> = { role: "viewer", canApprove: false };

async function reviewed(url: string, size?: { width: number; height: number }): Promise<ReviewPage> {
	return new ReviewPage(await openPlanTab(url, size));
}

describe("the served review", () => {
	test("draws the plan's blocks and names the plan in the header", async () => {
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		await expect(review.title()).toHaveText("Add rate limiting");
		await expect(review.blocks()).toHaveCount(4);
		// A heading block is an anchor, because a comment's `anchor` is its line.
		await expect(review.block(3)).toContainText("Rollout");
	});

	test("boots with no script error, and its keys and view control answer @smoke", async () => {
		// The bundle is a string: no checker reads it, so the page itself is the only proof
		// that every helper it calls travelled with it. An undefined name there is a
		// ReferenceError on the first render, and the keymap's is on every content key.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "needs a rollback step")],
		});
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		const errors = review.watchErrors();
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(errors).toEqual([]);

			// `j` walks the blocks the page drew, and `k` walks back: the two keys that read the
			// table, the surface, and the block list the bundle has to carry.
			await review.press("j");
			await review.press("j");
			expect(await review.activeLine()).toBe("1");
			// The step is the reader's, not only the wash's: the keyboard lands on the block and the
			// quiet region says where in the document that is (#1723).
			expect(await review.focusedBlockLine()).toBe("1");
			await expect(review.announce()).toHaveText(/^Block 2 of \d+$/);
			await review.press("k");
			expect(await review.activeLine()).toBe("0");
			await expect(review.announce()).toHaveText(/^Block 1 of \d+$/);

			// The view control is one filter over what was drawn: the annotated block and the
			// headings stay, and the note under the switch says how much it is hiding.
			await review.showView("comments");
			expect(await review.visibleBlockLines()).toEqual(["0", "1", "3"]);
			await expect(review.viewNote()).toContainText("3 of 4");
			// A throw inside a handler is invisible in an image and fatal to the feature, so
			// the click gets the same clean-console assertion the boot did.
			expect(errors).toEqual([]);
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("a filtered view hides a thread with its block, and the keys stay on what is shown", async () => {
		// One changed paragraph, one comment on a paragraph that did not change: the note has
		// no text left to refer to, so it goes with its block, and the keyboard has no business
		// landing on a block the reader cannot see.
		const local = await mountReview({
			...REVIEW_PAGE,
			changed: [1],
			blockMarks: true,
			notes: [reviewNote(4, "needs a rollback step")],
		});
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.showView("changed");
			await expect(review.noteThread(4)).toBeHidden();

			await review.press("j");
			expect(await review.activeLine()).toBe("0");
			await review.press("j");
			expect(await review.activeLine()).toBe("1");
			// The next block is the hidden one: the step skips it and lands on the heading after.
			await review.press("j");
			expect(await review.activeLine()).toBe("3");
			// Nothing visible is left past it, so the reader stays where they are.
			await review.press("j");
			expect(await review.activeLine()).toBe("3");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("a view click refuses while a comment is half-written", async () => {
		// The filter repaints the document, and the repaint closes the composer: the click
		// answers with the same sentence the ways off the page use, and the text stays put.
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		await review.clickAdd(1);
		await review.fillComposer("half a thought");
		await review.showView("comments");
		await expect(review.composer()).toHaveCount(1);
		await expect(review.status()).toContainText("Add or discard the comment you are writing.");
	});

	test("a settled review offers no comment control, and the key opens nothing", async () => {
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		await review.clickApprove();
		await review.clickApproveConfirm();
		// The review ends without returning to the terminal, because the stub answers the post.
		await expect(review.addControls()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
		// The stored note stays as the record, with no verb left on its card either.
		await expect(review.comments()).toHaveCount(1);
		await expect(review.commentActions()).toHaveCount(0);
		await expect(review.liveChip()).toContainText("approved");
		await expect(review.status()).toContainText("Approved");

		// `c` would otherwise open a composer for a note nothing could save.
		await review.press("c");
		await expect(review.composer()).toHaveCount(0);
	});

	test("v cycles what the page shows, and refuses over a half-written comment", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, changed: [1], blockMarks: true });
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(await review.pressedViewValue()).toBe("all");
			await review.press("v");
			expect(await review.pressedViewValue()).toBe("changed");
			// The paragraph that did not change is gone; the headings and the changed one stay.
			await expect(review.visibleBlocks()).toHaveCount(3);
			await review.press("v");
			expect(await review.pressedViewValue()).toBe("comments");
			await review.press("v");
			expect(await review.pressedViewValue()).toBe("all");

			// Cycling repaints, which closes the composer: a typed comment refuses it. The key
			// only reaches the page once the textarea has given up the keyboard, so the reader's
			// focus is moved out (the composer stays open).
			await review.clickAdd(1);
			await review.fillComposer("half a thought");
			await review.blurActive();
			await review.press("v");
			expect(await review.pressedViewValue()).toBe("all");
			await expect(review.composer()).toHaveCount(1);
			expect(await review.composerTextValue()).toBe("half a thought");
			await expect(review.status()).toContainText("Add or discard the comment you are writing.");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("n walks the commented blocks, and steps over one the view hides", async () => {
		// Three notes: the heading, the changed paragraph, and a paragraph the Changed view
		// hides. The walk lands on the two it can show and never on the one it cannot.
		const local = await mountReview({
			...REVIEW_PAGE,
			changed: [1],
			blockMarks: true,
			notes: [reviewNote(0, "on the title"), reviewNote(1, "on the change"), reviewNote(4, "on the roll-out")],
		});
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.press("v");
			await review.press("n");
			expect(await review.activeLine()).toBe("0");
			await review.press("n");
			expect(await review.activeLine()).toBe("1");
			// Block 4 carries a note and is hidden: the walk stops rather than landing on it.
			await review.press("n");
			expect(await review.activeLine()).toBe("1");
			await review.press("N");
			expect(await review.activeLine()).toBe("0");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("Resolve settles a note, and the counts say so", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "mine to settle"), reviewNote(4, "the other one")],
		});
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.comments().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.commentTotal()).toHaveText("2");
			// The owner writes every note, so each carries its own actions.
			await expect(review.commentActions()).toHaveCount(2);

			await review.clickResolve(0);
			await expect(review.commentCard(0)).toHaveClass(/bf-comment--resolved/);
			// Settled: the body stays — a quote is not stored, so the text is the record.
			await expect(review.resolvedCommentBody()).toHaveText("mine to settle");
			await expect(review.commentTotal()).toHaveText("1 open \u00b7 1 resolved");
			// The other three figures follow the same tally: the band's chip says it in words and the
			// column's head keeps the list's length with the split beside it — no figure can answer "how
			// many notes" differently from another (#1674) — while the header names the turn and no figure.
			await expect(review.notesCount()).toHaveText("2");
			await expect(review.notesOpen()).toHaveText("\u00b7 1 open");
			await expect(review.bandComments()).toHaveText("1 open");
			await expect(review.liveText()).not.toContainText("open");
			// Reopen puts it back.
			await review.clickResolve(0);
			await expect(review.commentCard(0)).not.toHaveClass(/bf-comment--resolved/);
			await expect(review.commentTotal()).toHaveText("2");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("opens the composer from a block's control, and Escape peels it before the review", async () => {
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		// The control is one per block and is what a reader clicks; it is inside the rail.
		await review.clickAdd(1);
		await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
		await review.fillComposer("add a retry cap");
		// Escape closes the composer and nothing else: the review is still open, so a
		// second Escape would be the one that leaves it.
		await review.press("Escape");
		await expect(review.composer()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
		await expect(review.plan()).toBeAttached();
	});

	test("shows a stored note in the notes column, and counts it", async () => {
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		await expect(review.commentBody()).toContainText("needs a rollback step");
		// The thread is a row of the column, not a part of the document's flow.
		await expect(review.threadCards(3)).toHaveCount(1);
		await expect(review.planComments()).toHaveCount(0);
		// The block the note is placed under says so, and the header's count agrees.
		await expect(review.block(3)).toHaveClass(/bf-block--commented/);
		await expect(review.commentTotal()).toHaveText("1");
		// The owner writes every note, and the page says so rather than naming a stranger.
		await expect(review.commentLabel()).toHaveText("You");
	});

	test("draws a note whose words moved under its section, with the quote it was written on", async () => {
		// The record names a section and quotes the words; the plan the reader is looking at no
		// longer holds them where it did, so the note falls to the section's heading and the quote
		// says what it was about. Nothing claims a guess: there is no `moved` flag to claim.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(3, "needs a rollback step", { quote: "Ship behind a flag." })],
		});
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.commentBody().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.block(3)).toHaveClass(/bf-block--commented/);
			await expect(review.commentQuote()).toHaveText("\u201cShip behind a flag.\u201d");
			await expect(review.commentBody().first()).toHaveText("needs a rollback step");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});
});

describe("the review's blocks", () => {
	/** A heading, one run of four items, and the paragraph that ends it. */
	const RUN = {
		...REVIEW_PAGE,
		blocks: [
			{ start: 0, end: 0, kind: "heading", lines: ["# Steps"], level: 1, text: "Steps" },
			{
				start: 1,
				end: 1,
				kind: "list",
				lines: ["- a plain bullet"],
				item: { ordered: false, indent: 0, marker: "-", content: "a plain bullet", task: null },
			},
			{
				start: 2,
				end: 2,
				kind: "list",
				lines: ["- [x] a done step"],
				item: { ordered: false, indent: 0, marker: "-", content: "a done step", task: "done" },
			},
			{
				start: 3,
				end: 3,
				kind: "list",
				lines: ["1) an ordered step"],
				item: { ordered: true, indent: 0, marker: "1)", content: "an ordered step", task: null },
			},
			{
				start: 4,
				end: 4,
				kind: "list",
				lines: ["2. a second numbered step"],
				item: { ordered: true, indent: 0, marker: "2.", content: "a second numbered step", task: null },
			},
			{ start: 5, end: 5, kind: "paragraph", lines: ["After the list."] },
		],
		notes: [],
		outline: [{ id: "s-0", line: 0, level: 1, text: "Steps" }],
	} satisfies ReviewPageData;

	test("draws the review's list run as written, with no blank block between items", async () => {
		// The markup claim (one item per block, no empty block, run-end on the last) lives in
		// `web-markup.test.ts`; the behaviour here is that the served page draws the run and the
		// gap sits only after it.
		const local = await mountReview(RUN);
		const review = await reviewed(local.url, { width: 1280, height: 900 });
		try {
			await expect(review.planListItems().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			const run = await review.listRunShape();
			expect(run.map((shape) => shape.items)).toEqual([1, 1, 1, 1]);
			expect(run.every((shape) => shape.text.length > 0)).toBe(true);
			const gaps = run.slice(1).map((shape, index) => Math.round(shape.top - (run[index]?.bottom ?? 0)));
			expect(gaps).toEqual([0, 0, 0]);
			expect(run.map((shape) => shape.runEnd)).toEqual([false, false, false, true]);
			expect(run.map((shape) => shape.listMargin)).toEqual(["0px", "0px", "0px", "15px"]);
		} finally {
			await review.park();
			await local.close();
		}
	});
});

describe("the served review's jump", () => {
	test("marks the section, and puts the keyboard on it", async () => {
		const review = new ReviewPage(await openReview((await mountReview(REVIEW_PAGE)).url));
		await expect(review.outlineLinks()).toHaveCount(2);
		await review.clickOutline(1);
		// The arrival: a link scrolls the pane and leaves focus where it was, so the client puts
		// the keyboard on the block it named — the fact a screen reader reads as the section.
		await expect(review.block(3)).toBeFocused({ timeout: REVIEW_PAINT_MS });
		// And the mark still names it after the focus arrives: a focus that scrolled the pane
		// would move the reading line and leave the previous section marked.
		await expect(review.outlineCurrent()).toContainText("Rollout", { timeout: REVIEW_PAINT_MS });
	});

	test("announces the jump without scrolling the pane a second time", async () => {
		// The page has to be tall enough to scroll, or "the pane did not move" is true of a pane
		// that cannot: with the browser's own focus stubbed out, the pane lands where the link put
		// it, and the real page must land in the same place.
		const tall = await mountReview({
			...REVIEW_PAGE,
			blocks: [
				{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"], level: 1, text: "Add rate limiting" },
				...Array.from({ length: 12 }, (_unused, i) => ({
					start: i + 1,
					end: i + 1,
					kind: "paragraph" as const,
					lines: [
						`Start with the token bucket, one bucket per client and one refill per second: ${i}.`,
						`A refusal names the wait, so a client backs off instead of retrying into the same wall: ${i}.`,
					],
				})),
				{ start: 20, end: 20, kind: "heading", lines: ["## Rollout"], level: 2, text: "Rollout" },
				...Array.from({ length: 4 }, (_unused, i) => ({
					start: 21 + i,
					end: 21 + i,
					kind: "paragraph" as const,
					lines: [`Ship behind a flag, and widen it one gateway at a time: ${i}.`],
				})),
			],
			outline: [
				{ id: "s-0", line: 0, level: 1, text: "Add rate limiting" },
				{ id: "s-20", line: 20, level: 2, text: "Rollout" },
			],
		});
		try {
			const suppressed = new ReviewPage(await openReview(tall.url));
			let anchorOnly = 0;
			try {
				await suppressed.suppressFocus();
				await suppressed.clickOutline(1);
				expect(await suppressed.focusCalls()).toEqual([{ id: "s-20", preventScroll: true }]);
				anchorOnly = await suppressed.planScrollTop();
				expect(anchorOnly, "the page must be tall enough for the jump to scroll it").toBeGreaterThan(0);
			} finally {
				await suppressed.close();
			}

			const real = new ReviewPage(await openReview(tall.url));
			try {
				await real.clickOutline(1);
				await expect(real.block(20)).toBeFocused({ timeout: REVIEW_PAINT_MS });
				expect(await real.planScrollTop()).toBe(anchorOnly);
			} finally {
				await real.close();
			}
		} finally {
			await tall.close();
		}
	});
});

describe("the served view", () => {
	let viewUrl = "";

	beforeEach(async () => {
		viewUrl = (
			await mountReview(
				{ ...REVIEW_PAGE, ...VIEWER_PAGE },
				// The real server's answer for this token: a viewer, refused on every write route.
				{ caller: (token) => (token === "tok" ? VIEWER : undefined) },
			)
		).url;
	});

	test("renders the plan, offers nothing to press, and logs no error", async () => {
		const review = new ReviewPage(
			await harness().newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" }),
		);
		const errors = review.watchErrors();
		await review.open(viewUrl);

		// The document is the review's: the same blocks, outline, and facts a reader came for.
		await expect(review.blocks()).toHaveCount(4);
		await expect(review.title()).toHaveText("Add rate limiting");
		await expect(review.factSize()).toContainText("sections");
		await expect(review.finish()).toContainText("View only");

		// And nothing that writes: no control, no bar to hold one, no dialog behind a key.
		await expect(review.approve()).toHaveCount(0);
		await expect(review.save()).toHaveCount(0);
		await expect(review.cancel()).toHaveCount(0);
		await expect(review.actions()).toHaveCount(0);
		// A shared link says whose page it is at the row's left end, which is the one control row a
		// viewer's page draws at all.
		await expect(review.roleChip()).toHaveText("View only");
		await expect(review.readingSection()).toHaveCount(1);
		// A viewer's own page opens no composer: the rail's button is not drawn at all, so
		// hovering a block cannot reveal one.
		await review.hoverBlocksFirst();
		await expect(review.addControls()).toHaveCount(0);
		// The stored note renders read-only: its controls belong to whoever wrote it, and a
		// name in this browser's storage is not a claim to a note.
		await expect(review.comments()).toHaveCount(1);
		await expect(review.commentActions()).toHaveCount(0);

		expect(errors).toEqual([]);
	});
});

describe("the narrow band's fold", () => {
	test("carries the view and both counts in the row while the fold is shut", async () => {
		// The reversal of #729 is only honest if the row keeps what that card protected: a filtered
		// plan that reads as a short one. The fixture is 1 of 3 steps ticked with one stored note,
		// and the view is changed on the page rather than in the bundle, so a chip that never
		// repaints fails here.
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url, { width: 390, height: 900 });
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(await review.bandChips()).toEqual({ view: "All", steps: "1/3 steps", comments: "1 open" });
			await review.toggleFold();
			await review.clickView("comments");
			await review.toggleFold();
			expect(await review.foldOpen()).toBe(false);
			expect((await review.bandChips()).view, "the row follows the view the reader pressed").toBe("Comments");
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("opens the band's fold on a tall outline, and keeps its summary row while the list scrolls", async () => {
		// The flat wrap was eight equal rows with no indentation; the band is the shell's 50vh box,
		// so an open fold pushes the document to half the window and no further, and scrolls instead.
		// The row stays at the band's top while it does, or the only way to shut the fold scrolls
		// away with it. Twelve sections, so the fold has more than the band can show.
		const tall = await mountReview({
			...REVIEW_PAGE,
			outline: Array.from({ length: 12 }, (_, index) => ({
				id: `s-${index}`,
				line: index,
				level: index % 3 === 0 ? 1 : 2,
				text: `Section ${index + 1}`,
			})),
		});
		const review = new ReviewPage(await openPlanTab(tall.url, { width: 390, height: 700 }));
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.toggleFold();
			const open = await review.bandShape();
			expect(open.sectionsOpen).toBe(true);
			expect(open.bandScrolls, "the band scrolls what it cannot show").toBeGreaterThan(0);
			// Scrolled to the bottom, the row is still the row: sticky inside the band.
			await review.scrollSidebarToEnd();
			const scrolled = await review.bandShape();
			expect(
				Math.abs(scrolled.summaryTop - scrolled.headerBottom),
				"the row stays at the band's top",
			).toBeLessThanOrEqual(2);
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await tall.close();
		}
	});
});

describe("the header's second row", () => {
	test("names the section the reading line is in, and clips at the row rather than at a cap", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 360, height: 720 }));
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			// Reading to the end puts a section under the line; the pass is one frame per scroll.
			await review.setPlanScrollTop(4000);
			await expect(review.readingSection()).not.toBeEmpty({ timeout: REVIEW_PAINT_MS });
			const state = await review.readingSectionState();
			// The two agree because one pass writes both. No cap: the line takes the row it is in, and
			// clips at that row's edge rather than at a fixed 24ch with space beside it (#1679).
			expect(state.label).toBe(`\u00a7 ${state.title}`);
			expect(state.maxWidth).toBe("none");
			expect(state.nowrap).toBe("nowrap");
			expect(state.ellipsis).toBe("ellipsis");
			expect(state.actionVisible).toBe(true);
			expect(state.insideTheRow).toBe(true);
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});
});

describe("a fenced line at a narrow width", () => {
	/** A command's target: 202 characters, with no spaces, which outgrows a 1280 panel at any advance. */
	const LONG =
		"/Users/someone/.pi/agent/plans/8872d3adda0e/2026-11-11-1453-instant-board-frames/snapshots/2026-11-12T201200Z/workspaces/my-pi-agent/.pi/worktrees/instant-board-frames/extensions/plan/web/web-narrow.test.ts";

	/** A run with no break opportunity in it at all: no space, no hyphen, no slash. */
	const RUN = "x".repeat(400);

	/** A plan with an unlabelled fence, a highlighted fence, and a run nothing can fold. */
	const FENCED: ReviewPageData = {
		...REVIEW_PAGE,
		blocks: [
			{ start: 0, end: 0, kind: "heading", lines: ["# A plan"], level: 1, text: "A plan" },
			{ start: 1, end: 1, kind: "paragraph", lines: ["Run this:"] },
			// No language on the fence, so the page draws the line as a text node.
			{
				start: 2,
				end: 2,
				kind: "code",
				lines: ["```", `$ pi doctor ${LONG}`, "```"],
				fence: { char: "`", length: 3, info: "" },
				body: [`$ pi doctor ${LONG}`],
			},
			// A named fence, which the session highlights: the same line, one span tall.
			{
				start: 5,
				end: 5,
				kind: "code",
				lines: ["```text", `GET ${LONG}`, "```"],
				fence: { char: "`", length: 3, info: "text" },
				body: [`GET ${LONG}`],
			},
			// A fence with one run and nothing to fold it at: the box scrolls it, at any width.
			{
				start: 8,
				end: 8,
				kind: "code",
				lines: ["```text", RUN, "```"],
				fence: { char: "`", length: 3, info: "text" },
				body: [RUN],
			},
		],
		code: { "5": [`<span class="tok-key">GET</span> ${LONG}`] },
	};

	test("folds the line at its spaces, and keeps every character of it", async () => {
		const local = await mountReview(FENCED);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 420, height: 900 }));
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			// A folded row is a box taller than one line: the range over the code's own text gives one
			// rect per row it occupies, which is the fold a reader sees and a font cannot fake.
			const rows = await review.codeRows();
			for (const drawn of rows) {
				expect(drawn.rows).toBeGreaterThan(1);
				expect(drawn.text).toContain(LONG);
			}
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("scrolls a run that has no space in it, rather than breaking it mid-token", async () => {
		const local = await mountReview(FENCED);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 1280, height: 900 }));
		try {
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			// The third fence is one unbroken run: it has nowhere to fold, so the box scrolls it.
			await expect.poll(async () => review.panelOutgrows(2), { timeout: REVIEW_PAINT_MS }).toBe(true);
			expect((await review.panel(2)).textContent).toContain(RUN);
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});
});

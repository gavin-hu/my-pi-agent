/**
 * The plan review's controls, deliberate endings and modal focus, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-controls.test.ts`, `web-shortcuts.test.ts` and
 * `web-focus.test.ts`. Their static geometry is the plan visual matrix's; the markup claims
 * already in `web-markup.test.ts` stay there. Every browser action and DOM read goes through
 * `ReviewPage`.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import {
	mountReview,
	openPlanTab,
	openReview,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../../fixtures/plan.ts";
import { dropStreams } from "../../../fixtures/stream.ts";
import { ReviewPage } from "../../../pages/review.page.ts";

/** The door's confirmation window, mirrored from the product's `web-chrome.ts` (no product edit). */
const DOOR_WORDS_MS = 2500;

/** Wait until the status line reads something matching `pattern`. */
async function awaitStatus(review: ReviewPage, pattern: RegExp): Promise<void> {
	await expect(review.status()).toHaveText(pattern, { timeout: REVIEW_PAINT_MS });
}

/**
 * Wait until a parking door says its own outcome.
 *
 * A save that lands confirms on the control that was pressed — the tick is the door's word, and the
 * line a reader reads for a state stays empty, because a success is not a state (#1739).
 */
async function awaitDoor(review: ReviewPage): Promise<void> {
	await expect(review.saveWord()).toHaveText(/\u2713/, { timeout: REVIEW_PAINT_MS });
}

/** Add one comment on block 1, which leaves the review's tab dirty. */
async function addComment(review: ReviewPage): Promise<void> {
	await review.clickAdd(1);
	await review.fillComposer("a note");
	await review.submitComposer();
	await expect(review.composer()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
}

describe("the review's controls", () => {
	test("names each control by its block, and the count by its number", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			const labels = await review.addControlLabels();
			// The H1 carries no control: a note is filed under a section, and the title has none.
			expect(labels).toEqual([
				"Note on \u201cStart with the token bucket.\u201d",
				"Note on \u201cRollout\u201d",
				"Note on \u201cShip behind a flag.\u201d",
			]);
			expect(await review.badgeShape()).toEqual({ role: "img", label: "1 note", text: "1" });
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("reads a thread as a list of its cards", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "first"), reviewNote(1, "second")],
		});
		const review = new ReviewPage(await openReview(local.url));
		try {
			await expect(review.noteThread(1)).toHaveAttribute("role", "list");
			await expect(review.noteThread(1)).toHaveAttribute(
				"aria-label",
				"2 notes on \u201cStart with the token bucket.\u201d",
			);
			expect(await review.threadCardAttrs(1)).toEqual([
				{ role: "listitem", tabindex: "-1" },
				{ role: "listitem", tabindex: "-1" },
			]);
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("focuses the new comment after an add", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickAdd(1);
			await review.fillComposer("a committed note");
			await review.press("Control+Enter");
			await expect(review.composer()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
			expect(await review.focusedCardText()).toContain("a committed note");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("offers a viewer no action on somebody else's note", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			role: "viewer",
			canApprove: false,
			notes: [reviewNote(1, "hers")],
		});
		const review = new ReviewPage(await openReview(local.url));
		try {
			await expect(review.commentActions()).toHaveCount(0);
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("keeps focus on the card after Resolve and after an edit", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine to settle")] });
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickResolve(0);
			await expect(review.resolvedComments()).toHaveCount(1);
			expect(await review.focusedCardText()).toContain("mine to settle");

			// Edit the settled note and save: the same card keeps the tab stop.
			await review.clickEdit(0);
			await review.fillEdit("edited note");
			await review.clickSaveEdit(0);
			expect(await review.focusedCardText()).toContain("edited note");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("focuses the next card after a delete, and the block's control when the thread empties", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "first"), reviewNote(1, "second")],
		});
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickDelete(0);
			expect(await review.focusedCardText()).toContain("second");

			await review.clickDelete(0);
			await expect(review.threadCards(1)).toHaveCount(0);
			await expect(review.addControl(1)).toBeFocused();
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("opens the refine dialog from its verb, and keeps nothing on Cancel", async () => {
		// The page's fourth door: a direction is the round's own words, so it is a dialog rather than
		// the composer — no block, no kind row, no card in the notes column, and nothing kept (§1685).
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			const before = await review.comments().count();
			await review.clickRefine();
			await expect(review.refineDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			// It is the page's own modal: the field is inside it, and no composer opened beside it.
			await expect(review.refineText()).toHaveCount(1);
			await expect(review.composer()).toHaveCount(0);
			await review.fillRefine("tighten the verification");
			await review.clickRefineCancel();
			await expect(review.refineDialog()).toBeHidden();
			// Cancel is not a save: no note was added, and the field is empty for the next opening.
			await expect(review.comments()).toHaveCount(before);
			await review.clickRefine();
			await expect(review.refineDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.refineTextValue()).toBe("");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("keeps Enter as a newline in the refine dialog and sends on Ctrl+Enter", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickRefine();
			await expect(review.refineDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await review.fillRefine("first line");
			await review.press("Enter");
			await review.page.keyboard.type("second line");
			expect(await review.refineTextValue()).toBe("first line\nsecond line");
			await expect(review.refineDialog()).toBeVisible();
			await review.press("Control+Enter");
			await expect(review.refineDialog()).toBeHidden({ timeout: REVIEW_PAINT_MS });
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("puts the band above the drawer, so its chips and switch are reachable", async () => {
		// At 1000 the drawer painted from the body's top over the band's row, so the chips were hidden
		// and untappable; with the fold open it cut the Comments segment to its last 34px.
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 1000, height: 900 }));
		try {
			const shut = await review.bandReachabilityShut();
			expect(shut.hit, "the chip is the reader's").toBe("band-view");
			expect(shut.asideTop, "the drawer starts under the band's row").toBeGreaterThanOrEqual(shut.summaryBottom);
			await review.toggleFold();
			const unfolded = await review.bandReachabilityOpen();
			expect(unfolded.drawer, "the drawer steps aside while the fold is open").toBe("none");
			expect(unfolded.hit, "the Comments segment is reachable").toBe("comments");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("puts the header above the band, so More reaches Back to Pi on a phone", async () => {
		// The band's summary is a later sibling at the same z-index, so it painted over the menu.
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 600, height: 500 }));
		try {
			await review.clickMore();
			expect(await review.hitAtCancel()).toBe("cancel");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("folds closing behind one control at 640, and shows it when it opens", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openPlanTab(local.url, { width: 640, height: 900 }));
		try {
			const shut = await review.skinShape();
			expect(shut.moreOpen, "the row starts folded").toBe(false);
			expect(shut.closeVisible, "a folded action draws nothing").toBe(false);

			await review.clickMore();
			const open = await review.skinShape();
			expect(open.moreOpen).toBe(true);
			expect(open.closeVisible, "the menu draws the action once opened").toBe(true);
			expect(open.closeTop, "the menu covers the document rather than the header's height").toBeGreaterThanOrEqual(
				shut.rowTop,
			);
		} finally {
			await review.park();
			await local.close();
		}
	});
});

describe("the review's deliberate endings", () => {
	test("Save asks first while a comment is unsaved, and Keep reviewing keeps it", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickSave();
			await expect(review.confirmDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.confirmHeading()).toHaveText("Save and send?");

			// Keep reviewing is the dialog's first control and the safe default: the review
			// stays, and the comment with it.
			await review.clickConfirmCancel();
			await expect(review.confirmDialog()).toBeHidden();
			await expect(review.plan()).toBeAttached();
			await expect(review.commentTotal()).toHaveText("2");

			await review.clickSave();
			await review.clickConfirmAccept();
			await awaitDoor(review);
			await expect(review.status()).toHaveText("");
			// The page does not leave: it stays for the revision the model writes next.
			await expect(review.liveChip()).toContainText("with Pi");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("a parked page keeps one door and its ring, and the revision hands every verb back", async () => {
		// The turn as a reader meets it (#1738): the ask answers, the page waits with Back alone while the
		// kit's ring turns, and the revision that lands hands the four verbs back — with the revision they
		// post, not the one before it, which is why the frame alone cannot release them.
		let landed = false;
		const revised = { ...REVIEW_PAGE, round: 1, rev: "rev-2" };
		const local = await mountReview(() => (landed ? revised : REVIEW_PAGE), {
			save: async () => {
				landed = true;
				return { ok: true, rev: "rev-1" };
			},
		});
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickSave();
			await review.clickConfirmAccept();
			await awaitDoor(review);
			await expect(review.status()).toHaveText("");
			await expect(review.liveChip()).toContainText("with Pi");
			// Parked: the round is Pi's, so the three dispositions are off, Back is the reader's one door,
			// and the chip's mark is the kit's ring, turning.
			await expect(review.approve()).toBeDisabled();
			await expect(review.refine()).toBeDisabled();
			await expect(review.save()).toBeDisabled();
			await expect(review.cancel()).toBeEnabled();
			// Writes are off while the round is Pi's: no add control, no card verb, and the keys that
			// would open a composer or a dialog answer nothing.
			await expect(review.addControls()).toHaveCount(0);
			await expect(review.commentActions()).toHaveCount(0);
			await review.press("c");
			await expect(review.composer()).toHaveCount(0);
			await review.press("a");
			await expect(review.approveDialog()).toBeHidden();
			await review.press("r");
			await expect(review.refineDialog()).toBeHidden();
			// The harness's tabs are a reduced-motion reader, so the ring is the static one: the arc
			// closed into a ring, which states the turn without moving. The turning
			// branch is the sheet's, held in the kit's own suite.
			expect(await review.ringState()).toEqual({ animation: "none", on: true });

			// The revision arrives: the frame names the round it moved to, and the island the revision the
			// verbs will post.
			local.push("plan", { round: 1, rev: "rev-2" });
			await awaitStatus(review, /The revision is here/);
			await expect(review.approve()).toBeEnabled();
			await expect(review.refine()).toBeEnabled();
			await expect(review.save()).toBeEnabled();
			await expect(review.addControls()).not.toHaveCount(0);
			await expect(review.commentActions()).toHaveCount(1);
			// A review again: the ring is off and the chip is the stream's.
			expect(await review.ringState()).toEqual({ animation: "none", on: false });

			// And Approve reaches its own dialog instead of refusing silently.
			await review.clickApprove();
			await expect(review.approveDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("a parked page whose stream drops names the connection and stops its ring", async () => {
		const local = await mountReview(REVIEW_PAGE, { save: async () => ({ ok: true, rev: "rev-1" }) });
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickSave();
			await review.clickConfirmAccept();
			await awaitDoor(review);
			await expect(review.liveChip()).toContainText("with Pi");
			expect((await review.ringState()).on).toBe(true);

			await dropStreams(review.page);
			await expect(review.liveChip()).toContainText("offline", { timeout: REVIEW_PAINT_MS });
			await expect(review.liveChip()).toHaveClass(/bf-tone--danger/);
			await expect(review.reloadHint()).toBeVisible();
			expect((await review.ringState()).on).toBe(false);
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("Back to Pi asks first, and leaving discards the tab's draft", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickCancel();
			await expect(review.confirmHeading()).toHaveText("Leave without saving?");
			await review.clickConfirmCancel();
			await expect(review.plan()).toBeAttached();

			await review.clickCancel();
			await review.clickConfirmAccept();
			await awaitStatus(review, /Closed/);
			expect(await review.sessionDraft()).toBeNull();
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("Escape opens the same prompt while comments are unsaved", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.press("Escape");
			await expect(review.confirmDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.confirmHeading()).toHaveText("Leave without saving?");
			await review.clickConfirmCancel();
			await expect(review.plan()).toBeAttached();
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("a clean review has nothing to save and does not ask", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickSave();
			await expect(review.confirmDialog()).toBeHidden();
			await awaitStatus(review, /Nothing to save/);
			await expect(review.saveWord()).toHaveText("Save feedback");
			await expect(review.liveChip()).not.toContainText("with Pi");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("a modal owns the keyboard, including ?", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickSave();
			await expect(review.confirmDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			// The sheet must not open behind a dialog, and no content key may act there.
			await review.press("?");
			await expect(review.keysSheet()).toBeHidden();
			await review.press("c");
			await expect(review.composer()).toHaveCount(0);
			await review.clickConfirmCancel();

			// The approval dialog is modal in the same way.
			await review.press("a");
			await expect(review.approveDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await review.press("?");
			await expect(review.keysSheet()).toBeHidden();
			await review.clickApproveCancel();
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("the shortcut toggle turns the content keys off and survives a reload", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickKeysOpen();
			await review.toggleShortcuts(false);
			await expect(review.status()).toContainText("Keyboard shortcuts off.");
			await review.clickKeysClose();

			// No content key acts, and the buttons stop advertising one.
			await review.press("a");
			await expect(review.approveDialog()).toBeHidden();
			await review.press("c");
			await expect(review.composer()).toHaveCount(0);
			expect(await review.approveShortcut()).toBeNull();

			// `?` still opens the sheet that turns them back on; its own list reads "off".
			await review.press("?");
			await expect(review.keysSheet()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.keysList()).toHaveClass(/bf-keys--off/);
			await expect(review.shortcutsToggle()).not.toBeChecked();

			await review.reload();
			await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.clickKeysOpen();
			await expect(review.keysList()).toHaveClass(/bf-keys--off/);
			await expect(review.shortcutsToggle()).not.toBeChecked();
			await review.toggleShortcuts(true);
			await review.clickKeysClose();
			await review.press("a");
			await expect(review.approveDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("the door's confirmation expires, and the page's own word comes back", async () => {
		// A confirmation nobody asked for must not outlive its press: the tick is the door's for
		// DOOR_WORDS_MS and then the label is the page's again. The sentence it replaced stays in the
		// tooltip and the announce region, so the rev proof is still there after the word has gone (#1739).
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await addComment(review);
			await review.clickSave();
			await review.clickConfirmAccept();
			await awaitDoor(review);
			await expect(review.save()).toHaveAttribute("title", /Filed into rev/);
			await expect(review.announce()).toContainText("Filed into rev");
			// The chip carries the turn and the plan's count, never the tab's unsent notes.
			await expect(review.liveChip()).not.toContainText("unsaved");
			await review.clockFastForward(DOOR_WORDS_MS);
			await expect(review.saveWord()).toHaveText("Save feedback", { timeout: REVIEW_PAINT_MS });
		} finally {
			await review.close();
			await local.close();
		}
	});
});

describe("the plan review's modal focus", () => {
	test("a pointer-opened dialog keeps focus inside after a click, and returns it on close", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.clickAdd(1);
			await review.fillComposer("a note");
			await review.submitComposer();
			await expect(review.composer()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
			await review.clickSave();
			await expect(review.confirmDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.confirmDialogTag()).toBe("DIALOG");
			expect(await review.modality()).toBe("pointer");
			// Keep reviewing is the safe default the runtime focuses.
			expect(await review.activeId()).toBe("confirm-cancel");

			// Clicking inside the dialog's prose used to blur focus to body; focus must stay inside.
			await review.clickConfirmBody();
			expect(await review.activeInside("confirm-dialog")).toBe(true);
			await review.press("Tab");
			expect(await review.activeInside("confirm-dialog")).toBe(true);
			await review.press("Shift+Tab");
			expect(await review.activeInside("confirm-dialog")).toBe(true);

			await review.press("Escape");
			await expect(review.confirmDialog()).toBeHidden();
			expect(await review.activeId()).toBe("save");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("a keyboard-opened dialog shows a ring on its initial focus and returns to a safe target", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.press("a");
			await expect(review.approveDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.modality()).toBe("keyboard");
			expect(await review.activeId()).toBe("approve-cancel");
			const ring = await review.ringOfActive();
			expect(ring.style).toBe("solid");
			expect(ring.width).not.toBe("0px");

			// A keyboard open from the page body falls back to the focusable main pane.
			await review.press("Escape");
			await expect(review.approveDialog()).toBeHidden();
			expect(await review.activeId()).toBe("plan-main");

			// Refine puts focus in its textarea, also ringed while the reader is on the keyboard.
			await review.press("r");
			await expect(review.refineDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.activeId()).toBe("refine-text");
			const textRing = await review.ringOfActive();
			expect(textRing.style).toBe("solid");
			expect(textRing.width).not.toBe("0px");
			await review.press("Escape");
			await expect(review.refineDialog()).toBeHidden();
			expect(await review.activeId()).toBe("plan-main");
		} finally {
			await review.close();
			await local.close();
		}
	});

	test("the shared key sheet opens as a native dialog with Close focused", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = new ReviewPage(await openReview(local.url));
		try {
			await review.press("?");
			await expect(review.keysSheet()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.keysSheetTag()).toBe("DIALOG");
			expect(await review.activeId()).toBe("keys-close");
			expect(await review.modality()).toBe("keyboard");
			await review.press("Tab");
			expect(await review.activeInside("keys-dialog")).toBe(true);
			await review.press("Shift+Tab");
			expect(await review.activeInside("keys-dialog")).toBe(true);
			await review.press("Escape");
			await expect(review.keysSheet()).toBeHidden();
		} finally {
			await review.close();
			await local.close();
		}
	});
});

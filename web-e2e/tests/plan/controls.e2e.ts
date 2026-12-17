/**
 * The plan review's controls, deliberate endings and modal focus, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-controls.test.ts`, `web-shortcuts.test.ts` and
 * `web-focus.test.ts` (their Chrome-driven cases; the markup/rail-numbers cases moved in-gate).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { CASE_TIMEOUT_MS, HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	type Doc,
	closePlanPagesAfterEach,
	launchPlanBrowser,
	mountReview,
	openReview,
	PLAN_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

{
	/**
	 * The review's controls: what they say, how big they are, how they sit beside each other, and
	 * where focus goes.
	 *
	 * Every rail button used to say "Comment on this block", the count was an unlabelled number,
	 * the card actions were 20px high, and a write left the tab stop on the block's control. These
	 * cases drive the shipped page: each + names its block, the badge names its count, the thread
	 * reads as a list, the targets meet 24px, and add/edit/resolve/delete put focus on the card
	 * that changed (or the block's control once the thread is empty).
	 *
	 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
	 * stays green there.
	 */

	let browser: TestBrowser;

	/** The card a write's focus hint should have landed on, by its text. */
	async function focusedCard(page: Page): Promise<string> {
		return page.$eval(".bf-comment:focus", (node) => node.textContent ?? "");
	}

	describe.skipIf(PLAN_CHROME === undefined)("the review's controls", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		test("names each control by its block, and the count by its number", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				const labels = await page.$$eval(".bf-block__add", (nodes) =>
					nodes.map((node) => node.getAttribute("aria-label")),
				);
				// The H1 carries no control: a note is filed under a section, and the title has none.
				expect(labels).toEqual([
					"Note on \u201cStart with the token bucket.\u201d",
					"Note on \u201cRollout\u201d",
					"Note on \u201cShip behind a flag.\u201d",
				]);
				const badge = await page.$eval(".bf-block__count", (node) => ({
					role: node.getAttribute("role"),
					label: node.getAttribute("aria-label"),
					text: node.textContent,
				}));
				expect(badge).toEqual({ role: "img", label: "1 note", text: "1" });
			} finally {
				await local.close();
			}
		});

		test("meets 24px on the rail and the card actions", async () => {
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine")] });
			const page = await openReview(browser, local.url);
			try {
				const add = await page.$eval(".bf-block__add", (node) => {
					const box = node.getBoundingClientRect();
					return { width: Math.round(box.width), height: Math.round(box.height) };
				});
				expect(add.width).toBeGreaterThanOrEqual(24);
				expect(add.height).toBeGreaterThanOrEqual(24);
				const actions = await page.$$eval(".bf-comment__actions .bf-btn", (nodes) =>
					nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
				);
				expect(actions.length).toBe(3);
				for (const height of actions) expect(height).toBeGreaterThanOrEqual(24);
			} finally {
				await local.close();
			}
		});

		test("spaces the header's actions evenly, the pair in a group included", async () => {
			// The row's gap sits between flex items, so every pair of actions is 8px apart.
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				const gaps = await page.$$eval("#approve, #refine, #save, #cancel", (nodes) =>
					nodes.slice(1).map((node, index) => {
						const before = nodes[index]?.getBoundingClientRect();
						return before ? Math.round(node.getBoundingClientRect().left - before.right) : null;
					}),
				);
				// Four verbs, one ladder: run it, change it, send these notes, go back (#1685).
				expect(gaps).toEqual([8, 8, 8]);
			} finally {
				await local.close();
			}
		});

		test("reads a thread as a list of its cards", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(1, "first"), reviewNote(1, "second")],
			});
			const page = await openReview(browser, local.url);
			try {
				const thread = await page.$eval('.bf-comments[data-line="1"]', (node) => ({
					role: node.getAttribute("role"),
					label: node.getAttribute("aria-label"),
				}));
				expect(thread).toEqual({
					role: "list",
					label: "2 notes on \u201cStart with the token bucket.\u201d",
				});
				const cards = await page.$$eval('.bf-comments[data-line="1"] .bf-comment', (nodes) =>
					nodes.map((node) => ({ role: node.getAttribute("role"), tabindex: node.getAttribute("tabindex") })),
				);
				expect(cards).toEqual([
					{ role: "listitem", tabindex: "-1" },
					{ role: "listitem", tabindex: "-1" },
				]);
			} finally {
				await local.close();
			}
		});

		test("focuses the new comment after an add", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "a committed note");
				await page.keyboard.press("Enter");
				await page.waitForFunction(
					() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await focusedCard(page)).toContain("a committed note");
			} finally {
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
			const page = await openReview(browser, local.url);
			try {
				expect(await page.$$eval(".bf-comment__actions", (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("keeps focus on the card after Resolve and after an edit", async () => {
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine to settle")] });
			const page = await openReview(browser, local.url);
			try {
				await page.click(".bf-comment__actions button:nth-of-type(1)");
				expect(await page.$eval(".bf-comment--resolved", (node) => node.className)).toContain("bf-comment--resolved");
				expect(await focusedCard(page)).toContain("mine to settle");

				// Edit the settled note and save: the same card keeps the tab stop.
				await page.click(".bf-comment__actions button:nth-of-type(2)");
				await page.fill(".bf-comment textarea", "edited note");
				await page.click(".bf-comment__row .bf-btn--primary");
				expect(await focusedCard(page)).toContain("edited note");
			} finally {
				await local.close();
			}
		});

		test("focuses the next card after a delete, and the block's control when the thread empties", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(1, "first"), reviewNote(1, "second")],
			});
			const page = await openReview(browser, local.url);
			try {
				const del = ".bf-comment__actions button:nth-of-type(3)";
				await page.click(`.bf-comments[data-line="1"] .bf-comment:nth-child(1) ${del}`);
				expect(await focusedCard(page)).toContain("second");

				await page.click(`.bf-comments[data-line="1"] .bf-comment:nth-child(1) ${del}`);
				expect(await page.$$eval('.bf-comments[data-line="1"] .bf-comment', (nodes) => nodes.length)).toBe(0);
				expect(await page.$$eval('#plan .bf-block[data-line="1"] .bf-block__add:focus', (nodes) => nodes.length)).toBe(
					1,
				);
			} finally {
				await local.close();
			}
		});

		test("opens the refine dialog from its verb, and keeps nothing on Cancel", async () => {
			// The page's fourth door: a direction is the round's own words, so it is a dialog rather than
			// the composer — no block, no kind row, no card in the notes column, and nothing kept (§1685).
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				const before = await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length);
				await page.click("#refine");
				await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				// It is the page's own modal: the field is inside it, and no composer opened beside it.
				expect(await page.$$eval("#refine-dialog .bf-dialog__body textarea", (nodes) => nodes.length)).toBe(1);
				expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
				await page.fill("#refine-text", "tighten the verification");
				await page.click("#refine-cancel");
				expect(await page.$eval("#refine-dialog", (node) => node.hasAttribute("hidden"))).toBe(true);
				// Cancel is not a save: no note was added, and the field is empty for the next opening.
				expect(await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length)).toBe(before);
				await page.click("#refine");
				await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				expect(await page.inputValue("#refine-text")).toBe("");
			} finally {
				await local.close();
			}
		});
	});
}

{
	/**
	 * The review's deliberate endings, and the shortcut switch that makes a stray key harmless.
	 *
	 * Save and Back to Pi used to run on one click or one letter, and the approval dialog
	 * let `s` and `?` act behind it. These cases drive the shipped page: a dirty review asks
	 * first and Keep reviewing leaves it whole, a clean one acts directly, a modal swallows the
	 * content keys, and the `?` sheet's Keyboard shortcuts row persists off across a reload while
	 * the buttons and `?` keep working.
	 *
	 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
	 * stays green there.
	 */

	let browser: TestBrowser;

	/** Wait until the status line reads something matching `pattern`. */
	async function awaitStatus(page: Page, pattern: RegExp): Promise<void> {
		await page.waitForFunction(
			(source) => {
				const text = (globalThis as unknown as { document: Doc }).document.querySelector("#status")?.textContent ?? "";
				return new RegExp(source).test(text);
			},
			pattern.source,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	/**
	 * Wait until a parking door says its own outcome.
	 *
	 * A save that lands confirms on the control that was pressed — the tick is the door's word, and the
	 * line a reader reads for a state stays empty, because a success is not a state (#1739).
	 */
	async function awaitDoor(page: Page, selector: string): Promise<void> {
		await page.waitForFunction(
			(target) => {
				const word = (globalThis as unknown as { document: Doc }).document.querySelector(
					`${target} .review-door__word`,
				);
				return word !== null && /\u2713/.test(word.textContent ?? "");
			},
			selector,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	/** Add one comment on block 1, which leaves the review's tab dirty. */
	async function addComment(page: Page): Promise<void> {
		await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
		await page.fill(".bf-composer textarea", "a note");
		await page.click(".bf-composer .bf-btn--primary");
		await page.waitForFunction(
			() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
			undefined,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	/** The chip's turn mark, as the browser draws it: the kit's ring, on or off. */
	function ring(page: Page): Promise<{ animation: string; on: boolean }> {
		return page.$eval(".bf-live .bf-spin", (node) => {
			const view = globalThis as unknown as {
				getComputedStyle(n: unknown): { animationName: string };
			};
			return {
				animation: view.getComputedStyle(node).animationName,
				on: node.classList.contains("bf-spin--on"),
			};
		});
	}

	describe.skipIf(PLAN_CHROME === undefined)("the review's deliberate endings", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		test("Save asks first while a comment is unsaved, and Keep reviewing keeps it", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await addComment(page);
				await page.click("#save");
				expect(await page.isVisible("#confirm-dialog")).toBe(true);
				expect(await page.textContent("#confirm-title")).toBe("Save and send?");

				// Keep reviewing is the dialog's first control and the safe default: the review
				// stays, and the comment with it.
				await page.click("#confirm-cancel");
				expect(await page.isVisible("#confirm-dialog")).toBe(false);
				expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
				expect(await page.textContent("#comment-total")).toBe("2");

				await page.click("#save");
				await page.click("#confirm-accept");
				await awaitDoor(page, "#save");
				expect(await page.textContent("#status")).toBe("");
				// The page does not leave: it stays for the revision the model writes next.
				expect(await page.textContent("#review-state")).toContain("with Pi");
			} finally {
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
			const page = await openReview(browser, local.url);
			try {
				await addComment(page);
				await page.click("#save");
				await page.click("#confirm-accept");
				await awaitDoor(page, "#save");
				expect(await page.textContent("#status")).toBe("");
				expect(await page.textContent("#review-state")).toContain("with Pi");
				// Parked: the round is Pi's, so the three dispositions are off, Back is the reader's one door,
				// and the chip's mark is the kit's ring, turning.
				expect(await page.isDisabled("#approve")).toBe(true);
				expect(await page.isDisabled("#refine")).toBe(true);
				expect(await page.isDisabled("#save")).toBe(true);
				expect(await page.isDisabled("#cancel")).toBe(false);
				// The harness's tabs are a reduced-motion reader (test/helpers/browser.ts), so the ring is the
				// static one: the arc closed into a ring, which states the turn without moving. The turning
				// branch is the sheet's, held in the kit's own suite.
				expect(await ring(page)).toEqual({ animation: "none", on: true });

				// The revision arrives: the frame names the round it moved to, and the island the revision the
				// verbs will post.
				local.push("plan", { round: 1, rev: "rev-2" });
				await awaitStatus(page, /The revision is here/);
				expect(await page.isDisabled("#approve")).toBe(false);
				expect(await page.isDisabled("#refine")).toBe(false);
				expect(await page.isDisabled("#save")).toBe(false);
				// A review again: the ring is off and the chip is the stream's.
				expect(await ring(page)).toEqual({ animation: "none", on: false });

				// And Approve reaches its own dialog instead of refusing silently.
				await page.click("#approve");
				expect(await page.isVisible("#approve-dialog")).toBe(true);
			} finally {
				await local.close();
			}
		});

		test("Back to Pi asks first, and leaving discards the tab's draft", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await addComment(page);
				await page.click("#cancel");
				expect(await page.textContent("#confirm-title")).toBe("Leave without saving?");
				await page.click("#confirm-cancel");
				expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);

				await page.click("#cancel");
				await page.click("#confirm-accept");
				await awaitStatus(page, /Closed/);
				const draft = await page.evaluate(() =>
					(globalThis as unknown as { sessionStorage: { getItem(key: string): string | null } }).sessionStorage.getItem(
						"bf-review-draft",
					),
				);
				expect(draft).toBeNull();
			} finally {
				await local.close();
			}
		});

		test("Escape opens the same prompt while comments are unsaved", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await addComment(page);
				await page.keyboard.press("Escape");
				expect(await page.isVisible("#confirm-dialog")).toBe(true);
				expect(await page.textContent("#confirm-title")).toBe("Leave without saving?");
				await page.click("#confirm-cancel");
				expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
			} finally {
				await local.close();
			}
		});

		test("a clean review saves without asking", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click("#save");
				expect(await page.isVisible("#confirm-dialog")).toBe(false);
				await awaitDoor(page, "#save");
				expect(await page.textContent("#status")).toBe("");
				expect(await page.textContent("#review-state")).toContain("with Pi");
			} finally {
				await local.close();
			}
		});

		test("a modal owns the keyboard, including ?", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await addComment(page);
				await page.click("#save");
				expect(await page.isVisible("#confirm-dialog")).toBe(true);
				// The sheet must not open behind a dialog, and no content key may act there.
				await page.keyboard.press("?");
				expect(await page.isVisible("#keys-dialog")).toBe(false);
				await page.keyboard.press("c");
				expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
				await page.click("#confirm-cancel");

				// The approval dialog is modal in the same way.
				await page.keyboard.press("a");
				expect(await page.isVisible("#approve-dialog")).toBe(true);
				await page.keyboard.press("?");
				expect(await page.isVisible("#keys-dialog")).toBe(false);
				await page.click("#approve-cancel");
			} finally {
				await local.close();
			}
		});

		test("the shortcut toggle turns the content keys off and survives a reload", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click("#keys-open");
				await page.uncheck("#shortcuts-toggle");
				expect(await page.textContent("#status")).toContain("Keyboard shortcuts off.");
				await page.click("#keys-close");
				// The sheet's own list is the page's one copy of the keymap, so "off" reads on it.
				expect(
					await page.$eval("#keys-dialog .bf-keys", (node) => (node as unknown as { className: string }).className),
				).toContain("bf-keys--off");

				// No content key acts, and the buttons stop advertising one.
				await page.keyboard.press("a");
				expect(await page.isVisible("#approve-dialog")).toBe(false);
				await page.keyboard.press("c");
				expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
				expect(await page.$eval("#approve", (node) => node.getAttribute("aria-keyshortcuts"))).toBeNull();

				// `?` still opens the sheet that turns them back on.
				await page.keyboard.press("?");
				expect(await page.isVisible("#keys-dialog")).toBe(true);
				expect(await page.$eval("#shortcuts-toggle", (node) => (node as unknown as { checked: boolean }).checked)).toBe(
					false,
				);

				await page.reload({ waitUntil: "load" });
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				expect(
					await page.$eval("#keys-dialog .bf-keys", (node) => (node as unknown as { className: string }).className),
				).toContain("bf-keys--off");
				await page.click("#keys-open");
				expect(await page.$eval("#shortcuts-toggle", (node) => (node as unknown as { checked: boolean }).checked)).toBe(
					false,
				);
				await page.check("#shortcuts-toggle");
				await page.click("#keys-close");
				await page.keyboard.press("a");
				expect(await page.isVisible("#approve-dialog")).toBe(true);
			} finally {
				await local.close();
			}
		});

		test(
			"the door's confirmation expires, and the page's own word comes back",
			async () => {
				// A confirmation nobody asked for must not outlive its press: the tick is the door's for
				// DOOR_WORDS_MS and then the label is the page's again. The sentence it replaced stays in the
				// tooltip and the announce region, so the rev proof is still there after the word has gone (#1739).
				const local = await mountReview(REVIEW_PAGE);
				const page = await openReview(browser, local.url);
				try {
					await page.click("#save");
					await awaitDoor(page, "#save");
					expect(await page.$eval("#save", (node) => node.getAttribute("title"))).toContain("Filed into rev");
					expect(await page.textContent("#review-announce")).toContain("Filed into rev");
					// The chip carries the turn and the plan's count, never the tab's unsent notes.
					expect(await page.textContent("#review-state")).not.toContain("unsaved");
					await page.waitForFunction(
						() => {
							const word = (globalThis as unknown as { document: Doc }).document.querySelector(
								"#save .review-door__word",
							);
							return word !== null && !/\u2713/.test(word.textContent ?? "");
						},
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					expect(await page.textContent("#save .review-door__word")).toBe("Save feedback");
				} finally {
					await local.close();
				}
			},
			CASE_TIMEOUT_MS,
		);
	});
}

{
	/**
	 * The plan review's modal focus: native dialogs, a click inside that cannot strand focus on
	 * the body, a ring when the keyboard opens one, and safe return focus on close.
	 *
	 * The `web-*.test.ts` suites hold the router and the bundle as text; this drives the shipped
	 * page in a real browser so the native `showModal()` contract is exercised rather than described.
	 * Where the machine has no browser the suite skips, naming `PI_CHROME`.
	 */

	let browser: TestBrowser;

	/** The sliver of a modal document this suite reads: a node's tag, containment and attributes. */
	interface FocusElement {
		id?: string;
		tagName?: string;
		contains?(node: unknown): boolean;
		getAttribute(name: string): string | null;
	}

	interface FocusDocument {
		activeElement: FocusElement | null;
		documentElement: { getAttribute(name: string): string | null };
		getElementById(id: string): FocusElement | null;
	}

	/** The id of whatever has focus, or null when the body does. */
	function activeId(page: Page): Promise<string | null> {
		return page.evaluate(() => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			const active = doc.activeElement;
			const id = active?.getAttribute("id") ?? null;
			return id === "" ? null : id;
		});
	}

	/** Whether focus sits inside a dialog, or on the dialog itself. */
	function activeInside(page: Page, id: string): Promise<boolean> {
		return page.evaluate((dialogId) => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			const dialog = doc.getElementById(dialogId);
			const active = doc.activeElement;
			return !!(dialog && active && (active === dialog || dialog.contains?.(active)));
		}, id);
	}

	/** The ring a reader sees on the focused element: outline style and width. */
	function ringOfActive(page: Page): Promise<{ style: string; width: string }> {
		return page.evaluate(() => {
			const view = globalThis as unknown as {
				document: FocusDocument;
				getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string };
			};
			const style = view.getComputedStyle(view.document.activeElement);
			return { style: style.outlineStyle, width: style.outlineWidth };
		});
	}

	/** The modality the page recorded for its last input. */
	function modality(page: Page): Promise<string | null> {
		return page.evaluate(() => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			return doc.documentElement.getAttribute("data-modality");
		});
	}

	/** The tag name of one dialog, which proves the page rendered the native element. */
	function dialogTag(page: Page, id: string): Promise<string | null> {
		return page.evaluate((dialogId) => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			return doc.getElementById(dialogId)?.tagName ?? null;
		}, id);
	}

	describe.skipIf(PLAN_CHROME === undefined)("the plan review's modal focus", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		test("a pointer-opened dialog keeps focus inside after a click, and returns it on close", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "a note");
				await page.click(".bf-composer .bf-btn--primary");
				await page.waitForSelector(".bf-composer", { state: "detached", timeout: REVIEW_PAINT_MS });
				await page.click("#save");
				await page.waitForSelector("#confirm-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				expect(await dialogTag(page, "confirm-dialog")).toBe("DIALOG");
				expect(await modality(page)).toBe("pointer");
				// Keep reviewing is the safe default the runtime focuses.
				expect(await activeId(page)).toBe("confirm-cancel");

				// Clicking inside the dialog's prose used to blur focus to body; focus must stay inside.
				await page.click("#confirm-body");
				expect(await activeInside(page, "confirm-dialog")).toBe(true);
				await page.keyboard.press("Tab");
				expect(await activeInside(page, "confirm-dialog")).toBe(true);
				await page.keyboard.press("Shift+Tab");
				expect(await activeInside(page, "confirm-dialog")).toBe(true);

				await page.keyboard.press("Escape");
				expect(await page.isVisible("#confirm-dialog")).toBe(false);
				expect(await activeId(page)).toBe("save");
			} finally {
				await local.close();
			}
		});

		test("a keyboard-opened dialog shows a ring on its initial focus and returns to a safe target", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.keyboard.press("a");
				await page.waitForSelector("#approve-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				expect(await modality(page)).toBe("keyboard");
				expect(await activeId(page)).toBe("approve-cancel");
				const ring = await ringOfActive(page);
				expect(ring.style).toBe("solid");
				expect(ring.width).not.toBe("0px");

				// A keyboard open from the page body falls back to the focusable main pane.
				await page.keyboard.press("Escape");
				expect(await page.isVisible("#approve-dialog")).toBe(false);
				expect(await activeId(page)).toBe("plan-main");

				// Refine puts focus in its textarea, also ringed while the reader is on the keyboard.
				await page.keyboard.press("r");
				await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				expect(await activeId(page)).toBe("refine-text");
				const textRing = await ringOfActive(page);
				expect(textRing.style).toBe("solid");
				expect(textRing.width).not.toBe("0px");
				await page.keyboard.press("Escape");
				expect(await page.isVisible("#refine-dialog")).toBe(false);
				expect(await activeId(page)).toBe("plan-main");
			} finally {
				await local.close();
			}
		});

		test("the shared key sheet opens as a native dialog with Close focused", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.keyboard.press("?");
				await page.waitForSelector("#keys-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
				expect(await dialogTag(page, "keys-dialog")).toBe("DIALOG");
				expect(await activeId(page)).toBe("keys-close");
				expect(await modality(page)).toBe("keyboard");
				await page.keyboard.press("Tab");
				expect(await activeInside(page, "keys-dialog")).toBe(true);
				await page.keyboard.press("Shift+Tab");
				expect(await activeInside(page, "keys-dialog")).toBe(true);
				await page.keyboard.press("Escape");
				expect(await page.isVisible("#keys-dialog")).toBe(false);
			} finally {
				await local.close();
			}
		});
	});
}

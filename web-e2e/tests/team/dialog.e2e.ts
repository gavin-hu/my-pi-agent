/**
 * The card dialog on the shipped team page, ported from the four retired Chrome suites under
 * packages/pi-bytefly-team/extensions/team/view/: dialog-behaviour.test.ts (13 cases),
 * fields-behaviour.test.ts (2 cases), plan-row-behaviour.test.ts (1 case), and
 * run-row-behaviour.test.ts (2 cases).
 *
 * A fresh board, server and page are opened for every case, so a mutation one case makes never
 * reaches the next.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { expect, type Browser } from "@playwright/test";
import { homedir } from "node:os";
import { join } from "node:path";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { openTeamBoard, type PageDisplay, type TeamBoardSession } from "../../fixtures/board.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { type ElementLike, focusedClass, focusedId } from "../../fixtures/dom.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const NOW = 1_760_000_000_000;
const clock = { now: () => NOW };

/** What the page prints for the repository and the store it reads. */
const DISPLAY: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/dialog",
};

describe.skipIf(chrome === undefined)("the card dialog in a browser", () => {
	let browser: Browser;
	let session: TeamBoardSession;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			display: DISPLAY,
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("keeps j and k inside the keys sheet, as it already keeps / and t", async () => {
		const page = session.page.page;
		await page.keyboard.press("?");
		await expect(page.locator("#keys-dialog")).toBeVisible();
		// The sheet is modal for the keyboard: a key that walks the board does not reach behind it.
		await page.keyboard.press("j");
		await expect.poll(() => focusedClass(page)).toContain("bf-btn");
		await page.keyboard.press("Escape");
		await expect(page.locator("#keys-dialog")).toBeHidden();
	});

	test("opens a card from its title, and Esc closes it", async () => {
		const page = session.page.page;
		await page.locator("#lane-execute .bf-row__title").click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#lane-execute .bf-row__title")).toHaveAttribute("aria-expanded", "true");
		await expect(page.locator("#card-dialog-title")).toHaveText("Billing webhook accepts orders");
		await expect(page.locator("#card-dialog-owner")).toContainText("billing-core");
		await expect(page.locator("#card-dialog-state")).toContainText("Execute");
		await page.keyboard.press("Escape");
		await expect(page.locator("#lane-execute .bf-row__title")).toHaveAttribute("aria-expanded", "false");
		await expect(page.locator("#board-card-dialog")).toBeHidden();
	});

	test("keeps Tab and Shift+Tab inside the card dialog, and returns focus on close", async () => {
		const page = session.page.page;
		await page.locator("#lane-execute .bf-row__title").click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect.poll(() => focusedClass(page)).toContain("board-dialog__panel");
		await page.locator("#card-dialog-title").click();
		await expect.poll(() => focusedClass(page)).toContain("board-dialog__panel");
		await page.keyboard.press("Tab");
		await expect.poll(() => focusedId(page)).toBe("card-dialog-close");
		await page.keyboard.press("Shift+Tab");
		await expect.poll(() => focusedId(page)).toBe("card-dialog-close");
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.locator("#board-card-dialog")).toBeHidden();
		await expect.poll(() => focusedId(page)).toBe("card-title-3");
	});

	test("keeps the board's own keys out of a dialog", async () => {
		const page = session.page.page;
		await page.keyboard.press("j");
		await page.keyboard.press("Enter");
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		const opened = (await page.locator("#card-dialog-title").textContent()) ?? "";
		expect(opened).not.toBe("");

		// The slash used to pull focus into the filter behind the scrim, leaving the dialog
		// above a field the reader was typing into.
		await page.keyboard.press("/");
		await expect(page.locator("#board-filter")).toHaveValue("");
		await expect.poll(() => focusedClass(page)).toContain("board-dialog__panel");

		// `t` used to switch the tab underneath an open record.
		await page.keyboard.press("t");
		await expect(page.locator("#board-view-panel-mails")).toBeHidden();

		// `?` used to stack the sheet over the card, so one Esc then closed both.
		await page.keyboard.press("?");
		await expect(page.locator("#keys-dialog")).toBeHidden();

		// The keys that move inside it still work, and Esc still closes the record.
		await page.keyboard.press("j");
		await expect(page.locator("#card-dialog-title")).not.toHaveText(opened);
		await page.keyboard.press("Escape");
		await expect(page.locator("#board-card-dialog")).toBeHidden();
	});

	test("opens a card from anywhere on it, and a drag is not a click", async () => {
		const page = session.page.page;
		// The meta line is not the title, and it is inside the card: the whole card is the door.
		await page.locator('#lane-backlog .bf-row[data-card="1"] .bf-row__meta').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-id")).toHaveText("#1");
		await page.keyboard.press("Escape");
		await expect(page.locator("#board-card-dialog")).toBeHidden();

		// Selecting a line to copy ends in a click on the card; that click must not open it. A
		// button's own text is not selectable, so the drag is over the meta line, which is prose
		// and is what a reader copies — the holder's name, on a card somebody holds: a pool card's
		// line carries no name, so there is nothing there to drag across.
		const line = page.locator("#lane-execute .bf-row .bf-row__meta");
		const box = await line.boundingBox();
		if (box === undefined || box === null) throw new Error("the meta line has no box to drag across");
		await page.mouse.move(box.x + 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
		await page.mouse.up();
		await expect(page.locator("#board-card-dialog")).toBeHidden();
	});

	test("reads the card in the order a reader acts on it, one fact a row", async () => {
		const page = session.page.page;
		await page.locator("#lane-execute .bf-row__title").click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-id")).toHaveText("#3");
		// The head keeps what the face led with — the kind, the person, the order — so nothing
		// is lost, and the breaking half rides inside the same label the face wears.
		await expect(page.locator("#card-dialog-kind")).toHaveText("feature · breaking");
		await expect(page.locator("#card-dialog-owner")).toContainText("billing-core");
		await expect(page.locator("#card-dialog-priority")).toHaveText("high");
		// The page's own clock, so the shape only — and the author rides the same row.
		await expect(page.locator("#card-dialog-updated")).toHaveText(/^(\d+[mhd]|now) by billing-core$/);
		// A card with no link has no row, label included: an empty value under a label reads
		// as a missing fact instead of an absent one.
		await expect(page.locator("#card-dialog-depends")).toBeHidden();
		await expect(page.locator("#card-dialog-depends-label")).toBeHidden();

		// The plan keeps the whole path in the tooltip, so a long one cannot hide anything once
		// the row clamps it.
		await expect(page.locator("#card-dialog-plan")).toHaveAttribute(
			"title",
			/2026-10-26-1105-the-card-dialog-reads-like-the-record-it-carries\.md/,
		);

		// The notes are the record, newest first, each attributed under it; body size is CSS data.
		await expect(page.locator("#card-dialog-notes .board-dialog__note")).toHaveCount(2);
		await expect(page.locator("#card-dialog-notes .board-dialog__note-foot")).toHaveCount(2);
		await expect(page.locator("#card-dialog-notes .board-dialog__note-text").first()).toHaveText("no retries yet");
		await expect(page.locator("#card-dialog-note-count")).toContainText("2");
		await expect(page.locator("#card-dialog-path-list .board-dialog__path")).toHaveCount(2);

		// The reason the card face prints is here too, whole and in its kind's tone.
		await expect(page.locator("#card-dialog-reason")).toHaveText("executing — no spot-check yet");
		await expect(page.locator("#card-dialog-reason")).toHaveAttribute("data-tone", "muted");
		await expect(page.locator("#card-dialog-reason")).toBeVisible();

		// The contract is a block of its own rather than four rungs: the promise reads whole,
		// and the approval is the signature under it, in the tone the board gives a sign.
		await expect(page.locator("#card-dialog-contract-section")).toBeVisible();
		await expect(page.locator("#card-dialog-goal")).toHaveText("A webhook order is stored once");
		await expect(page.locator("#card-dialog-acceptance")).toHaveText("A retried delivery leaves one order");
		await expect(page.locator("#card-dialog-scope-out")).toHaveText("No refunds");
		await expect(page.locator("#card-dialog-verify")).toHaveText("bun run check");
		await expect(page.locator("#card-dialog-sign")).toHaveText(/^approved by the person · \d+[a-z]$/);
		await expect(page.locator("#card-dialog-sign")).toHaveAttribute("data-tone", "warn");
		await expect(page.locator("#card-dialog-sign")).toBeVisible();
		// And no row in the record carries the promise a second time.
		await expect(page.locator("#card-dialog-record-section")).not.toContainText("A webhook order is stored once");
	});

	test("draws no kind and no breaking word on a card that recorded neither", async () => {
		const page = session.page.page;
		await page.locator('#lane-backlog .bf-row[data-card="1"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-kind")).toBeHidden();
	});

	test("says what a blocked or unsigned card is waiting for, and leaves a signed one to the signature", async () => {
		// The two states the dialog used to draw nothing about: a plan card whose contract nobody
		// has approved, and one parked on a decision.
		const page = session.page.page;
		const at = session.now();
		await session.mutate("2", { kind: "claim" }, CORE, at);
		await session.mutate(
			"2",
			{
				kind: "contract",
				artifact: { record: "2.md" },
				goal: "Totals round once at the boundary",
				acceptance: "A test says so",
				scopeOut: "No currency work",
				verify: "bun run check",
			},
			CORE,
			at,
		);
		await page.locator('#lane-plan .bf-row[data-card="2"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		// The face's sentence, in warn: a person has to read the wording before this moves.
		await expect(page.locator("#card-dialog-reason")).toHaveText("contract ready — needs approval");
		await expect(page.locator("#card-dialog-reason")).toHaveAttribute("data-tone", "warn");
		// The promise is drawn whether or not it is signed; the missing signature line is the
		// answer to whether anybody has read it.
		await expect(page.locator("#card-dialog-contract-section")).toBeVisible();
		await expect(page.locator("#card-dialog-scope-out")).toHaveText("No currency work");
		await expect(page.locator("#card-dialog-sign")).toBeHidden();

		// Once the person has signed the wording, the sentence the reason line would print is the
		// signature under the contract, so the line steps aside: one fact, said once.
		const proof = { record: (await session.store.read("2"))?.planPath ?? "" };
		await session.mutate("2", { kind: "present", sign: "approve", artifact: proof }, CORE, at);
		await session.mutate("2", { kind: "approve", artifact: proof }, personActor(), at);
		await expect(page.locator("#card-dialog-sign")).toBeVisible();
		await expect(page.locator("#card-dialog-sign")).toHaveText(/^approved by the person · \d+[a-z]$/);
		await expect(page.locator("#card-dialog-reason")).toBeVisible();
		await expect(page.locator("#card-dialog-reason")).toHaveText("executing — no spot-check yet");

		// Parked on a decision, the line is the block's own sentence, in the refusal's tone: who
		// holds it, whether a person's hand is the brake, and the reason the door recorded.
		const held = `held by ${CORE.label} (a session): waiting on the gateway owner`;
		const park = { kind: "move", lane: "blocked", why: "waiting on the gateway owner", reason: "judgment" } as const;
		await session.mutate("2", park, CORE, at);
		await expect(page.locator("#card-dialog-reason")).toHaveText(held);
		await expect(page.locator("#card-dialog-reason")).toHaveAttribute("data-tone", "danger");
	});

	test("says nobody took an offer, in the queue's words", async () => {
		// An offer is a bus event that leaves one field behind, and the dialog says it the way
		// the face and the lead's queue do, from one body.
		const page = session.page.page;
		const at = session.now();
		await session.mutate("1", { kind: "offer" }, LEAD, at - 45_000);
		await page.locator('#lane-backlog .bf-row[data-card="1"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-reason")).toHaveText(/^offered \d+[a-z] ago — nobody took it$/);
		await expect(page.locator("#card-dialog-reason")).toHaveAttribute("data-tone", "muted");
		// A pool card holds no promise yet, so the contract takes its heading with it.
		await expect(page.locator("#card-dialog-contract-section")).toBeHidden();
	});

	test("says a finished card is closed, and leaves the name to the head", async () => {
		const page = session.page.page;
		await page.locator("#lane-head-done").click();
		await expect(page.locator('#lane-done .bf-row[data-card="6"]')).toBeVisible();
		await page.locator('#lane-done .bf-row[data-card="6"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		// The record has no row of its own for a close, so the line the card face prints is the
		// only place it appears — and a finished card always draws it. Its holder is the head's,
		// one line up, so the sentence says the close and not the name.
		await expect(page.locator("#card-dialog-reason")).toHaveText("✓ done");
		await expect(page.locator("#card-dialog-reason")).toBeVisible();
		await expect(page.locator("#card-dialog-owner")).toHaveText("billing-core");

		await page.keyboard.press("Escape");
		await page.locator('#lane-done .bf-row[data-card="7"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		// A second finished card says the same thing, because a close is that it was closed.
		await expect(page.locator("#card-dialog-reason")).toHaveText("✓ done");
	});

	test("says how long the card has held its lane, in the head", async () => {
		// The age belongs beside the lane word: the lane's own name cannot say how long, and
		// the updated stamp cannot either — a note moves that stamp without moving the card.
		const page = session.page.page;
		await page.locator('#lane-execute .bf-row__title:text-is("Billing webhook accepts orders")').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-state")).toHaveText(/^Execute · (\d+[mhd]|now)$/);
		await expect(page.locator("#card-dialog-lane")).toHaveCount(0);
		// A card nobody has taken says the same about the lane it was born in.
		await page.keyboard.press("Escape");
		await page.locator('#lane-backlog .bf-row__title:text-is("Export orders as CSV")').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-state")).toHaveText(/^Backlog · (\d+[mhd]|now)$/);
	});

	test("shows a card's own cost: the cards waiting on it", async () => {
		// A link is stored on the waiting card alone, so the blocker's dialog can only say
		// this by being handed the answer the graph computed.
		const page = session.page.page;
		const at = session.now();
		await session.mutate(
			"2",
			{ kind: "edit", title: undefined, paths: undefined, priority: undefined, dependsOn: ["1"] },
			LEAD,
			at,
		);
		// The face says it too, on the reason's own line, naming the card rather than its id.
		await expect(page.locator('#lane-backlog .bf-row[data-card="1"] .bf-row__reason')).toContainText(
			"· holds up #2 (backlog) Invoice totals round the wrong way",
		);
		await expect(page.locator('#lane-backlog .bf-row[data-card="2"] .bf-row__reason')).toHaveText(
			"waits on #1 (backlog) Export orders as CSV",
		);

		await page.locator('#lane-backlog .bf-row__title:text-is("Export orders as CSV")').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-dependents")).toHaveText("#2 (backlog) Invoice totals round the wrong way");
		await expect(page.locator("#card-dialog-dependents-label")).toBeVisible();
		// The same card waits on nothing, so that row is absent rather than empty.
		await expect(page.locator("#card-dialog-depends")).toBeHidden();
		await page.keyboard.press("Escape");

		// The dependent's own dialog says the other direction, from the same link.
		await page.locator('#lane-backlog .bf-row__title:text-is("Invoice totals round the wrong way")').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		await expect(page.locator("#card-dialog-depends")).toHaveText("#1 (backlog) Export orders as CSV");
		await expect(page.locator("#card-dialog-dependents")).toBeHidden();
	});

	test("walks to the next card with j, and says where it landed", async () => {
		const page = session.page.page;
		await page.locator("#lane-backlog .bf-row__title").first().click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		const opened = (await page.locator("#card-dialog-title").textContent()) ?? "";
		expect(opened).not.toBe("");
		const first = (await page.locator("#card-dialog-where").textContent()) ?? "";
		const read = /^card (\d+) of (\d+): (.*)$/.exec(first);
		if (read === null) throw new Error("the dialog does not say where it landed: " + first);
		const [, at, total, named] = read;
		expect(named).toBe(opened);
		expect(Number(total)).toBeGreaterThan(3);
		expect(Number(at)).toBeGreaterThanOrEqual(1);
		expect(Number(at)).toBeLessThanOrEqual(Number(total));

		await page.keyboard.press("j");
		await expect(page.locator("#card-dialog-where")).toContainText(" of " + total + ": ");
		await expect(page.locator("#card-dialog-title")).not.toHaveText(opened);
		await expect(page.locator("#board-card-dialog")).toBeVisible();

		for (let step = 0; step < Number(total) - 1; step += 1) await page.keyboard.press("j");
		await expect(page.locator("#card-dialog-where")).toHaveText(first);
		await page.keyboard.press("k");
		await expect(page.locator("#card-dialog-where")).toContainText("card " + total + " of " + total + ": ");
		await page.keyboard.press("Escape");
		await expect(page.locator("#board-card-dialog")).toBeHidden();
	});

	test("copies a paths row as a list", async () => {
		const page = session.page.page;
		await page.locator("#lane-execute .bf-row__title").click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();

		// A copy is the fact this row exists for, so the assertion is a copy: the chips are separate
		// nodes and the separators are text, which is what makes the string read like the transcript's
		// `paths: a, b, c` line.
		await expect(page.locator("#card-dialog-path-list")).toHaveText("src/billing, src/api");

		// The notes are drawn newest first, so the list is unordered and the count rides the heading:
		// an `<ol>` claimed a chronology the order does not keep.
		const tag = await page
			.locator("#card-dialog-notes")
			.evaluate((node) => (node as unknown as { tagName: string }).tagName);
		expect(tag).toBe("UL");
		await expect(page.locator("#card-dialog-note-count")).toContainText("2");
	});

	test("stamps both record rows one way", async () => {
		const page = session.page.page;
		await page.locator("#lane-head-done").click();
		await expect(page.locator('#lane-done .bf-row[data-card="6"]')).toBeVisible();
		await page.locator('#lane-done .bf-row[data-card="6"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();

		// Both record rows are stamps of one moment, so both lead with the age.
		await expect(page.locator("#card-dialog-updated")).toHaveText(/^(just now|\d+[smhd]) by /);
		await expect(page.locator("#card-dialog-reviewed")).toHaveText(/^(just now|\d+[smhd]) by /);
	});

	test("names the plan by its file, and keeps the whole path on the title", async () => {
		const page = session.page.page;
		const at = session.now();
		const under = join(homedir(), ".pi/agent/plans/8872d3adda0e/2026-11-11-1500-written-under-home.md");
		// The page's own string, from the page's own rule: `shortenPath` normalizes separators, so a
		// hand-built `~` prefix would carry this platform's and never match on Windows.
		const shortened = shortenPath(under, homedir());
		const named = (path: string): string => path.split(/[\\/]/).pop() ?? "";
		const outside = "/opt/elsewhere/2026-11-11-1500-written-outside-home.md";
		const contract = (record: string) => ({
			kind: "contract" as const,
			artifact: { record },
			goal: "One goal",
			acceptance: "One test",
			scopeOut: "Nothing else",
		});

		await page.locator('#lane-backlog .board-row[data-card="1"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();

		await session.mutate("1", { kind: "claim" }, CORE, at);
		await session.mutate("1", contract(under), CORE, at);
		await expect(page.locator("#card-dialog-plan")).toHaveText(named(under));
		// The whole path, elided from the row, is one hover away — shortened the way the transcript
		// shortens it, so the two surfaces name one plan.
		await expect(page.locator("#card-dialog-plan")).toHaveAttribute("title", shortened);
		// A contract that names no command draws no verify rung — the label leaves with the value.
		await expect(page.locator("#card-dialog-verify")).toBeHidden();
		await expect(page.locator("#card-dialog-verify-label")).toBeHidden();

		await session.mutate("1", contract(outside), CORE, at);
		await expect(page.locator("#card-dialog-plan")).toHaveText(named(outside));
		// A path outside the home is left exactly as recorded, because there is nothing to elide.
		await expect(page.locator("#card-dialog-plan")).toHaveAttribute("title", outside);
	});

	test("says which tree the spot-check's run was taken in, and the branch and commit there", async () => {
		const page = session.page.page;
		await page.locator("#lane-head-done").click();
		await expect(page.locator('#lane-done .bf-row[data-card="6"]')).toBeVisible();
		await page.locator('#lane-done .bf-row[data-card="6"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();
		// The record names the tree, and the clause says `the checkout` rather than the path every
		// reader of this repository already knows.
		await expect(page.locator("#card-dialog-reviewed")).toContainText(
			"`bun run check` passed in the checkout (main @ 3ccd9cd)",
		);
	});

	test("names the merge the close recorded, and draws the run whole", async () => {
		const page = session.page.page;
		await page.locator("#lane-head-done").click();
		await expect(page.locator('#lane-done .bf-row[data-card="6"]')).toBeVisible();
		await page.locator('#lane-done .bf-row[data-card="6"] .bf-row__title').click();
		await expect(page.locator("#board-card-dialog")).toBeVisible();

		// The two rows name different commits on purpose, and this case holds both so neither can be
		// "corrected" into agreement: `reviewed` carries the sha the spot-check verified (`3ccd9cdb`),
		// while `landed` is the merge that carried it (`9a7d2e0`).
		await expect(page.locator("#card-dialog-reviewed")).toContainText("main @ 3ccd9cd");
		await expect(page.locator("#card-dialog-landed")).toHaveText("9a7d2e0");

		// The defect this row replaces was never a missing string: the merge sat in the DOM the whole
		// time, drawn wider than its cell and clipped. This case measures instead — the run's clause
		// now wraps, and no rung of the ladder overflows the cell it is drawn in.
		for (const id of ["#card-dialog-reviewed", "#card-dialog-landed"]) {
			const row = page.locator(id);
			await expect
				.poll(
					async () =>
						row.evaluate((node) => {
							const element = node as unknown as ElementLike;
							return element.scrollWidth <= element.clientWidth;
						}),
					id,
				)
				.toBe(true);
		}
	});
});

/**
 * The served team board page, driven the way a reader drives it in headless Chrome.
 *
 * Carries the retired browser suite
 * `packages/pi-bytefly-team/extensions/team/view/behaviour.test.ts`: lane contents and fold, tab
 * title and icon, keyboard tabs, the filter, lane counts, card fields, notes and Markdown, reader
 * marks, the phone layout, live writes, the footer, and refused files. Each case gets a fresh
 * seeded board and session; the browser is shared by the file.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { expect, type Browser } from "@playwright/test";
import { join } from "node:path";
import { rmSync, writeFileSync } from "node:fs";
import { CORE, LEAD, seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { type TeamBoardSession, openTeamBoard } from "../../fixtures/board.ts";
import { type Doc, type ElementLike, drawn, focusedClass, focusedId, hidden } from "../../fixtures/dom.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const NOW = 1_760_000_000_000;
const clock = { now: () => NOW };

const WHERE = "~/.pi/agent/board/behaviour";
const ROOT = "/Users/someone/my-pi-agent";
const REPO = "my-pi-agent";

describe.skipIf(chrome === undefined)("the served page", () => {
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
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("draws each lane with the rows the store holds", async () => {
		const board = session.page;
		const page = board.page;
		const backlogTitles = board.lane("backlog").locator(".bf-row__title");
		await expect(backlogTitles).toHaveCount(2);
		expect((await backlogTitles.allTextContents()).sort()).toEqual([
			"Export orders as CSV",
			"Invoice totals round the wrong way",
		]);
		await expect(board.lane("execute").locator(".bf-row__title")).toHaveText(["Billing webhook accepts orders"]);
		// Past six finished cards the lane starts folded, so its rows are in the document but hidden: a reader clicks the head to see them.
		await expect(board.laneHead("done")).toHaveAttribute("aria-expanded", "false");
		expect(await hidden(page, "#lane-done")).toBe(true);
		// A folded lane wears the rail the stylesheet draws and the narrow layout sizes.
		await expect(board.laneSection("done")).toHaveAttribute("data-folded", "true");
	});

	test("names itself in the tab, and links the mark the header draws", async () => {
		const board = session.page;
		const page = board.page;
		// A tab is read from a strip of other tabs: the repository's own name tells two boards apart, and the count is the reason a tab is read at
		// all. Both need the store, so the client paints them; the head's `team` is what a tab shows before the first frame.
		await expect(page).toHaveTitle("team · my-pi-agent · 5 open");

		// The mark is the one the header draws, as a `data:` URI the page's own CSP allows.
		await expect(page.locator('link[rel="icon"]')).toHaveCount(2);
		const icons = await page.$$eval('link[rel="icon"]', (nodes) =>
			Array.from(nodes as ArrayLike<ElementLike>, (node) => node.getAttribute("href") ?? ""),
		);
		for (const href of icons) expect(href.startsWith("data:image/svg+xml,")).toBe(true);

		// And the browser draws it under the page's own CSP: an icon it refused, or a URI it could not parse, would report no width at all.
		const drawnIcon = await page.evaluate(
			() =>
				new Promise<number>((resolve) => {
					const doc = globalThis as unknown as {
						document: { querySelector(selector: string): ElementLike | null };
						Image: new () => {
							naturalWidth: number;
							src: string;
							onload: (() => void) | null;
							onerror: (() => void) | null;
						};
					};
					const image = new doc.Image();
					image.onload = () => resolve(image.naturalWidth);
					image.onerror = () => resolve(0);
					image.src = doc.document.querySelector('link[rel="icon"]')?.getAttribute("href") ?? "";
				}),
		);
		expect(drawnIcon).toBeGreaterThan(0);
	});

	test("switches the two tabs from the keyboard, with one in the Tab order", async () => {
		const board = session.page;
		const page = board.page;
		// A strip is one stop in the Tab order, not two: the arrows walk the tabs from the selected one, so only it
		// takes a Tab and the other is reached by the key the widget documents.
		await expect(board.viewTab("works")).toHaveAttribute("tabindex", "0");
		await expect(board.viewTab("mails")).toHaveAttribute("tabindex", "-1");
		await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");

		await board.viewTab("works").focus();
		await page.keyboard.press("ArrowRight");
		await expect(board.viewPanel("mails")).toBeVisible();
		await expect(board.viewTab("mails")).toHaveAttribute("aria-selected", "true");
		expect(await focusedId(page)).toBe("board-view-mails");

		await page.keyboard.press("Home");
		await expect(board.viewPanel("mails")).toBeHidden();
		await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
	});

	test("filters on a note's words, which the tool's query reads too", async () => {
		const board = session.page;
		// Nothing on the card's face says "retries": the word lives in a note, and the filter runs the module's own predicate rather than a copy of
		// it.
		await board.filter("retries");
		await expect(board.lane("execute").locator(".bf-row")).toHaveCount(1);
		await expect(board.lane("execute").locator(".bf-row__title")).toHaveText(["Billing webhook accepts orders"]);
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(0);
	});

	test("narrows the lanes from the one filter box", async () => {
		const board = session.page;
		await board.filter("invoice");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(1);
		await expect(board.lane("backlog").locator(".bf-row__title")).toHaveText(["Invoice totals round the wrong way"]);
		await expect(board.lane("execute").locator(".bf-row")).toHaveCount(0);
		// Clearing it puts the board back: the filter is a view, never a store read.
		await board.filter("");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(2);
	});

	test("folds Done past six cards, and unfolds it on a click", async () => {
		const board = session.page;
		const page = board.page;
		await board.laneHead("done").click();
		await expect(board.lane("done").locator(".bf-row")).toHaveCount(7);
		expect(await hidden(page, "#lane-done")).toBe(false);
		await expect(board.laneHead("done")).toHaveAttribute("aria-expanded", "true");
		await expect(board.laneSection("done")).toHaveAttribute("data-folded", "false");

		await board.laneHead("done").click();
		expect(await hidden(page, "#lane-done")).toBe(true);
	});

	test("switches lanes from the tab rail when the board is one column", async () => {
		const board = session.page;
		const page = board.page;
		await page.setViewportSize({ width: 860, height: 900 });
		await drawn(page);
		await expect(board.picker()).toBeVisible();
		// The rail is one button per lane, and it names the lane it is showing through aria-pressed; the other lanes are out of the document's flow:
		// one column, one lane.
		await expect(board.picker().locator(".bf-tabs__item")).toHaveCount(5);
		await expect(board.pickerButton("backlog")).toHaveAttribute("aria-pressed", "true");
		await board.pickerButton("execute").click();
		// The rail shows one lane; a lane's list is the fold's own state, so the wait is on the section a reader sees rather than on the list inside
		// it.
		await expect(page.locator('.bf-lane[data-lane="backlog"]')).toBeHidden();
		await expect(page.locator('.bf-lane[data-lane="execute"]')).toBeVisible();
		await expect(board.pickerButton("execute")).toHaveAttribute("aria-pressed", "true");
		await expect(board.pickerButton("backlog")).toHaveAttribute("aria-pressed", "false");
	});

	test("names a lane's count in words, so the heading is not one glued word", async () => {
		const board = session.page;
		const page = board.page;
		const head = (lane: string) => `.bf-lane[data-lane="${lane}"] .bf-lane__head`;
		await expect(page.locator(head("backlog"))).toHaveAttribute("aria-label", "Backlog, 2 cards");
		// A pulled lane says the count it holds and the limit: two planned cards of three.
		await expect(page.locator('.bf-lane[data-lane="plan"] .bf-lane__count')).toHaveText("2/3");
		await expect(page.locator(head("plan"))).toHaveAttribute("aria-label", /^Plan, 2 of 3/);

		// A filtered lane names what it shows against the rows it holds, not the limit.
		await board.filter("invoice");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(1);
		await expect(page.locator('.bf-lane[data-lane="backlog"] .bf-lane__count')).toHaveText("1/2");
		await expect(page.locator(head("backlog"))).toHaveAttribute("aria-label", "Backlog, 1 of 2");

		// The round's columns count themselves the same way, each in its own noun. They sit in two hosts now —
		// the band and the roster sheet — and both are always filled, so no tab hides one.
		await board.filter("");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(2);
		const captions = await page.$$eval(".bf-section__cap", (nodes) =>
			Array.from(nodes as ArrayLike<ElementLike>, (node) => node.getAttribute("aria-label") ?? ""),
		);
		// The page carries more sections than it once did (the queue and the desk's columns), so each caption
		// is found by its name.
		expect(captions.some((caption) => /^Agents, \d+ agents?$/.test(caption))).toBe(true);
		// The band is titled for its reader, and this page's session holds no seat: the caption is the plain one.
		expect(captions.some((caption) => /^Waiting, \d+ asks?$/.test(caption))).toBe(true);
		// This bus holds no mail, so the desk draws no caption at all: it says so in its own words, and a
		// heading that counted nothing would be the glued word this case is about. The caption's unit —
		// threads — is asserted where the desk has mail to count, in `desk-query.test.ts`.
		await expect(page.locator("#board-desk-list")).toContainText("no mail yet");
		expect(captions.some((caption) => /^mail, \d+ (messages?|rows?)$/.test(caption))).toBe(false);
	});

	test("says what a card's age is: the lane it entered, not its last write", async () => {
		const board = session.page;
		const age = board.lane("execute").locator(".bf-row .bf-row__meta [data-at]").first();
		await expect(age).toBeVisible();
		await expect(age).toHaveText(/^\d+[mhd]$|^now$/);
		await expect(age).toHaveAttribute("title", /^in this lane (just now|\d+[mhd] ago)$/);
	});

	test("wears its kind, its priority and its paths as fields, not as prose", async () => {
		const board = session.page;
		const page = board.page;
		// The executing card is the seeded one with a priority, so its head is the case: what kind of work it is leads, the order it is in sits beside
		// it, and who holds the card is a plain name on the note's last line, not the chip a path wears.
		const row = board.lane("execute").locator(".bf-row");
		const top = row.locator(".board-row__top");
		await expect(top.locator(".bf-row__kind")).toHaveText("feature · breaking");
		await expect(top.locator(".board-row__priority")).toHaveText("high");
		await expect(row.locator(".board-row__owner")).toHaveText("billing-core");
		// A path is a value a reader types, so it wears the dialog's mono face on the row too.
		const mono = await page.$eval("#lane-execute .bf-row .board-row__paths .bf-tag", (node) =>
			(globalThis as unknown as { getComputedStyle(node: ElementLike): { fontFamily: string } })
				.getComputedStyle(node)
				.fontFamily.toLowerCase(),
		);
		expect(mono).toContain("mono");
	});

	test("names the hints behind its +N chip, and lists them for a reader who never hovers", async () => {
		const hints = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"];
		const added = await session.store.create({ title: "A card with five hints", paths: hints }, CORE, clock.now());
		const board = session.page;
		const page = board.page;
		const card = page.locator(`#board-lanes .bf-row[data-card="${added.id}"]`);
		const paths = card.locator(".board-row__paths");
		await expect(paths).toBeVisible();

		// The marker trails the row as a count, and the hints past the third live in the dialog until a reader hovers it — one per line, as the
		// tag's title.
		const rest = paths.locator('.bf-tag[aria-hidden="true"]');
		await expect(rest).toHaveText("+2");
		await expect(rest).toHaveAttribute("title", "src/d.ts\nsrc/e.ts");

		// And they are in the list, as text a screen reader reads and the title describes.
		await expect(paths.locator(".sr-only")).toHaveText(["src/d.ts", "src/e.ts"]);
		await expect(card.locator(".bf-row__title")).toHaveAttribute("aria-describedby", `card-paths-${added.id}`);
	});

	test("draws the state on the face and repeats it in the card's description, so the keyboard reaches it", async () => {
		const board = session.page;
		const page = board.page;
		// The face draws the state a card owes somebody, and the title button carries the same sentence as its description, so focusing it — by walking
		// or by Tab — says what the card still needs without opening it.
		const row = board.lane("execute").locator(".bf-row").first();
		const id = (await row.getAttribute("data-card")) ?? "";
		const line = page.locator(`.bf-row[data-card="${id}"] .bf-row__reason`);
		await expect(line).toBeVisible();
		const reason = (await line.textContent()) ?? "";
		expect(reason).not.toBe("");
		await expect(line).toHaveAttribute("data-tone", "muted");
		const title = page.locator(`.bf-row[data-card="${id}"] .bf-row__title`);
		await expect(title).toHaveAttribute("aria-describedby", new RegExp(`card-reason-${id}`));
		await expect(page.locator(`#card-reason-${id}`)).toHaveText(reason);
		await title.focus();
		expect(await focusedClass(page)).toContain("bf-row__title");
	});

	test("says how many notes a card carries, and the last note's age only when it adds a fact", async () => {
		// A note is itself a write, so the newest note is usually the newest stamp on the card: printing its age beside the updated one gave the
		// meta line two identical bare numbers.
		const quiet = await session.store.create(
			{ title: "A card whose note was its last write", paths: [], note: "one note" },
			CORE,
			clock.now(),
		);
		const busy = await session.store.create(
			{ title: "A card written again after its note", paths: [], note: "one note" },
			CORE,
			clock.now(),
		);
		// Two days on, so the claim's stamp and the note's read as different ages: the fixture's clock is fixed, and a difference of minutes would
		// round to the same day count.
		await session.mutate(busy.id, { kind: "claim" }, CORE, clock.now() + 2 * 86_400_000);

		const board = session.page;
		const page = board.page;
		const quietChip = page.locator(`.bf-row[data-card="${quiet.id}"] .board-row__notes`);
		await expect(quietChip).toBeVisible();
		await expect(quietChip).toHaveText("1 note");
		// No stamp of its own, so nothing to keep honest and nothing to hover for.
		await expect(quietChip.locator("[data-at]")).toHaveCount(0);

		// A later write that is not a note leaves the two ages saying different things, so the note's own earns its place: it says when the
		// conversation went quiet, which the card's updated stamp cannot.
		const busyChip = page.locator(`.bf-row[data-card="${busy.id}"] .board-row__notes`);
		await expect(busyChip).toBeVisible();
		await expect(busyChip).toHaveText(/^1 note \u00b7 \d+[a-z]+$/);
		const updated =
			(await page.locator(`.bf-row[data-card="${busy.id}"] .bf-row__meta [data-at]`).first().textContent()) ?? "";
		const written = (await busyChip.textContent()) ?? "";
		expect(written).not.toBe(`1 note \u00b7 ${updated}`);
		await expect(busyChip.locator("[data-at]")).toHaveAttribute("data-at-title", "last note {age} by billing-core");

		// A card nobody has annotated draws nothing at all rather than "0 notes".
		const bare = await session.store.create({ title: "A card with no history", paths: [] }, CORE, clock.now());
		const bareRow = page.locator(`.bf-row[data-card="${bare.id}"]`);
		await expect(bareRow).toBeVisible();
		await expect(bareRow.locator(".board-row__notes")).toHaveCount(0);
	});

	test("reads a note as the Markdown it was typed as, and refuses a target it should", async () => {
		// A note is the one field the page hands to a parser, so what it may become is worth pinning: the kit's inline renderer appends text and
		// four atoms, and a link is made only for a target its policy allows.
		const note =
			"see `retry.ts` and **do not** widen MAX_TRIES — https://example.com/notes and [x](javascript:alert(1))";
		const added = await session.store.create(
			{ title: "A card with Markdown in a note", paths: [], note },
			CORE,
			clock.now(),
		);
		const board = session.page;
		const page = board.page;
		const title = page.locator(`.bf-row[data-card="${added.id}"] .bf-row__title`);
		await expect(title).toBeVisible();
		await title.click();
		await expect(board.dialog()).toBeVisible();

		const text = page.locator("#card-dialog-notes .board-dialog__note-text");
		await expect(text).toBeVisible();
		// The atoms the note asked for, and their text without the delimiters that made them.
		await expect(text.locator("code")).toHaveText(["retry.ts"]);
		await expect(text.locator("strong")).toHaveText(["do not"]);
		const links = text.locator("a");
		await expect(links).toHaveCount(1);
		await expect(links).toHaveText("https://example.com/notes");
		await expect(links).toHaveAttribute("href", "https://example.com/notes");
		// The renderer is the dialog's own: the page's globals stay the runtime's bodies, so a fragment cannot reach a helper the dialog happens to
		// carry.
		expect(await page.evaluate(() => typeof (globalThis as unknown as { renderInline?: unknown }).renderInline)).toBe(
			"undefined",
		);
		// The refused target is still readable, as the text it was: no anchor was made for it.
		await expect(text).toContainText("[x](javascript:alert(1))");
		await expect(text.locator('[href^="javascript:"]')).toHaveCount(0);
		await page.keyboard.press("Escape");
		await expect(board.dialog()).toBeHidden();
	});

	test("marks the card the reader is on, and the ones they have read", async () => {
		const board = session.page;
		const page = board.page;
		const row1 = page.locator('.bf-row[data-card="1"]');
		const row2 = page.locator('.bf-row[data-card="2"]');

		// j lands on the first drawn card, and the mark follows focus rather than the key.
		await page.keyboard.press("j");
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).not.toHaveAttribute("data-visited", "true");

		// Opening it is reading it, and Esc leaves the reader where they were rather than at the top of the lane.
		await page.keyboard.press("Enter");
		await expect(board.dialog()).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(board.dialog()).toBeHidden();
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");

		// The next step moves the mark one card on and leaves the read one behind it, which is the place a wrap used to lose.
		await page.keyboard.press("j");
		await expect(row1).not.toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");
		await expect(row2).toHaveAttribute("data-current", "true");
		await expect(row2).not.toHaveAttribute("data-visited", "true");

		// k walks back, and the card is current again with its read mark intact.
		await page.keyboard.press("k");
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");
	});

	test("keeps a 24px target and a whole lane switch on a phone", async () => {
		const board = session.page;
		const page = board.page;
		// The fold control is the head's only action, and the height a pointer aims at is the box.
		const toggle = board.laneHead("plan");
		await expect(toggle).toBeVisible();
		const box = await toggle.boundingBox();
		expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(24);

		// 320px: the five lane buttons wrap, so none of them — least of all the pressed one — is out of reach without a sideways scroll nobody can
		// see. The picker is the Board tab's, so this stays on it rather than leaving the tab switch for a tab that has no picker.
		await page.setViewportSize({ width: 320, height: 720 });
		await drawn(page);
		const picker = await page.evaluate(() => {
			const box = (globalThis as unknown as { document: Doc }).document.getElementById("board-picker");
			return { scrollWidth: box?.scrollWidth ?? 0, clientWidth: box?.clientWidth ?? 0 };
		});
		expect(picker.scrollWidth).toBeLessThanOrEqual(picker.clientWidth + 1);
	});

	test("says an offer nobody took, in the words the queue uses", async () => {
		// The offer is `team`'s verb; what the page owes a lead is the age, because that is the difference between nobody having looked and nobody
		// taking it.
		await session.mutate("1", { kind: "offer" }, LEAD, clock.now() - 45_000);
		const board = session.page;
		const reason = board.lane("backlog").locator('.bf-row[data-card="1"] .bf-row__reason');
		// The age is the browser's clock against the fixture's fixed one, so the test pins the sentence's shape and the fact; the age rule itself
		// is `formatAge`'s own unit test, which is the only place it can be pinned without a clock.
		await expect(reason).toHaveText(/^offered \d+[a-z] ago \u2014 nobody took it$/);
		// An offer is merely true of the card: the tone table draws it muted, not urgent.
		await expect(reason).toHaveAttribute("data-tone", "muted");
	});

	test("shows a card another session writes, without a reload", async () => {
		const board = session.page;
		const page = board.page;
		// A marker on the document proves the card arrived without a navigation.
		expect(
			await page.evaluate(() => ((globalThis as unknown as { __teamE2eMarker?: boolean }).__teamE2eMarker = true)),
		).toBe(true);
		const added = await session.store.create({ title: "A card another session added", paths: [] }, CORE, clock.now());
		await expect(board.cardInLane("backlog", "A card another session added")).toBeVisible();
		expect(
			await page.evaluate(() => (globalThis as unknown as { __teamE2eMarker?: boolean }).__teamE2eMarker === true),
		).toBe(true);
		expect(added.title).toBe("A card another session added");
	});

	test("keeps a path longer than the row inside it, and the whole value on its title", async () => {
		// A path with no break opportunity, longer than any lane: a one-line, nowrap tag used to spill out of the row and over the lane beside it.
		const path = `src/billing/reconciliation/legacy-adapter/compat/shim/${"x".repeat(90)}/index.ts`;
		const added = await session.store.create({ title: "A card with a long hint", paths: [path] }, CORE, clock.now());
		const board = session.page;
		const page = board.page;
		const chip = page.locator(`#board-lanes .bf-row[data-card="${added.id}"] .board-row__paths .bf-tag`);
		await expect(chip).toBeVisible();
		await expect(chip).toHaveAttribute("title", path);
		const spills = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			return Array.from(document.querySelectorAll("#board-lanes .bf-row"))
				.filter((row) => row.scrollWidth > row.clientWidth + 1)
				.map((row) => row.getAttribute("data-card") ?? "?");
		});
		expect(spills).toEqual([]);
	});

	test("names the repository in the header and the root on its hover", async () => {
		const board = session.page;
		const page = board.page;
		// The toolbar's one permanent fact is the board it is a board of: the file says it, so it is readable before a frame arrives, and the client
		// keeps it true from the snapshot. The seat the page is served as is not a fact about the cards, and the page no longer says it.
		await expect(board.repo()).toHaveText(REPO);
		await expect(board.repo()).toHaveAttribute("title", ROOT);
		await expect(page.locator("#board-me")).toHaveCount(0);
		await expect(page.locator("header")).not.toContainText("team-lead");
	});

	test("names the store, its cards, and its size in the footer — and what it could not read", async () => {
		const board = session.page;
		const footer = board.where();
		await expect(footer).toContainText("cards");
		// The name is the header's fact, so the footer starts with the store: one owner per fact.
		await expect(footer).toContainText(`store ${WHERE}`);
		await expect(footer).not.toContainText(REPO);
		await expect(footer).toContainText("12 cards");
		await expect(footer).not.toContainText("could not be read");
		// Nothing is refused, so the line has no second statement to make on hover.
		expect(await footer.getAttribute("title")).toBeNull();

		// A file this build cannot read is counted beside the size, and named on the hover with the reason the store refused it: a count alone is a
		// fact a reader cannot act on.
		const unreadable = join(session.store.dir, "cards", "0099.json");
		writeFileSync(unreadable, JSON.stringify({ v: 2, id: "99", title: "From a newer build" }));
		try {
			await expect(footer).toContainText("could not be read");
			await expect(footer).toContainText("1 file could not be read");
			const title = (await footer.getAttribute("title")) ?? "";
			expect(title).not.toContain(ROOT);
			expect(title).toContain("0099.json");
			expect(title).toContain("not a card record");
		} finally {
			rmSync(unreadable, { force: true });
		}
	});
});

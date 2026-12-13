/**
 * The board page's chrome: the toolbar's zones, the bar under it, and the footer.
 *
 * Held apart from `pages.test.ts`, which is at its size bar: the document's *card* rules stay
 * there, and what the shell wears between its header and its footer is checked here — read from
 * the same served document, so the two suites cannot disagree about what a reader is given.
 *
 * The stream's own case needs a browser: it reads what the page offers once its server has gone.
 * Where the machine has none the case skips, naming `PI_CHROME`, so `bun run check` stays green
 * on a runner without Chrome and still says why nothing ran.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { WEB_THEME_TOKENS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { over, ratio } from "../../../../../test/helpers/palette-contrast.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { serveBoardPage } from "../../../../../test/helpers/board-page.ts";
import { boardDocument as pageOf, REPO, ROOT, WHERE } from "../../../../../test/helpers/board-document.ts";
import { WIDTH_WARNING_TEXT } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { renderBoardPage } from "./page.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CSS, LANE_PAPER } from "./styles.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

describe("the toolbar", () => {
	test("says the window is too narrow, above the toolbar it speaks for", () => {
		// The board draws no frame — the frame's own scope leaves it out — so this page places the
		// atom itself: one copy, above the toolbar, in the sentence the framed pages carry.
		const page = pageOf("works");
		expect(page).toContain(`>${WIDTH_WARNING_TEXT}</div>`);
		// The markup once: the sheet names the class too, so the count is of the element, not the word.
		expect(page.split('class="bf-app__width-warning"').length - 1).toBe(1);
		expect(page.indexOf('class="bf-app__width-warning"')).toBeLessThan(page.indexOf('class="bf-app__head"'));
	});

	test("carries the page's state as chips, and the app's chrome last", () => {
		// One owner per fact: read-only and the stream's state are the header's chips, the way
		// browse wears them, and the reload control is the one action a dropped stream offers.
		const page = pageOf("works");
		expect(page).toContain('<div class="bf-app__facts">');
		expect(page).toContain('<span class="bf-live bf-tone--accent" id="board-status"');
		expect(page).toContain('<span class="bf-live__glyph" aria-hidden="true">◉</span>');
		expect(page).toContain('<span class="bf-live__text">connecting…</span>');
		expect(page).toContain('id="reload-hint"');
		// The app's chrome is its own zone, so `?` stops reading as one of the board's controls.
		expect(page).toContain(
			'<div class="bf-app__chrome"><button type="button" class="bf-btn bf-btn--icon" id="keys-open"',
		);
		// The chip is where a reader looks for the state, not a region that announces it.
		expect(page).not.toContain('aria-live="polite">connecting');
	});

	test("says which of the four states the stream is in, and offers the reload only once it is gone", () => {
		// The states and their transitions are the shared client's (`lib/surface/web/live-stream.test.ts`),
		// and so are the words and tones now: the board paints through the kit's one table and adds
		// only the frame's age. A stream that dropped is not yet a page that is wrong, so the
		// control waits for `dead`.
		expect(BOARD_CLIENT_JS).toContain("board.paintLiveState(node, state");
		expect(BOARD_CLIENT_JS).toContain("board.lastFrame");
		expect(BOARD_CLIENT_JS).not.toContain('text = "reconnecting');
		expect(BOARD_CLIENT_JS).toContain('reload.hidden = state !== "dead"');
		// The age ticker repaints the state the stream is in: one that always said `live` flipped
		// an error back to a live chip within the second.
		expect(BOARD_CLIENT_JS).toContain("badge(streamState, board.lastFrame)");
		// One stream, opened by the client the kit hands every served page — and the token that
		// admits it handed over rather than spliced: a page that built its own query could drop
		// the one credential its mount checks, on the stream as on every other route.
		expect(BOARD_CLIENT_JS).toContain("board.liveStream({");
		expect(BOARD_CLIENT_JS).toContain("token: token,");
		// The URL this page opens is its own path and no query: the kit appends the token, so the
		// bundle's one `?token=` is the one the client wrote.
		expect(BOARD_CLIENT_JS).toContain('url: pageBase() + "/events",');
	});

	test("names the repository in the toolbar, and the root on its hover", () => {
		const page = pageOf("works");
		expect(page).toContain(
			`<span class="bf-context bf-context--subject" id="board-repo" title="${ROOT}"><bdi>${REPO}</bdi></span>`,
		);
		// Both are server data, and a repository path can hold a quote: it is escaped, because
		// the root goes in an attribute.
		const odd = renderBoardPage({ view: "works", base: "", repo: "a&b", root: '/tmp/"x"', where: WHERE });
		expect(odd).toContain('title="/tmp/&quot;x&quot;"');
		expect(odd).toContain("<bdi>a&amp;b</bdi>");
		// The frame rewrites the name, so it writes into the label's isolate rather than over it:
		// the row is rtl, and a name opening with a dot would otherwise move behind the name.
		expect(BOARD_CLIENT_JS).toContain('(repo.querySelector("bdi") || repo).textContent = view.repo;');
	});
});

describe("the bar under it", () => {
	test("holds the board's own controls, in the order a reader uses them", () => {
		// The header answers who the board is of and whether it is live; the switch, the meter,
		// and the quick open answer what the reader is looking at, so they get the row below it.
		const page = pageOf("works");
		const bar = page.slice(page.indexOf('<div class="bf-app__ctl board-bar">'));
		for (const id of [
			'id="board-view-works"',
			'id="board-view-mails"',
			'id="board-progress"',
			'id="board-quick-open"',
		]) {
			expect(bar, id).toContain(id);
		}
		expect(bar.indexOf('id="board-quick-open"')).toBeGreaterThan(bar.indexOf('id="board-progress"'));
	});

	test("keeps the done meter at every width", () => {
		// It used to be the toolbar's, and a narrow window had no room for it beside the tabs,
		// the filter, and the chrome. In a row of its own it does, so the count is not a fact
		// that appears and disappears with the window.
		const media = BOARD_CSS.slice(BOARD_CSS.indexOf("@media (max-width:1180px)"));
		expect(media.slice(0, media.indexOf("@media (max-width:860px)"))).not.toContain("board-progress");
		expect(BOARD_CSS).toContain(".board-bar{gap:var(--space-3)}");
	});
});

describe("the footer", () => {
	test("calls a refused card file a file, as the tool does", () => {
		// `board list` says "N files this build cannot read", and this line said "cards" while its
		// own hover said files: one fact, one noun.
		expect(BOARD_CLIENT_JS).toContain('plural(view.skipped.length, "file")');
		expect(BOARD_CLIENT_JS).toContain('" could not be read"');
		expect(BOARD_CLIENT_JS).not.toContain('plural(view.skipped.length, "card")');
	});

	test("names the store before the first frame arrives", () => {
		// The store is the one footer fact the document can state, so a slow frame leaves a
		// line that names the board rather than an empty bar; the counts follow with the frame.
		const page = pageOf("works");
		expect(page).toContain('<footer class="bf-app__foot">');
		expect(page).toContain(`<span class="bf-footer__facts" id="board-where">store ${WHERE}</span>`);
	});
});

/** The board the stream case reads, and its browser. */
let board: BoardBrowser;

/**
 * The reconnect hint the stream case serves, in ms.
 *
 * A browser waits the hint out before it tries again, so the product's two seconds makes the
 * drop take ~4.6 s to become `dead` — three failed connects, two waits. That delay is the
 * browser's own, so it is shortened at the hint the page serves rather than by widening a
 * paint budget: the case is then a wiring check that finishes in half a second.
 */
const QUICK_RETRY_MS = 50;

describe.skipIf(CHROME === undefined)("a dropped stream", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test("offers the one action it leaves, and names the state", async () => {
		// A page whose server has gone is stale, not wrong: the chip says so in the danger tone
		// and the reload control appears beside it. Nothing is confirmed and nothing is written —
		// reloading is the only thing a reader can do here, so it is a control, not a dialog.
		const served = await serveBoardPage({
			store: board.store,
			now: clock.now,
			retryMs: QUICK_RETRY_MS,
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
		const page = await board.tab(served.url);
		try {
			const chipText = () => page.textContent("#board-status");
			await page.waitForFunction(
				() =>
					(
						(
							globalThis as unknown as {
								document: { getElementById(id: string): { textContent: string | null } | null };
							}
						).document.getElementById("board-status")?.textContent ?? ""
					).includes("live"),
				undefined,
				{ timeout: PAINT_MS },
			);
			// A stream that is arriving offers no reload: the page it drew is still true.
			expect(await page.isVisible("#reload-hint")).toBe(false);
			expect(await page.getAttribute("#board-status", "class")).toContain("bf-tone--success");

			await served.close();
			// A stream that did not come back is where the page stops being true, so the chip ends
			// at `offline` in the danger tone and the reload appears beside it. What `dead` means is
			// the shared client's transitions (`lib/surface/web/live-stream.test.ts`), the hint it backs off
			// on is the sink's ladder (`lib/surface/http/sink.test.ts`), and this case is the wiring between
			// them: three failed connects from this page, and the control a reader is left with.
			await page.waitForSelector("#reload-hint:not([hidden])", { timeout: PAINT_MS });
			expect(await chipText()).toContain("offline");
			expect(await page.getAttribute("#board-status", "class")).toContain("bf-tone--danger");
			// The control names the action and keeps the remedy on its hover.
			expect((await page.textContent("#reload-hint"))?.trim()).toBe("⟳reload");
			expect(await page.getAttribute("#reload-hint", "title")).toBe("Run /board again if this does not clear");
		} finally {
			await page.close();
			await served.close();
		}
	});
});

/**
 * The bar's meter, over a real page: it is the round's record, so it belongs to the tab about the round.
 * The Mails desk counts mail, and a gauge over it stating `4/9 done` lends it the works' record (#1714).
 */
describe.skipIf(CHROME === undefined)("the meter's tab", () => {
	let meter: BoardBrowser;

	beforeAll(async () => {
		meter = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
	}, 30_000);

	afterAll(async () => {
		await meter?.close();
	}, 30_000);

	test("is shown on the works and absent on the mails desk", async () => {
		const page = await meter.reuse();
		const progress = () =>
			page.evaluate(() => {
				const node = (
					globalThis as unknown as {
						document: {
							getElementById(id: string): { hidden: boolean; getAttribute(name: string): string | null } | null;
						};
					}
				).document.getElementById("board-progress");
				return { hidden: node?.hidden ?? false, max: Number(node?.getAttribute("aria-valuemax") ?? "0") };
			});
		// The fixture holds more than two cards, so the meter is not hidden by its own threshold: the only
		// thing that can hide it here is the tab.
		const works = await progress();
		expect(works.max, "the fixture's board is large enough for the meter to draw").toBeGreaterThanOrEqual(3);
		expect(works.hidden).toBe(false);
		await page.click("#board-view-mails");
		expect((await progress()).hidden, "the works' ratio drew over the mails desk").toBe(true);
		await page.click("#board-view-works");
		expect((await progress()).hidden, "the meter did not come back with the tab").toBe(false);
	});
});
describe("the page's elevation", () => {
	test("lifts only the dialog through the kit's tokens, never a literal", () => {
		// A note is a flat sheet of the lane's paper until a reader points at it, and the dialog floats
		// above everything: each depth names a kit token, so neither can fork the way a hand-written
		// blur would. The card's lift is the design page's hover — the first elevation — and the
		// dialog keeps the second.
		expect(BOARD_CSS).not.toMatch(/\.bf-lane \.board-row\{[^}]*box-shadow:var\(/);
		expect(BOARD_CSS).toMatch(/\.board-dialog__panel\{[^}]*box-shadow:var\(--shadow-2\)/);
		expect(BOARD_CSS).toMatch(
			/\.bf-lane \.board-row:hover\{transform:translateY\(-2px\);box-shadow:var\(--shadow-1\)\}/,
		);
		for (const shadow of BOARD_CSS.matchAll(/box-shadow:([^;}]+)/g)) {
			if (shadow[1].startsWith("inset ")) continue;
			// A removal is not an elevation: the print and reduced-motion blocks take the lift away.
			expect(["none", "var(--shadow-1)", "var(--shadow-2)", "var(--shadow-2)!important"], shadow[1]).toContain(
				shadow[1],
			);
		}
	});
});

describe("the faint tier on a card", () => {
	test("clears AA on every lane's paper, for the tier a card prints", () => {
		// A board card's paper is the lane's tone, an alpha over the plane where it sits — none of the
		// three planes the kit's suite measures. v4 settles the tier rather than the paper: a card's
		// faintest text is `--muted`, because `--dim` is an ornament and a canvas-plane label there
		// (4.18 on the accent paper, under AA). So the one tier a card prints is measured on every
		// paper the lane table can name, in both appearances.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const [role, token] of Object.entries(LANE_PAPER)) {
				// `over` leaves a solid token as it is and lays a tint over the plane, which is what the page does.
				const paper = over(tokens[token] as string, tokens["--surface"] as string);
				for (const tier of ["--muted"] as const) {
					expect(
						ratio(tokens[tier] as string, paper),
						`${appearance} ${tier} on the ${role} paper`,
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});
});

describe("the agent monogram", () => {
	test("labels a monogram in the text colour, and leaves the lead's inverted", () => {
		// A monogram is a 12px semibold label on the accent wash, and the accent's own ratio on that
		// wash is 4.27 on the raised paper a card sits on — the pairing #736 moved off five rules.
		// The lead's is the other mark: it fills with the accent and takes --on-accent, which is a
		// statement about who leads rather than a quieter way to say the same thing.
		// Anchored to a line, because the lead's selector contains this one as a substring.
		const body = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const plain = body(/^\.board-agent__monogram\{([^}]*)\}/m);
		expect(plain, "a monogram sits on the wash").toContain("background:var(--accent-soft)");
		expect(plain, "and its label is the text colour").toContain("color:var(--text)");
		expect(plain, "never the accent").not.toMatch(/(^|[;{])color:var\(--accent\)/);
		const lead = body(/^\.board-agent\[data-lead="1"\] \.board-agent__monogram\{([^}]*)\}/m);
		expect(lead, "the lead's monogram is the accent fill").toContain("background:var(--accent)");
		expect(lead, "with the canvas colour on it").toContain("color:var(--on-accent)");
		// Both pairings clear AA where the board paints them, in both appearances.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			const wash = over(tokens["--accent-soft"] as string, tokens["--raised"] as string);
			expect(ratio(tokens["--text"] as string, wash), `${appearance} monogram on the wash`).toBeGreaterThanOrEqual(4.5);
			expect(
				ratio(tokens["--on-accent"] as string, tokens["--accent"] as string),
				`${appearance} lead monogram on the fill`,
			).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe("the agent card's paper and its turn", () => {
	test("draws the turn as the ring a landed write wears, never the ground", () => {
		// The card's paper is the session's presence, and presence is a judgement twice over: `quiet`
		// licenses a take-back (`domain/lead.ts` `mayTakeBack`) and `gone` frees the card, so both are
		// tones. A turn is merely true of a session that is fine (`domain/tone.ts`), so it wears a mark
		// and never the ground. The mark is the page's own for news — the ring a card a peer's write just
		// moved wears, held for the whole turn rather than for the breath that one lasts — so a session at
		// work is spelled in the vocabulary every other card on the page already uses.
		expect(BOARD_CSS).not.toContain('.board-agent[data-state="working"]');
		expect(BOARD_CSS).not.toMatch(/\.board-agent[^{]*\{[^}]*--paper:var\(--accent-soft\)/);
		/** One rule's declarations, or a failure naming the rule that went missing. */
		const declarations = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const turn = declarations(/^\.board-agent\[data-working="1"\]\{([^}]*)\}/m);
		// Held to the rule it copies rather than to a second copy of its numbers: the two rings are one
		// mark in two tenses, so a change to the weight, the role or the offset moves both or fails here.
		expect(turn, "the ring an arriving write wears, held for the whole turn").toBe(
			declarations(/^\.bf-lane \.board-row\[data-changed="true"\]\{([^}]*)\}/m),
		);
		expect(turn, "a ring, never a shadow on the card").not.toContain("box-shadow");
		expect(turn, "and never a fill").not.toContain("--paper");
	});

	test("clears AA for the two tiers a presence card prints, on the ground it sits on", () => {
		// The monogram's wash is measured over `--raised` (#736), which is why a turn cannot become the
		// paper: an accent-soft ground would put that wash on its own colour. What a presence card does
		// print — the name in `--text`, the state in `--muted` — is measured here against the plane it
		// actually sits on, which is the canvas and not the lane papers the case above covers.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const paper of ["--raised", "--danger-soft"] as const) {
				const ground = over(tokens[paper] as string, tokens["--canvas"] as string);
				for (const tier of ["--text", "--muted"] as const) {
					expect(
						ratio(tokens[tier] as string, ground),
						`${appearance} ${tier} on the ${paper} ground`,
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	test("wears the brand ink on the card's number, and paints no stripe", () => {
		// The mark is the page's, not the kit's: a plan card (whose sheet is a contract being written)
		// is its own sheet, so it opts in through the record's one attribute — and the fact is carried
		// by the number's ink. A rule belongs under a thing, never over one, so the 2px stripe that
		// used to sit above the card is gone; the mail row that shares the attribute keeps its paper.
		expect(BOARD_CSS).toContain(
			'.bf-lane .board-row[data-rule="brand"] .bf-row__id{color:var(--lane-role,var(--accent))}',
		);
		expect(BOARD_CSS).not.toContain('.bf-lane .board-row[data-rule="brand"]::before');
		expect(BOARD_CSS).not.toContain('.board-mail[data-rule="brand"]::before');
		// The card's lift is the design page's hover, kept to a reader who has not asked for less motion.
		expect(BOARD_CSS).toContain(".bf-lane .board-row:hover{transform:translateY(-2px);box-shadow:var(--shadow-1)}");
		expect(BOARD_CSS).toMatch(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*board-row:hover/);
		// A stripe that no longer exists has no print fallback either: a dead `::before` rule is worse
		// than none, because it reads as an ornament the page forgot to draw.
		expect(BOARD_CSS).not.toContain("::before{background:var(--border)}");
	});
});

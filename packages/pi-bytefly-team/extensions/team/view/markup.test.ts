/**
 * The team page's Chrome-free claims: the document the server renders, the stylesheet's own rules,
 * and the client bundle's contracts, carried from the retired browser suites. It imports no boot
 * helper, so it runs in the gate without a browser.
 *
 * Retired suites carried here: `chrome.test.ts` (its 14 document/stylesheet/token cases),
 * `team.test.ts` (the 3 label-map/paper cases), `kind.test.ts` (the 1 face-label case),
 * `lane-heads.test.ts` (the 1 stylesheet case), `tabs.test.ts` (the 1 keys-sheet case) and
 * `agent-age.test.ts` (the 1 spoken-age case).
 */

import { describe, expect, test } from "bun:test";
import { WEB_THEME_TOKENS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { WIDTH_WARNING_TEXT } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { over, ratio } from "../../../../../test/helpers/palette-contrast.ts";
import { renderBoardPage, type PageView } from "./page.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CSS, LANE_PAPER } from "./styles.ts";

/** The repository the document's tests are a board of. */
const REPO = "my-pi-agent";
/** The repository root the header carries as its hover title. */
const ROOT = "/Users/someone/my-pi-agent";
/** The store the footer names before a frame arrives. */
const WHERE = "~/.pi/agent/board/document";

/** The document as the server renders it, for the structure these tests read. */
function pageOf(view: PageView): string {
	return renderBoardPage({ view, base: "", repo: REPO, root: ROOT, where: WHERE });
}

describe("the toolbar", () => {
	test("says the window is too narrow, above the toolbar it speaks for", () => {
		const page = pageOf("works");
		expect(page).toContain(`>${WIDTH_WARNING_TEXT}</div>`);
		expect(page.split('class="bf-app__width-warning"').length - 1).toBe(1);
		expect(page.indexOf('class="bf-app__width-warning"')).toBeLessThan(page.indexOf('class="bf-app__head"'));
	});

	test("carries the page's state as chips, and the app's chrome last", () => {
		const page = pageOf("works");
		expect(page).toContain('<div class="bf-app__facts">');
		expect(page).toContain('<span class="bf-live bf-tone--accent" id="board-status"');
		expect(page).toContain('<span class="bf-live__glyph" aria-hidden="true">◉</span>');
		expect(page).toContain('<span class="bf-live__text">connecting…</span>');
		expect(page).toContain('id="reload-hint"');
		expect(page).toContain(
			'<div class="bf-app__chrome"><button type="button" class="bf-btn bf-btn--icon" id="keys-open"',
		);
		expect(page).not.toContain('aria-live="polite">connecting');
	});

	test("says which of the four states the stream is in, and offers the reload only once it is gone", () => {
		expect(BOARD_CLIENT_JS).toContain("board.liveBind(document, {");
		expect(BOARD_CLIENT_JS).toContain("board.lastFrame");
		expect(BOARD_CLIENT_JS).not.toContain('text = "reconnecting');
		expect(BOARD_CLIENT_JS).toContain("badgeView.paint(state)");
		expect(BOARD_CLIENT_JS).toContain("badgeView.paint(badgeView.state())");
		expect(BOARD_CLIENT_JS).toContain("board.liveStream({");
		expect(BOARD_CLIENT_JS).toContain("token: token,");
		expect(BOARD_CLIENT_JS).toContain('url: pageBase() + "/events",');
	});

	test("names the repository in the toolbar, and the root on its hover", () => {
		const page = pageOf("works");
		expect(page).toContain(
			`<span class="bf-context bf-context--subject" id="board-repo" title="${ROOT}"><bdi>${REPO}</bdi></span>`,
		);
		const odd = renderBoardPage({ view: "works", base: "", repo: "a&b", root: '/tmp/"x"', where: WHERE });
		expect(odd).toContain('title="/tmp/&quot;x&quot;"');
		expect(odd).toContain("<bdi>a&amp;b</bdi>");
		expect(BOARD_CLIENT_JS).toContain('(repo.querySelector("bdi") || repo).textContent = view.repo;');
	});
});

describe("the bar under it", () => {
	test("holds the board's own controls, in the order a reader uses them", () => {
		const page = pageOf("works");
		const bar = page.slice(page.indexOf('<div class="bf-app__ctl board-bar">'));
		for (const id of ['id="board-view-works"', 'id="board-view-mails"', 'id="board-progress"', 'id="board-quick-open"']) {
			expect(bar, id).toContain(id);
		}
		expect(bar.indexOf('id="board-quick-open"')).toBeGreaterThan(bar.indexOf('id="board-progress"'));
	});

	test("keeps the done meter at every width", () => {
		const media = BOARD_CSS.slice(BOARD_CSS.indexOf("@media (max-width:1180px)"));
		expect(media.slice(0, media.indexOf("@media (max-width:860px)"))).not.toContain("board-progress");
		expect(BOARD_CSS).toContain(".board-bar{gap:var(--space-3)}");
	});
});

describe("the footer", () => {
	test("calls a refused card file a file, as the tool does", () => {
		expect(BOARD_CLIENT_JS).toContain('plural(view.skipped.length, "file")');
		expect(BOARD_CLIENT_JS).toContain('" could not be read"');
		expect(BOARD_CLIENT_JS).not.toContain('plural(view.skipped.length, "card")');
	});

	test("names the store before the first frame arrives", () => {
		const page = pageOf("works");
		expect(page).toContain('<footer class="bf-app__foot">');
		expect(page).toContain(`<span class="bf-footer__facts" id="board-where">store ${WHERE}</span>`);
	});
});

describe("the Team tab's label maps", () => {
	test("keys a session's label without inheriting one", () => {
		expect(BOARD_CLIENT_JS).toContain("function labelMap() { return Object.create(null); }");
		for (const map of ["gone", "owners", "seen"]) {
			expect(BOARD_CLIENT_JS).toContain(`var ${map} = labelMap();`);
			expect(BOARD_CLIENT_JS).not.toContain(`var ${map} = {};`);
		}
	});
});

describe("the Team tab's one paper", () => {
	test("names the empty sentence by the class the pane draws, under its heads", () => {
		expect(BOARD_CSS).toContain(".board-queue > .board-team__empty{margin:0}");
		expect(BOARD_CSS).not.toContain(".board-queue > .board-team__none");
	});

	test("draws an ask on the column's own ground, and leaves the tone to the pill", () => {
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*background/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*--paper:/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\[data-tone="[a-z]+"\]\{--paper:/);
		expect(BOARD_CLIENT_JS).toContain('row.setAttribute("data-tone", decisionTone(entry.kind));');
	});
});

describe("the kind on the card face", () => {
	test("is a quiet word, with its breaking marker inside the same label", () => {
		expect(BOARD_CLIENT_JS).toContain('el("span", "bf-row__kind", card.type === undefined ? "" : card.type)');
		expect(BOARD_CLIENT_JS).toContain('el("span", "bf-row__breaking", "breaking")');
		expect(BOARD_CSS).toMatch(/\.bf-row__kind\{[^}]*color:var\(--muted\)/);
		expect(BOARD_CSS).not.toMatch(/\.bf-row__kind\{[^}]*border:/);
		expect(BOARD_CSS).not.toMatch(/\.bf-row__kind\{[^}]*color:var\(--(warn|danger|accent)\)/);
		expect(BOARD_CSS).toMatch(/\.bf-row__breaking\{[^}]*color:var\(--warn\)/);
		expect(BOARD_CSS).toMatch(/\.bf-row__title\{[^}]*-webkit-line-clamp:2/);
	});
});

describe("the lane head on the board page", () => {
	test("stretches the lanes row, so a lane is as tall as the board", () => {
		expect(BOARD_CSS).toContain(".board-lanes{display:flex;flex-wrap:nowrap;gap:var(--space-4);align-items:stretch}");
		expect(BOARD_CSS).toContain(".board-lane .bf-lane__head{position:sticky;top:0");
	});
});

describe("the keys sheet", () => {
	test("groups its keys by the surface they act on, and names the roster's door", () => {
		const page = renderBoardPage({ view: "mails", repo: "my-pi-agent", root: "/r", where: "~/.pi/agent/repos/x/team" });
		expect((page.match(/class="board-keys__group"/g) ?? []).length).toBe(3);
		expect(page).toContain(">works</h3>");
		expect(page).toContain(">mails</h3>");
		expect(page).toContain(">anywhere</h3>");
		expect(page).toContain(
			'<dt><kbd class="bf-kbd">j</kbd> <span class="board-keys__or">/</span> <kbd class="bf-kbd">k</kbd></dt>',
		);
		expect(page).toContain('<dt><kbd class="bf-kbd">w</kbd></dt><dd>Who is here: the roster sheet</dd>');
		const works = page.slice(page.indexOf(">works</h3>"), page.indexOf(">mails</h3>"));
		const anywhere = page.slice(page.indexOf(">anywhere</h3>"));
		expect(works).not.toContain('<kbd class="bf-kbd">/</kbd>');
		expect(anywhere).toContain('<kbd class="bf-kbd">Ctrl/Cmd+K</kbd>');
	});
});

describe("a session's activity word", () => {
	test("builds no spoken age of its own, and marks the groups the ticker speaks", () => {
		expect(BOARD_CLIENT_JS).not.toContain('"working for {age}"');
		expect(BOARD_CLIENT_JS).not.toContain('"quiet for {age}"');
		expect(BOARD_CLIENT_JS).toContain('"working {age}"');
		expect(BOARD_CLIENT_JS).toContain('"quiet {age}"');
		expect(BOARD_CLIENT_JS).toContain("data-at-label");
		expect(BOARD_CLIENT_JS).not.toContain("data-at-spoken");
		expect(BOARD_CLIENT_JS).toContain("function speak(node) {");
	});
});

describe("the page's elevation", () => {
	test("lifts only the dialog through the kit's tokens, never a literal", () => {
		expect(BOARD_CSS).not.toMatch(/\.bf-lane \.board-row\{[^}]*box-shadow:var\(/);
		expect(BOARD_CSS).toMatch(/\.board-dialog__panel\{[^}]*box-shadow:var\(--shadow-2\)/);
		expect(BOARD_CSS).toMatch(/\.bf-lane \.board-row:hover\{transform:translateY\(-2px\);box-shadow:var\(--shadow-1\)\}/);
		for (const shadow of BOARD_CSS.matchAll(/box-shadow:([^;}]+)/g)) {
			if (shadow[1].startsWith("inset ")) continue;
			expect(["none", "var(--shadow-1)", "var(--shadow-2)", "var(--shadow-2)!important"], shadow[1]).toContain(
				shadow[1],
			);
		}
	});
});

describe("the faint tier on a card", () => {
	test("clears AA on every lane's paper, for the tier a card prints", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const [role, token] of Object.entries(LANE_PAPER)) {
				const paper = over(tokens[token] as string, tokens["--surface"] as string);
				for (const tier of ["--muted"] as const) {
					expect(ratio(tokens[tier] as string, paper), `${appearance} ${tier} on the ${role} paper`).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});
});

describe("the agent monogram", () => {
	test("labels a monogram in the text colour, and leaves the lead's inverted", () => {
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
		expect(BOARD_CSS).not.toContain('.board-agent[data-state="working"]');
		expect(BOARD_CSS).not.toMatch(/\.board-agent[^{]*\{[^}]*--paper:var\(--accent-soft\)/);
		const declarations = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const turn = declarations(/^\.board-agent\[data-working="1"\]\{([^}]*)\}/m);
		expect(turn, "the ring an arriving write wears, held for the whole turn").toBe(
			declarations(/^\.bf-lane \.board-row\[data-changed="true"\]\{([^}]*)\}/m),
		);
		expect(turn, "a ring, never a shadow on the card").not.toContain("box-shadow");
		expect(turn, "and never a fill").not.toContain("--paper");
	});

	test("clears AA for the two tiers a presence card prints, on the ground it sits on", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const paper of ["--raised", "--danger-soft"] as const) {
				const ground = over(tokens[paper] as string, tokens["--canvas"] as string);
				for (const tier of ["--text", "--muted"] as const) {
					expect(ratio(tokens[tier] as string, ground), `${appearance} ${tier} on the ${paper} ground`).toBeGreaterThanOrEqual(
						4.5,
					);
				}
			}
		}
	});

	test("wears the brand ink on the card's number, and paints no stripe", () => {
		expect(BOARD_CSS).toContain(
			'.bf-lane .board-row[data-rule="brand"] .bf-row__id{color:var(--lane-role,var(--accent))}',
		);
		expect(BOARD_CSS).not.toContain('.bf-lane .board-row[data-rule="brand"]::before');
		expect(BOARD_CSS).not.toContain('.board-mail[data-rule="brand"]::before');
		expect(BOARD_CSS).toContain(".bf-lane .board-row:hover{transform:translateY(-2px);box-shadow:var(--shadow-1)}");
		expect(BOARD_CSS).toMatch(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*board-row:hover/);
		expect(BOARD_CSS).not.toContain("::before{background:var(--border)}");
	});
});

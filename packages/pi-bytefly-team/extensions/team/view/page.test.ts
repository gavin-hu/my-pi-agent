/**
 * The team page's document: the server-rendered shell, its toolbar, bar, footer, label maps and
 * keys sheet. Chrome-free, because each claim is about the HTML or the client source the page
 * serves rather than a measured box.
 */

import { describe, expect, test } from "bun:test";
import { WIDTH_WARNING_TEXT } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import type { BoardWire } from "../card/view.ts";
import { renderBoardPage } from "./page.ts";
import { BOARD_CLIENT_JS, BOARD_DESK_JS } from "./client.ts";
import { BOARD_KEYS, BOARD_KEY_HINTS } from "./keys.ts";
import { BOARD_KIT_MODULES } from "./kit.ts";
import { BOARD_CSS } from "./styles.ts";

const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";
const WHERE = "~/.pi/agent/board/document";

function pageOf(view: "works" | "mails"): string {
	return renderBoardPage({ view, base: "", repo: REPO, root: ROOT, where: WHERE });
}

describe("the toolbar", () => {
	test("says the window is too narrow, above the toolbar it speaks for", () => {
		const page = pageOf("works");
		expect(page).toContain('<link rel="stylesheet" href="/app.css">');
		expect(page).not.toContain("<style>");
		expect(page).not.toMatch(/\sstyle="/);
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

	test("keeps the Mails desk out of the Works client and imports it lazily", () => {
		expect(BOARD_CLIENT_JS).toContain('import("./desk.js")');
		expect(BOARD_CLIENT_JS).not.toContain("board.renderDesk = function");
		expect(BOARD_DESK_JS).toContain("board.renderDesk = function");
		expect(BOARD_DESK_JS).toContain('import { N } from "./kit/classes.js";');
	});

	test("splices the path shortener under the name the dialog calls", () => {
		expect(BOARD_CLIENT_JS).toContain("function shortenAgainst");
		expect(BOARD_CLIENT_JS).toContain("shortenAgainst(card.planPath, view.home)");
	});

	test("ships no transpiled namespace reference in the board entry, desk, or kit", () => {
		const namespace = /(?:^|[^\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/m;
		expect(BOARD_CLIENT_JS).not.toMatch(namespace);
		expect(BOARD_DESK_JS).not.toMatch(namespace);
		for (const [name, source] of Object.entries(BOARD_KIT_MODULES)) {
			expect(source, name).not.toMatch(namespace);
		}
	});

	test("says which of the four states the stream is in, and offers the reload only once it is gone", () => {
		expect(BOARD_CLIENT_JS).toContain("board.liveBind(document, {");
		expect(BOARD_CLIENT_JS).toContain("board.lastFrame");
		// The hover names the state and the frame age the visible suffix leaves unexplained.
		expect(BOARD_CLIENT_JS).toContain("connected \\u2014 frames arriving");
		expect(BOARD_CLIENT_JS).toContain("connected \\u2014 last frame ");
		expect(BOARD_CLIENT_JS).toContain("offline \\u2014 reload, or run /board again");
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
		// The head names the board's subject and nothing about the session serving it.
		expect(page).not.toContain('id="board-me"');
		const header = page.slice(page.indexOf("<header"), page.indexOf("</header>"));
		expect(header).not.toContain("team-lead");
	});
});

describe("the bar under it", () => {
	test("holds the board's own controls, in the order a reader uses them", () => {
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
		expect(BOARD_CSS).toContain(".board-bar{justify-content:space-between}");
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

	test("writes the tab's key hint beside the facts, and hides it below the shell's floor", () => {
		expect(pageOf("works")).toContain(
			`<span class="board-keys-hint" id="board-keys-hint">${BOARD_KEY_HINTS.works}</span>`,
		);
		expect(pageOf("mails")).toContain(
			`<span class="board-keys-hint" id="board-keys-hint">${BOARD_KEY_HINTS.mails}</span>`,
		);
		// The hint is the short form of the sheet's table: every key it names is a row in that table.
		const table = BOARD_KEYS.flatMap((row) => (typeof row.keys === "string" ? [row.keys] : row.keys));
		for (const hint of Object.values(BOARD_KEY_HINTS)) {
			for (const segment of hint.split(" · ")) {
				const keys = segment.split(" ")[0] ?? "";
				for (const one of keys === "/" ? [keys] : keys.split("/")) expect(table, one).toContain(one);
			}
		}
		// The client carries both strings and swaps the hint with the tab.
		expect(BOARD_CLIENT_JS).toContain(JSON.stringify(BOARD_KEY_HINTS.works));
		expect(BOARD_CLIENT_JS).toContain(JSON.stringify(BOARD_KEY_HINTS.mails));
		expect(BOARD_CLIENT_JS).toContain('getElementById("board-keys-hint")');
		const narrow = BOARD_CSS.slice(BOARD_CSS.indexOf("@media (max-width:860px)"));
		expect(narrow).toContain(".board-keys-hint{display:none}");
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

describe("the Team tab's captions", () => {
	test("names the band's column from the one caption rule, and the roster's section as a dialog heading", () => {
		expect(BOARD_CLIENT_JS).toContain(
			'slot.appendChild(board.captionOf(mine ? "Needs you" : "Waiting", total, "ask", decisions.length + human.length));',
		);
		expect(BOARD_CLIENT_JS).toContain('var head = el("h3", N.dialogHeading);');
		expect(BOARD_CLIENT_JS).toContain('head.appendChild(el("span", N.dialogCount, " \\u00b7 " + agents.length));');
		expect(BOARD_CLIENT_JS).toContain('head.setAttribute("aria-label", "agents, " + plural(agents.length, "agent"));');
		expect(BOARD_CLIENT_JS).toContain('var head = el("h2", "bf-section__cap");');
		expect(BOARD_CLIENT_JS).toContain("board.headDot(head);");
		expect(BOARD_CLIENT_JS).toContain('var dot = el("span", "bf-lane__dot", "\\u25a0");');
		expect(BOARD_CLIENT_JS).toContain(
			'head.setAttribute("aria-label", text + ", " + (filtered ? count + " of " + plural(total, noun) : plural(count, noun)));',
		);
	});
});

describe("the initial snapshot island", () => {
	test("is omitted when the page has no snapshot", () => {
		expect(pageOf("works")).not.toContain('id="board-data"');
	});

	test("is a JSON data block whose markup characters are escaped", () => {
		const snapshot = { sig: "s1", repo: "</script><img src=x>", lanes: [] } as unknown as BoardWire;
		const page = renderBoardPage({ view: "works", repo: REPO, root: ROOT, where: WHERE }, snapshot);
		expect(page).toContain('<script type="module" src="/app.js"></script>');
		expect(page).toContain('<script type="application/json" id="board-data">');
		expect(page).toContain("\\u003c/script>\\u003cimg src=x>");
		expect(page).not.toContain("</script><img src=x>");
		expect(page.indexOf('id="board-data"')).toBeLessThan(page.indexOf("/app.js"));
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

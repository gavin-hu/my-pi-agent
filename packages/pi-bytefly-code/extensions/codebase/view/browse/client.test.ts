/**
 * The browser script served beside the page: what each module says, and the route that
 * serves one of them.
 */

import { describe, expect, test } from "bun:test";
import { CODEBASE_KIT_MODULES } from "../kit.ts";
import { browseClientJs, landingScript } from "./client.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { liveClientJs } from "./live-client.ts";
import { paletteClientJs } from "./palette.ts";
import { treeClientJs } from "./tree.ts";
import { handleRequest } from "../../transport/browse/router.ts";
import { BROWSE } from "../../shell/views.ts";

const CLIENT_JS = browseClientJs();
const LIVE_CLIENT_JS = liveClientJs();
const PALETTE_CLIENT_JS = paletteClientJs();
const TREE_CLIENT_JS = treeClientJs();

describe("browser script", () => {
	test("ships two scripts that parse, as a module entry and its live fragment", () => {
		expect(() => new Function(CLIENT_JS.replace(/^import .*$/gm, ""))).not.toThrow();
		expect(() => new Function(LIVE_CLIENT_JS)).not.toThrow();
	});

	test("fills every source token before serving the scripts", () => {
		const token = /__[A-Z][A-Z0-9_]*__/;
		for (const source of [CLIENT_JS, LIVE_CLIENT_JS, TREE_CLIENT_JS, PALETTE_CLIENT_JS]) {
			expect(source).not.toMatch(token);
		}
		expect(landingScript({ browse: "/code/browse" }, "/code")).not.toMatch(token);
	});

	test("imports only same-origin kit modules", () => {
		expect(CLIENT_JS).toMatch(/^import \{ pageBase \} from "\.\/kit\/base\.js";/m);
		expect(CLIENT_JS).toContain('from "./kit/runtime.js"');
		expect(CLIENT_JS).toContain('from "./kit/code.js"');
		expect(CLIENT_JS).toContain('from "./kit/side.js"');
		expect(CLIENT_JS).toContain('from "./kit/text.js"');
		expect(CLIENT_JS).not.toContain('from "/kit/');
	});

	test("ships no transpiled namespace reference in the entry or kit", () => {
		const namespace = /(?:^|[^\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/m;
		expect(CLIENT_JS).not.toMatch(namespace);
		for (const [name, source] of Object.entries(CODEBASE_KIT_MODULES)) {
			expect(source, name).not.toMatch(namespace);
		}
	});

	test("builds every request URL from the base the page was served under", () => {
		// The bundle cannot assume it owns the origin: the board and a plan review answer on
		// the same server, and this page sits under `/code`. Each route literal names
		// `pageBase()`, which reads `<html data-base>`; a bare "/api/…" would reach the other
		// page's root once the prefix moves.
		expect(CLIENT_JS).toContain('fetch(pageBase() + "/api/tree?path="');
		expect(CLIENT_JS).toContain('fetch(pageBase() + "/api/files?q="');
		expect(CLIENT_JS).toContain('getJson(pageBase() + "/api/path-rev?path="');
		expect(CLIENT_JS).toContain('url: pageBase() + "/events"');
		expect(CLIENT_JS).toContain('window.location.assign(pageBase() + "/view/"');
	});

	test("assembles the client from its fragments", () => {
		expect(() => new Function(TREE_CLIENT_JS)).not.toThrow();
		expect(() => new Function(PALETTE_CLIENT_JS)).not.toThrow();
		expect(CLIENT_JS).toContain(TREE_CLIENT_JS);
		expect(CLIENT_JS).toContain(PALETTE_CLIENT_JS);
	});

	test("leaves no dead raw-toggle key beside the `r` that switches to Review", () => {
		expect(CLIENT_JS).not.toContain("toggleRaw");
		expect(CLIENT_JS).not.toContain("Toggle rendered and raw");
	});

	test("records the view it is on load, so a key switch is remembered like a click", () => {
		// The landing re-opens the view a tab read last; the click handler alone missed every switch
		// made with `r` or `b` (#1640).
		expect(CLIENT_JS).toContain('store.set("codebase-view", "browse")');
	});

	test("fetches nothing from another origin", () => {
		const source = CLIENT_JS.replaceAll("http://www.w3.org/2000/svg", "");
		expect(source).not.toContain("http");
		expect(source).not.toContain("//cdn");
	});

	test("paints live status as text, never as markup", () => {
		expect(LIVE_CLIENT_JS).not.toContain("innerHTML");
		expect(LIVE_CLIENT_JS).not.toContain("insertAdjacentHTML");
		expect(LIVE_CLIENT_JS).not.toContain("outerHTML");
		expect(LIVE_CLIENT_JS).toContain("textContent");
	});

	test("closes the card head's menu from any of its three doors", () => {
		// The disclosure opens itself; what a menu owes is its exits — choosing an item, Escape, and
		// a click elsewhere — and the first two hand focus back to the trigger, which is where a
		// reader's hand already is. The items keep their ids and attributes, so folding the row
		// moved them and rebound nothing.
		expect(CLIENT_JS).toContain('getElementById("file-menu")');
		expect(CLIENT_JS).toContain("function closeMenu(refocus)");
		expect(CLIENT_JS).toContain('target.closest(".bf-menu__list")');
		expect(CLIENT_JS).toContain("!menu.contains(event.target)");
		expect(CLIENT_JS).toContain('event.key !== "Escape"');
		expect(CLIENT_JS).toContain("menuTrigger.focus()");
	});

	test("keeps the last code reference on the diff crossing after the menu collapses the selection", () => {
		// Opening the file menu collapses the browser selection, so a crossing gated on the live
		// selection dropped the line; it reads the reference the copy action already stores.
		expect(CLIENT_JS).toContain("var at = reference ? reference.start : 0;");
		expect(CLIENT_JS).not.toContain("live && reference");
	});

	test("leaves the shortcut sheet's Esc to the shared dialog runtime", () => {
		// The kit's capture listener closes the sheet; a second copy in the page
		// keymap is the drift this shared runtime exists to prevent.
		expect(CLIENT_JS).not.toContain("window.bfKeys.close()");
	});

	test("mounts a live change mark in the row's name cell, not on the row", () => {
		// A tree row is a two-column grid, so a mark appended to the anchor drops onto a second line;
		// it rides the text cell beside the name, as the server draws it.
		expect(LIVE_CLIENT_JS).toContain('row.querySelector(inTree ? ".cb-rail-row__text" : ".bf-table__name")');
	});

	test("names the live state instead of counting it", () => {
		// The chip is a state, not a stopwatch: no label carries an elapsed time, and
		// nothing repaints it between frames. Staleness is one timeout armed per
		// frame, and the fragment's one interval checks the identity of the path this
		// page drew — it never paints the chip. The words themselves are the kit's one table.
		expect(LIVE_CLIENT_JS).toContain("liveBind(document, {");
		expect(LIVE_CLIENT_JS).toContain("liveBadge.paint(state)");
		expect(LIVE_CLIENT_JS).toContain('paintLive(liveChip, "warn", "stale", STALE_TITLE)');
		expect(LIVE_CLIENT_JS).not.toMatch(/setInterval\([^)]*paint/);
	});

	test("asks the server about the one path it drew before offering a reload", () => {
		// Every page carries what it drew — the file it rendered or the folder it listed — and
		// a difference is the only thing that reveals the control; the control is what fixes
		// the page.
		expect(LIVE_CLIENT_JS).toContain('getAttribute("data-path")');
		expect(LIVE_CLIENT_JS).toContain('getAttribute("data-rev")');
		expect(LIVE_CLIENT_JS).toContain("/api/path-rev?path=");
		expect(LIVE_CLIENT_JS).not.toContain('addEventListener("click"');
		expect(LIVE_CLIENT_JS).toContain("liveBadge.stale()");
	});

	test("serves the client as a revalidated script before paint", async () => {
		const root = "/srv/aurora";
		const script = await handleRequest({ root, base: "", config: DEFAULT_CONFIG }, "GET", BROWSE.client, {});
		expect(script.status).toBe(200);
		expect(script.headers["Content-Type"]).toContain("text/javascript");
		expect(script.headers["Cache-Control"]).toBe("no-cache");
		expect(script.headers["ETag"]).toMatch(/^W\/"/);
		expect(script.body).toBe(CLIENT_JS);
	});
});

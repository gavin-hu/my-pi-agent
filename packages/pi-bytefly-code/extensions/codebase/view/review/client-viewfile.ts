/**
 * The whole-file mode's place: the line the mode was opened at, and each diff head's link kept
 * where the reader stands.
 *
 * Two jobs, one subject. The **line** is the address's: `?line=` names the row the mode was opened
 * on, so the fragment marks it and brings it into view once, before the reader scrolls anywhere.
 * The **link** is the diff's: the server draws each head at a file's first changed row, and this is
 * the one writer that moves it to the line the reader is actually reading. `syncViewFile` is called
 * from `writePlace` — the one tail every cursor change already runs — and reads the cursor through
 * the deps interface rather than holding a second copy of it.
 *
 * The seed is read once, on the first pass, because the attribute it was read from is the one being
 * rewritten: a link that went back to its seed on every key move would forget the line the address
 * named.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import {
	type Anchor,
	type Cursor,
	type ReviewDocument,
	type ReviewWindow,
	sections as sectionsImpl,
} from "./client-state.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const sections = sectionsImpl;

export interface ViewFileDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	cursor: Cursor | null;
	viewFileSeeds: Record<string, string>;
	cursorAnchor(): Anchor | null;
}

/**
 * The row the whole-file mode was asked for: marked, and brought into view.
 *
 * The server draws the panel and knows the side's line count; the address knows the line. This is
 * where the two meet, and it runs once — a reader who scrolls afterwards is not dragged back.
 */
export function landWholeLine(deps: ViewFileDeps): void {
	if (!deps.doc || !deps.win) return;
	const panel = deps.doc.querySelector("pre.bf-code--numbered");
	if (!panel) return;
	const asked = Number(new URL(deps.win.location.href).searchParams.get("line") || "");
	if (!asked) return;
	const row = panel.querySelectorAll(".bf-code__line")[asked - 1];
	if (!row) return;
	row.setAttribute("data-at", "true");
	row.scrollIntoView({ block: "center" });
}

/**
 * Point each head's link at the reader's line, or back at the file's first changed one.
 *
 * A cursor in one file is not the other files' business: a section the cursor is not in keeps the
 * href the server drew, which is where that file's whole view belongs.
 */
export function syncViewFile(deps: ViewFileDeps): void {
	sections(deps.doc).forEach(function (section) {
		const link = section.querySelector(".rv-file__acts a[href*='whole=1']");
		if (!link) return;
		const path = section.getAttribute("data-path") ?? "";
		if (!Object.prototype.hasOwnProperty.call(deps.viewFileSeeds, path)) {
			deps.viewFileSeeds[path] = link.getAttribute("href") || "";
		}
		const seed = deps.viewFileSeeds[path] ?? "";
		const at = deps.cursor && deps.cursor.path === path ? deps.cursorAnchor() : null;
		let want = seed;
		if (at) {
			try {
				const url = new URL(seed, deps.win.location.href);
				url.searchParams.set("line", String(at.line));
				want = url.pathname + url.search;
			} catch (error) {
				want = seed;
			}
		}
		if (link.getAttribute("href") !== want) link.setAttribute("href", want);
	});
}

export const REVIEW_VIEWFILE_JS = [landWholeLine, syncViewFile].map(pageSource).join("\n\n");

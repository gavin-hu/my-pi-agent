/**
 * The first-party browser script, served as `/app.js`.
 *
 * It is intentionally tiny and dependency-free: it only progressively enhances
 * what the server already rendered. The sidebar (its fold control, the lazy tree,
 * the keyboard) is `tree.ts` and the quick-open palette is `palette.ts`; both are
 * fragments of this same IIFE, interpolated below. What stays here is the shell:
 * sorting, wrapping, copying, the reading progress, and the page's keymap.
 * Navigation works without any of it.
 *
 * Kept as a string constant so the extension is a single self-contained module
 * and `bun build --no-bundle` needs no separate asset.
 */

import { bundle, type Fragment } from "@gavin-hu/pi-bytefly/lib/surface/page/bundle.ts";
import { CLIENT_BASE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client/base.ts";
import { CLIENT_RUNTIME_JS, RUNTIME_PROVIDES } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";
import { keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { SIDE_FOLD_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/side.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { PATH_REF_JS, PLURAL_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { CODE_WRAP_JS } from "../wrap.ts";
import { keysClientJs } from "../../shell/keys.ts";
import { REVIEW, switchHref, VIEW_STORE_KEY } from "../../shell/views.ts";
import { LIVE_CLIENT_JS } from "./live-client.ts";
import { PALETTE_CLIENT_JS } from "./palette.ts";
import { TREE_CLIENT_JS } from "./tree.ts";

/**
 * The page's fragments: its own body, and the kit pieces spliced into that closure.
 *
 * The shell's body is one closure — the table's rows, the store, and the keymap are read by
 * every fragment below it — so the kit's pieces are spliced inside it rather than beside it,
 * and `into` is what says so.
 */
export function browseFragments(): Fragment[] {
	return [
		{ name: "base", provides: ["pageBase"], source: CLIENT_BASE_JS, into: { host: "browse", at: "__CLIENT_BASE__" } },
		{
			name: "runtime",
			provides: RUNTIME_PROVIDES,
			source: CLIENT_RUNTIME_JS,
			into: { host: "browse", at: "__CLIENT_RUNTIME__" },
		},
		{
			name: "codeWrap",
			provides: ["codeWrap"],
			source: CODE_WRAP_JS,
			into: { host: "browse", at: "__CODE_WRAP__" },
		},
		{
			name: "syncSide",
			provides: ["syncSide"],
			source: SIDE_FOLD_JS,
			into: { host: "browse", at: "__SIDE_FOLD__" },
		},
		{ name: "plural", provides: ["plural"], source: PLURAL_JS, into: { host: "browse", at: "__PLURAL__" } },
		{ name: "pathRef", provides: ["pathRef"], source: PATH_REF_JS, into: { host: "browse", at: "__PATH_REF__" } },
		{ name: "theme", provides: [], source: THEME_TOGGLE_JS, into: { host: "browse", at: "__THEME_TOGGLE__" } },
		{
			name: "keysDialog",
			provides: [],
			source: keysDialogScript("keys-open"),
			into: { host: "browse", at: "__KEYS_DIALOG__" },
		},
		{
			name: "browse",
			provides: [],
			needs: ["pageBase", "codeWrap", "pathRef", "plural", "syncSide", ...RUNTIME_PROVIDES],
			source: browseSource,
		},
	];
}

const browseSource = `(function () {
	"use strict";
	/* Spliced at the outermost scope: every fragment below builds its URLs from it. */
__CLIENT_BASE__
	/* The kit's browser runtime, which the live chip's painter comes from. */
__CLIENT_RUNTIME__
	/* The wrap control both drawings bind, and the two spellings lib already owns. */
__CODE_WRAP__
__SIDE_FOLD__
__PATH_REF__
__PLURAL__
	var rows = Array.prototype.slice.call(document.querySelectorAll("table.bf-table tbody tr"));
${TREE_CLIENT_JS}
	Array.prototype.forEach.call(document.querySelectorAll("img.bf-table__thumb"), function (img) {
		img.addEventListener("error", function () {
			img.hidden = true;
			var fallback = img.parentElement && img.parentElement.querySelector(".browse-cat");
			if (fallback) fallback.hidden = false;
		});
	});

	var store = {
		get: function (key) {
			try { return window.localStorage.getItem(key); } catch (error) { return null; }
		},
		set: function (key, value) {
			try { window.localStorage.setItem(key, value); } catch (error) { /* private mode */ }
		}
	};

	// The view this page is: the landing re-opens whatever a tab read last, and this is written here rather
	// than by the switch's click handler, so a key switch records the same choice (#1640).
	store.set(${JSON.stringify(VIEW_STORE_KEY)}, "browse");

	// Shared theme toggle; the element contract is #theme-toggle / .theme-glyph.
	__THEME_TOGGLE__

	var sortButtons = Array.prototype.slice.call(document.querySelectorAll("table.bf-table th .bf-sort"));

	function setSort(key, direction, remember) {
		sortButtons.forEach(function (button) {
			var th = button.closest("th");
			if (!th) return;
			if (button.getAttribute("data-sort") === key) th.setAttribute("aria-sort", direction);
			else th.removeAttribute("aria-sort");
		});
		rows.sort(function (a, b) {
			var dirA = a.getAttribute("data-dir") === "1" ? 0 : 1;
			var dirB = b.getAttribute("data-dir") === "1" ? 0 : 1;
			if (dirA !== dirB) return dirA - dirB;
			var result;
			if (key === "size" || key === "mtime") {
				result = Number(a.getAttribute("data-" + key)) - Number(b.getAttribute("data-" + key));
			} else {
				result = (a.getAttribute("data-name") || "")
					.toLowerCase()
					.localeCompare((b.getAttribute("data-name") || "").toLowerCase());
			}
			if (result === 0) result = (a.getAttribute("data-name") || "").localeCompare(b.getAttribute("data-name") || "");
			return direction === "descending" ? -result : result;
		});
		var tbody = rows.length > 0 ? rows[0].parentElement : null;
		if (tbody) rows.forEach(function (row) { tbody.appendChild(row); });
		if (remember) store.set("browse-sort", key + ":" + direction);
	}

	if (sortButtons.length > 0) {
		var savedSort = store.get("browse-sort");
		var savedParts = savedSort ? savedSort.split(":") : [];
		if (savedParts.length === 2) setSort(savedParts[0], savedParts[1] === "descending" ? "descending" : "ascending", false);
		sortButtons.forEach(function (button) {
			button.addEventListener("click", function () {
				var th = button.closest("th");
				var direction = th && th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
				setSort(button.getAttribute("data-sort") || "name", direction, true);
			});
		});
	}

	var wrapToggle = document.getElementById("wrap-toggle");
	codeWrap({
		button: wrapToggle,
		panels: document.querySelectorAll("pre.bf-code"),
		store: store,
		key: "browse-wrap",
	});

	function copyText(value) {
		if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(value);
		return new Promise(function (resolve, reject) {
			var area = document.createElement("textarea");
			area.value = value;
			area.setAttribute("readonly", "");
			area.style.position = "fixed";
			area.style.opacity = "0";
			document.body.appendChild(area);
			area.select();
			try { document.execCommand("copy"); resolve(); }
			catch (error) { reject(error); }
			finally { document.body.removeChild(area); }
		});
	}

	function flash(button, label, message) {
		var original = button.textContent;
		button.textContent = label;
		var status = document.getElementById("copy-status");
		if (status) status.textContent = message;
		window.setTimeout(function () { button.textContent = original; }, 1200);
	}

	Array.prototype.forEach.call(document.querySelectorAll("[data-copy]"), function (button) {
		button.addEventListener("click", function () {
			var source;
			if (button.getAttribute("data-copy") === "path") {
				source = Promise.resolve(button.getAttribute("data-value") || "");
			} else {
				source = fetch(button.getAttribute("data-href") || "").then(function (response) {
					if (!response.ok) throw new Error("copy failed");
					return response.text();
				});
			}
			source
				.then(function (text) { return copyText(text); })
				.then(function () { flash(button, "copied", "Copied to clipboard"); })
				.catch(function () { flash(button, "failed", "Copy failed"); });
		});
	});

	// The card head's menu: a closed disclosure opens and closes itself, so what this adds is the
	// three ways a menu is expected to go away. Choosing an item closes it and hands focus back to
	// the trigger, because the trigger is where a reader's hand already is; Escape does the same;
	// a click elsewhere closes it and leaves focus where the reader put it.
	var menu = document.getElementById("file-menu");
	if (menu) {
		var menuTrigger = menu.querySelector("summary");
		function closeMenu(refocus) {
			if (!menu.open) return;
			menu.open = false;
			if (refocus && menuTrigger) menuTrigger.focus();
		}
		menu.addEventListener("click", function (event) {
			var target = event.target;
			if (!target || !target.closest) return;
			if (target.closest("summary")) return;
			if (target.closest(".browse-menu__list")) closeMenu(true);
		});
		document.addEventListener("click", function (event) {
			if (menu.open && !menu.contains(event.target)) closeMenu(false);
		});
		document.addEventListener("keydown", function (event) {
			if (event.key !== "Escape" || !menu.open) return;
			event.preventDefault();
			closeMenu(true);
		});
	}

${PALETTE_CLIENT_JS}

	// A code reference: the file's path and the lines the reader selected. A click on
	// the button collapses the selection before its click handler runs, so a new
	// selection replaces the stored one and a collapse leaves it alone.
	var reference = null;

	function lineNode(node) {
		var element = node && node.nodeType === 3 ? node.parentElement : node;
		return element && element.closest ? element.closest(".bf-code__line") : null;
	}

	function referenceText() {
		if (!reference || !reference.path) return "";
		return pathRef(reference.path, reference.start, reference.end);
	}

	function captureReference() {
		var button = document.getElementById("copy-reference");
		if (!button) return;
		var selection = window.getSelection && window.getSelection();
		if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
		var range = selection.getRangeAt(0);
		var from = lineNode(range.startContainer);
		var to = lineNode(range.endContainer);
		if (!from || !to) return;
		var pre = from.closest("pre[data-path]");
		if (!pre || pre !== to.closest("pre[data-path]")) return;
		var lines = Array.prototype.slice.call(pre.querySelectorAll(".bf-code__line"));
		var first = lines.indexOf(from);
		var last = lines.indexOf(to);
		if (first < 0 || last < 0) return;
		reference = {
			path: pre.getAttribute("data-path") || "",
			start: Math.min(first, last) + 1,
			end: Math.max(first, last) + 1
		};
		button.disabled = false;
		button.title = "Copy " + referenceText();
	}

	function copyReference() {
		var text = referenceText();
		var button = document.getElementById("copy-reference");
		if (!text) {
			var status = document.getElementById("copy-status");
			if (status) status.textContent = "Select lines in the code to copy a reference.";
			return;
		}
		copyText(text)
			.then(function () { if (button) flash(button, "copied", "Copied " + text); })
			.catch(function () { if (button) flash(button, "failed", "Copy failed"); });
	}

	if (document.getElementById("copy-reference")) {
		document.getElementById("copy-reference").addEventListener("click", copyReference);
		document.addEventListener("mouseup", captureReference);
		document.addEventListener("keyup", captureReference);
	}

	// The crossing to the diff opens the line the reader is on: the link is the server's and the
	// selection is the browser's, so the two are joined here rather than left for a page that cannot
	// see a cursor. A line the diff does not draw falls back to the file's first row there (#1640).
	function syncDiffLink() {
		var link = document.getElementById("view-diff");
		if (!link) return;
		var base = link.getAttribute("data-href");
		if (!base) {
			base = link.getAttribute("href") || "";
			link.setAttribute("data-href", base);
		}
		var selection = window.getSelection && window.getSelection();
		var live = selection && !selection.isCollapsed && selection.rangeCount > 0;
		var at = live && reference ? reference.start : 0;
		try {
			var url = new URL(base, location.href);
			if (at > 0) url.searchParams.set("line", String(at));
			else url.searchParams.delete("line");
			link.setAttribute("href", url.pathname + url.search);
		} catch (error) { /* a link left as the server wrote it still opens the file */ }
	}

	if (document.getElementById("view-diff")) {
		document.addEventListener("mouseup", syncDiffLink);
		document.addEventListener("keyup", syncDiffLink);
	}

	// Keyboard: the shared shortcut sheet and the per-page actions the server rendered.
	__KEYS_DIALOG__

	function toggleRaw() {
		var next = document.querySelector(".browse-head-actions .bf-tabs .bf-tabs__item:not([aria-current])");
		if (next) window.location.assign(next.getAttribute("href") || next.href);
	}

		// The map, and where the switch leads: the one vocabulary this handler reads.
		${keysClientJs("browse")}
		var REVIEW_HREF = ${JSON.stringify(switchHref(REVIEW))};

		document.addEventListener("keydown", function (event) {
			if (window.bfPalette && window.bfPalette.isOpen()) {
				if (event.key === "Escape") {
					event.preventDefault();
					window.bfPalette.close();
				}
				return;
			}
			if (window.bfKeys.isOpen()) return;
			var target = event.target;
			var editable = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
			if (editable) return;
			var action = pageKeyAction(event);
			if (action === "quick-open") {
				event.preventDefault();
				window.bfPalette.open();
			} else if (action === "sheet") {
				event.preventDefault();
				window.bfKeys.toggle();
			} else if (action === "wrap" && wrapToggle) {
				event.preventDefault();
				wrapToggle.click();
			} else if (action === "copy-ref" && document.getElementById("copy-reference")) {
				event.preventDefault();
				copyReference();
			} else if (action === "fold-all" && document.getElementById("fold-all")) {
				event.preventDefault();
				document.getElementById("fold-all").click();
			} else if (action === "view-review") {
				event.preventDefault();
				window.location.assign(REVIEW_HREF);
			} else if (action === "reload") {
				event.preventDefault();
				window.location.reload();
			}
		});

${LIVE_CLIENT_JS}})();
`;

/** The script the page serves. */
export const CLIENT_JS = bundle(browseFragments());

/**
 * Where the landing decision lives, and why it is a file rather than a tag.
 *
 * Every served page carries `script-src 'self'`, so an inline script never runs: the frame cannot
 * decide a view with a `<script>` it wrote itself, however early it puts it. A same-origin file may
 * be loaded without `defer`, which blocks the parser at that point — before the document is painted,
 * which is the whole requirement.
 */
export const LANDING_JS = `(function () {
	try {
		var hrefs = __HREFS__;
		var landing = __LANDING__;
		document.addEventListener("click", function (event) {
			var link = event.target && event.target.closest ? event.target.closest("#cb-view a[data-value]") : null;
			if (link) localStorage.setItem(${JSON.stringify(VIEW_STORE_KEY)}, link.getAttribute("data-value"));
		});
		var pick = localStorage.getItem(${JSON.stringify(VIEW_STORE_KEY)});
		var at = location.pathname;
		while (at.length > 1 && at.charAt(at.length - 1) === "/") at = at.slice(0, -1);
		if (!pick || !hrefs[pick] || at !== landing || hrefs[pick] === at) return;
		location.replace(hrefs[pick]);
	} catch (err) {
		/* A browser that forbids storage still reads the page it asked for. */
	}
})();`;

/** The landing script with this page's two facts written into it. */
export function landingScript(hrefs: Readonly<Record<string, string>>, landing: string): string {
	return LANDING_JS.replace("__HREFS__", JSON.stringify(hrefs)).replace("__LANDING__", JSON.stringify(landing));
}

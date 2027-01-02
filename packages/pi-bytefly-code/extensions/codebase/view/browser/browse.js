import { pageBase } from "./kit/base.js";
import { getJson, liveBind, paintLive, liveStream } from "./kit/runtime.js";
import { codeWrap } from "./kit/code.js";
import { keyAction } from "./kit/keys.js";
import { syncSide } from "./kit/side.js";
import { pathRef, plural } from "./kit/text.js";

var rows = Array.prototype.slice.call(document.querySelectorAll("table.bf-table tbody tr"));
__TREE__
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
	store.set(__VIEW_STORE__, "browse");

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
			if (target.closest(".bf-menu__list")) closeMenu(true);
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

__PALETTE__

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
	// see a cursor. The stored reference outlives the selection because opening the file menu
	// collapses it, and the copy and the crossing read the same reference. A line the diff does not
	// draw falls back to the file's first row there (#1640).
	function syncDiffLink() {
		var link = document.getElementById("view-diff");
		if (!link) return;
		var base = link.getAttribute("data-href");
		if (!base) {
			base = link.getAttribute("href") || "";
			link.setAttribute("data-href", base);
		}
		var at = reference ? reference.start : 0;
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

		// The map, and where the switch leads: the one vocabulary this handler reads.
		__KEYS_CLIENT__
		var REVIEW_HREF = __REVIEW_HREF__;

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
			var action = keyAction(PAGE_KEYS, event);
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

__LIVE__

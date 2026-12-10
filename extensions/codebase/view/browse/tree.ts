/**
 * The browse page's sidebar: the fold control, the lazy tree, and the tree's keyboard model.
 *
 * It is a fragment of the same IIFE `client.ts` ships (`TREE_CLIENT_JS` is
 * interpolated into `CLIENT_JS`), kept in its own module because the sidebar is
 * one concern with its own state: each folder's `data-open` intent, and the one
 * row the keyboard is on.
 */

import { SIDEBAR_COLLAPSE_MAX } from "../../../../lib/surface/web/shell.ts";

export const TREE_CLIENT_JS = `	var tree = document.querySelector("nav.bf-tree");
	var foldAllButton = document.getElementById("fold-all");

	// A row is the shell's cb-rail-row: one anchor, four cells. The fold button is its sibling in the
	// list item, because a row is one link and a button inside a link is not a row any browser will
	// activate predictably.
	function rowOf(node) {
		var row = node && node.closest ? node.closest(".cb-rail-row") : null;
		return row && tree && tree.contains(row) ? row : null;
	}

	function rowFor(li) {
		return li ? li.querySelector(":scope > .cb-rail-row") : null;
	}

	function rowLink(row) {
		return row && row.tagName === "A" ? row : null;
	}

	var SVG_NS = "http://www.w3.org/2000/svg";

	function svgIcon(entry) {
		var svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("class", "browse-cat " + (entry.colorClass || ""));
		svg.setAttribute("aria-hidden", "true");
		svg.setAttribute("title", entry.label || "");
		var use = document.createElementNS(SVG_NS, "use");
		use.setAttribute("href", entry.iconHref);
		svg.appendChild(use);
		return svg;
	}

	// The row the server draws, drawn again: one anchor, a mark, a name. The twisty is the list item's
	// child beside it, and the folder's state is the anchor's aria-expanded — the same fact the server
	// writes, so a lazy load and a first paint are the same row.
	function buildNode(entry) {
		var li = document.createElement("li");
		var twisty = document.createElement(entry.isDir ? "button" : "span");
		twisty.className = "bf-tree__tw";
		var row = document.createElement("a");
		row.className = "cb-rail-row";
		if (!entry.broken) row.href = entry.href;
		row.tabIndex = -1;
		row.setAttribute("data-path", entry.path || "");
		row.setAttribute("data-kind", entry.isDir ? "dir" : "file");
		var mark = document.createElement("span");
		mark.className = "cb-rail-row__mark";
		mark.setAttribute("aria-hidden", "true");
		mark.appendChild(svgIcon(entry));
		row.appendChild(mark);
		var text = document.createElement("span");
		text.className = "cb-rail-row__text";
		var name = document.createElement("span");
		name.className = "cb-rail-row__name";
		name.textContent = entry.isDir ? entry.name + "/" : entry.name;
		text.appendChild(name);
		row.appendChild(text);
		if (entry.isDir) {
			li.dataset.open = "false";
			twisty.classList.add("bf-tree__tw--toggle");
			twisty.type = "button";
			twisty.tabIndex = -1;
			twisty.setAttribute("aria-hidden", "true");
			twisty.textContent = "\\u25B8";
			row.setAttribute("aria-expanded", "false");
		} else if (entry.broken) {
			twisty.className = "bf-tree__tw bf-tree__tw--spacer";
			twisty.setAttribute("aria-hidden", "true");
			name.className = "cb-rail-row__name browse-broken";
			name.title = "broken symbolic link";
			var note = document.createElement("span");
			note.className = "browse-link-mark";
			note.textContent = "\\u21A9";
			text.appendChild(note);
		} else {
			twisty.className = "bf-tree__tw bf-tree__tw--spacer";
			twisty.setAttribute("aria-hidden", "true");
		}
		li.appendChild(twisty);
		li.appendChild(row);
		return li;
	}

	function repaint() {
		if (tree) Array.prototype.forEach.call(tree.querySelectorAll("li[data-open]"), paint);
	}

	// Visibility is derived from the intent in data-open, and from nothing else.
	function isOpen(li) {
		return li.dataset.open === "true";
	}

	function paint(li) {
		var row = rowFor(li);
		// The twisty is the list item's child, beside the row: a row is one link and the fold button
		// cannot live inside it.
		var twisty = li ? li.querySelector(":scope > .bf-tree__tw") : null;
		if (!twisty || twisty.tagName !== "BUTTON") return;
		var open = isOpen(li);
		// A pending load owns the glyph until it lands or fails.
		if (!li.dataset.loading && !li.dataset.error) twisty.textContent = open ? "\\u25BE" : "\\u25B8";
		var link = rowLink(row);
		if (link) link.setAttribute("aria-expanded", open ? "true" : "false");
		var list = li.querySelector(":scope > ul");
		if (list) list.hidden = !open;
	}

	function setOpen(li, open) {
		li.dataset.open = open ? "true" : "false";
		paint(li);
	}

	// Every dir with rendered children: what the fold-all control acts on.
	function foldableDirs() {
		var dirs = [];
		if (!tree) return dirs;
		Array.prototype.forEach.call(tree.querySelectorAll("li"), function (li) {
			if (li.querySelector(":scope > ul")) dirs.push(li);
		});
		return dirs;
	}

	function syncFoldButton() {
		if (!foldAllButton) return;
		var dirs = foldableDirs();
		var open = 0;
		dirs.forEach(function (li) {
			if (li.dataset.open === "true") open++;
		});
		foldAllButton.hidden = dirs.length === 0;
		foldAllButton.textContent = open > 0 ? "fold all" : "expand all";
	}

	function setAll(open) {
		foldableDirs().forEach(function (li) {
			setOpen(li, open);
		});
		syncFoldButton();
	}

	function loadChildren(li, twisty, path) {
		var link = rowLink(rowFor(li));
		var name = link ? link.textContent.slice(0, -1) : path;
		li.dataset.loading = "true";
		twisty.textContent = "\\u2026";
		if (link) link.setAttribute("aria-busy", "true");
		fetch(pageBase() + "/api/tree?path=" + encodeURIComponent(path))
			.then(function (response) {
				if (!response.ok) throw new Error("load failed");
				return response.json();
			})
			.then(function (data) {
				var built = document.createElement("ul");
				(data.entries || []).forEach(function (entry) {
					built.appendChild(buildNode(entry));
				});
				li.appendChild(built);
				delete li.dataset.loading;
				delete li.dataset.error;
				setOpen(li, true);
				if (link) link.setAttribute("aria-busy", "false");
				repaint();
				// The frame that carried these rows' marks was painted before they existed, so the
				// live fragment repaints from the change set it kept. Absent on a page with no chip.
				if (typeof liveAfterRows === "function") liveAfterRows();
			})
			.catch(function () {
				delete li.dataset.loading;
				li.dataset.error = "true";
				li.dataset.open = "false";
				twisty.textContent = "\\u26A0";
				twisty.title = "Could not load " + name + ". Press to retry.";
				if (link) {
					link.setAttribute("aria-busy", "false");
					link.setAttribute("aria-expanded", "false");
				}
			});
	}

	if (tree) {
		tree.addEventListener("click", function (event) {
			var twisty = event.target.closest(".bf-tree__tw");
			if (!twisty || twisty.tagName !== "BUTTON" || !tree.contains(twisty)) return;
			event.preventDefault();
			var li = twisty.closest("li");
			if (!li) return;
			var list = li.querySelector(":scope > ul");
			if (li.dataset.open === "true") {
				setOpen(li, false);
				return;
			}
			if (list) {
				setOpen(li, true);
				repaint();
				return;
			}
			var row = li.querySelector(":scope > .cb-rail-row");
			var path = row ? row.getAttribute("data-path") : null;
			if (!path) return;
			loadChildren(li, twisty, path);
		});
	}

	// The tree is one tab stop. Arrows move between the rows a reader can see,
	// Right opens a folder (reading it first when it has never been loaded),
	// Left closes it or steps out to the parent, Space toggles, and Enter follows
	// the focused link itself — the row is a link, so the browser owns activation.
	function treeRows() {
		return tree ? Array.prototype.slice.call(tree.querySelectorAll(".cb-rail-row")) : [];
	}

	function visibleRows() {
		return treeRows().filter(function (row) { return row.getClientRects().length > 0; });
	}

	function setTabStop(row) {
		treeRows().forEach(function (other) {
			var link = rowLink(other);
			if (link) link.tabIndex = other === row ? 0 : -1;
		});
	}

	function focusRow(row) {
		if (!row) return;
		setTabStop(row);
		var link = rowLink(row);
		if (link) link.focus();
	}

	function moveFocus(row, delta) {
		var rows = visibleRows();
		var at = rows.indexOf(row);
		if (at >= 0) focusRow(rows[at + delta]);
	}

	function parentRowOf(row) {
		var li = row.parentNode;
		var list = li ? li.parentNode : null;
		var parentLi = list && list.closest ? list.closest("li") : null;
		return parentLi ? parentLi.querySelector(":scope > .cb-rail-row") : null;
	}

	// A folder that has never been expanded has no child list yet; opening it is
	// the same request the twisty makes, so the keyboard reuses it.
	function openFolder(row) {
		var li = row.parentNode;
		var twisty = li ? li.querySelector(":scope > .bf-tree__tw--toggle") : null;
		if (!li || !twisty) return null;
		var list = li.querySelector(":scope > ul");
		if (list) return list;
		var path = row.getAttribute("data-path");
		if (path) loadChildren(li, twisty, path);
		return null;
	}

	function expandRow(row) {
		var li = row.parentNode;
		if (!li || !li.querySelector(":scope > .bf-tree__tw--toggle")) return;
		var list = openFolder(row);
		if (!list) return;
		if (!isOpen(li)) {
			setOpen(li, true);
			repaint();
			return;
		}
		var rows = visibleRows();
		var next = rows[rows.indexOf(row) + 1];
		if (next && parentRowOf(next) === row) focusRow(next);
	}

	function collapseRow(row) {
		var li = row.parentNode;
		if (li && li.querySelector(":scope > ul") && isOpen(li)) {
			setOpen(li, false);
			repaint();
			return;
		}
		focusRow(parentRowOf(row));
	}

	function toggleRow(row) {
		var li = row.parentNode;
		if (!li || !li.querySelector(":scope > .bf-tree__tw--toggle")) return;
		if (!openFolder(row)) return;
		setOpen(li, li.dataset.open !== "true");
		repaint();
	}

	if (tree) {
		tree.addEventListener("keydown", function (event) {
			var row = rowOf(event.target);
			if (!row || event.metaKey || event.ctrlKey || event.altKey) return;
			var rows = visibleRows();
			if (event.key === "ArrowDown") moveFocus(row, 1);
			else if (event.key === "ArrowUp") moveFocus(row, -1);
			else if (event.key === "Home") focusRow(rows[0]);
			else if (event.key === "End") focusRow(rows[rows.length - 1]);
			else if (event.key === "ArrowRight") expandRow(row);
			else if (event.key === "ArrowLeft") collapseRow(row);
			else if (event.key === " " && row.querySelector(".bf-tree__tw--toggle")) toggleRow(row);
			else return;
			// The page keymap treats a bare key as its own; the tree keeps its own.
			event.preventDefault();
			event.stopPropagation();
		});
		// A pointer click lands on one row, so that row becomes the tab stop the
		// next Tab returns to.
		tree.addEventListener("focusin", function (event) {
			var row = rowOf(event.target);
			if (row) setTabStop(row);
		});
	}

	// The current page's row, else the first one, is the way into the tree.
	setTabStop(tree && tree.querySelector(".cb-rail-row[aria-current]") || (tree ? treeRows()[0] : null));

	// The rail's scroll box is whichever ancestor actually scrolls: the list above the fold, the
	// sidebar itself in the band, where the list stops scrolling. Which one is the shell's rule, so
	// it is found by walking rather than named — a page that named .bf-rail__list would scroll
	// nothing below the fold, and a closed disclosure has no box at all.
	function railBox(node) {
		var box = node && node.parentElement;
		while (box && box !== document.body) {
			var overflow = window.getComputedStyle(box).overflowY;
			if ((overflow === "auto" || overflow === "scroll") && box.scrollHeight > box.clientHeight) return box;
			box = box.parentElement;
		}
		return null;
	}

	// A click is a whole document, so the rail is thrown away and rebuilt on every navigation and
	// opens at the top — but the ancestors are drawn open, so the page's own row is already in the
	// tree. Revealing it is what keeps a reader's place: the row they clicked, or arrived at by
	// quick open or a link, is where the sidebar starts. A row already in view is left alone, so a
	// top-level file does not warp a tree that fits. The box's own offset is written rather than
	// scrollIntoView called, which would also move every scrollable ancestor the row has.
	function revealCurrent() {
		var row = tree && tree.querySelector(".cb-rail-row[aria-current]");
		if (!row) return;
		var box = railBox(row);
		if (!box) return;
		var outer = box.getBoundingClientRect();
		var inner = row.getBoundingClientRect();
		if (inner.top >= outer.top && inner.bottom <= outer.bottom) return;
		box.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
	}

	var panel = document.querySelector("details.bf-app__sidebar");
	if (panel && window.matchMedia) {
		var mq = window.matchMedia("(max-width: ${SIDEBAR_COLLAPSE_MAX}px)");
		var syncSide = function () { panel.open = !mq.matches; };
		syncSide();
		if (mq.addEventListener) mq.addEventListener("change", syncSide);
		else if (mq.addListener) mq.addListener(syncSide);
	}
	// Below the fold the panel starts closed, so there is no box to reveal into until a reader
	// opens it: the toggle is where the band gets the same place the rail got on load.
	if (panel) panel.addEventListener("toggle", function () { if (panel.open) revealCurrent(); });

	if (foldAllButton) {
		foldAllButton.addEventListener("click", function () {
			// The control folds when anything is open, and expands when nothing is.
			var open = false;
			foldableDirs().forEach(function (li) {
				if (li.dataset.open === "true") open = true;
			});
			setAll(!open);
		});
	}

	// The control starts in the state the rendered tree implies.
	syncFoldButton();

	// The page opens on the file it draws, whichever width it was read at — and nothing above the
	// fold moved, since the panel is open there and the list is the box.
	revealCurrent();
`;

(function () {
	"use strict";
	var board = window.bfBoard || (window.bfBoard = {});

	/** The list's row for one thread key, matched without spelling the key into a selector. */
	function rowForKey(root, key) {
		if (root === null || key === undefined) return null;
		var rows = root.querySelectorAll(".board-desk__thread");
		for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute("data-thread") === key) return rows[i];
		return null;
	}

	/** The focused row after a repaint, or the row the frame left selected. */
	function focusRow(key) {
		var root = document.getElementById("board-desk-list");
		var row = rowForKey(root, key);
		if (row === null && root !== null) row = root.querySelector('[aria-selected="true"]');
		if (row !== null && row !== undefined && row.focus && row.getClientRects().length > 0) {
			row.focus();
			return;
		}
		var read = document.getElementById("board-desk-read");
		if (read !== null) read.focus();
	}

	/**
	 * Walk the threads: the selection moves one row in the drawn order and the pane follows it.
	 *
	 * The drawn order is the list's own — the sections top to bottom, and inside a section the order the
	 * grid lays the cards out, which is row-major once the list is two columns. A step lands on a row that
	 * then takes the focus back, so the second press starts where the first ended.
	 */
	board.deskWalk = function (delta) {
		if (board.viewName() !== "mails") return false;
		var items = board.deskShown === undefined ? [] : board.deskShown;
		if (items.length === 0) return false;
		var at = -1;
		for (var i = 0; i < items.length; i++) if (items[i] === board.deskThread) at = i;
		var next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
		board.showThread(items[next]);
		focusRow(items[next]);
		return true;
	};

	/**
	 * Move between the desk's two columns: h left, l right.
	 *
	 * The focus is the position here: the list is entered at its selected row, and the pane at itself — it
	 * is a reading surface, and the first thing a reader can do in it is read. A refusal leaves the key to
	 * the page.
	 */
	board.deskLens = function (delta) {
		if (board.viewName() !== "mails") return false;
		var columns = ["board-desk-list", "board-desk-read"];
		var active = document.activeElement;
		var at = 0;
		for (var i = 0; i < columns.length; i++) {
			var here = document.getElementById(columns[i]);
			if (here !== null && active !== null && here.contains(active)) at = i;
		}
		var next = at + delta;
		if (next < 0 || next >= columns.length) return false;
		var host = document.getElementById(columns[next]);
		if (host === null) return false;
		var target = host.querySelector('[tabindex="0"]');
		if (target === null) {
			var buttons = host.querySelectorAll("button");
			for (var b = 0; b < buttons.length; b++) {
				if (buttons[b].getClientRects().length > 0) {
					target = buttons[b];
					break;
				}
			}
		}
		(target === null ? host : target).focus();
		return true;
	};
})();

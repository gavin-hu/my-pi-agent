(function () {
	"use strict";
	var board = window.bfBoard || (window.bfBoard = {});
	var el = board.el;
	var plural = board.plural;
	// The uncarded thread's key: a bucket rather than a subject, so it can never outrank a card.
	var NONE = "none";

	/** What a message still owes, in the words a row prints. "read" is nothing, and draws no mark. */
	var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };
	board.debtWord = function (owed) {
		return DEBT_WORD[owed] || owed;
	};

	// The card a message names: #1607 and 1607 are one card, and no about is the uncarded thread.
	function cardKey(message) {
		if (message.about === undefined) return undefined;
		var key = String(message.about).replace(/^#/, "").trim();
		return key === "" ? undefined : key;
	}

	/**
	 * Whether the filter names one thread.
	 *
	 * A card is matched by the one body every surface reads. A card the board no longer holds has no
	 * title, owner or note to match, so the id its row prints is what a needle may name; and the
	 * uncarded bucket names no card at all, so a query hides it.
	 */
	function matches(card, key, needle) {
		if (needle === "") return true;
		if (card !== undefined) return board.rank(card, needle) !== undefined;
		if (key === NONE) return false;
		return needle.replace(/^#/, "").replace(/^0+(?=\d)/, "") === key;
	}

	/** The message a thread's line speaks about: the newest one still owing somebody, else the newest. */
	function spoke(messages) {
		for (var i = 0; i < messages.length; i++) if (messages[i].owed !== "read") return messages[i];
		return messages[0];
	}

	/**
	 * The threads the desk holds under one needle: one per card, newest first, and the uncarded bucket
	 * last — it is a bucket rather than a subject, so it cannot outrank one.
	 *
	 * The needle is a parameter rather than board.query, so the column can count the set it narrowed
	 * from as well as the set it draws, without a second rule for what a thread is.
	 */
	function threadsOf(view, needle) {
		var items = board.itemsOf(view);
		var query = needle.trim().toLowerCase();
		var threads = [];
		var byKey = {};
		for (var i = 0; i < items.length; i++) {
			var message = items[i];
			var named = cardKey(message);
			var key = named === undefined ? NONE : named;
			var thread = byKey[key];
			if (thread === undefined) {
				var card = named === undefined ? undefined : board.findCard(view, named);
				if (!matches(card, key, query)) continue;
				thread = { key: key, card: card, messages: [], newest: message.at, owed: 0 };
				byKey[key] = thread;
				threads.push(thread);
			}
			thread.messages.push(message);
			if (message.at > thread.newest) thread.newest = message.at;
			if (message.owed !== "read") thread.owed = thread.owed + 1;
		}
		threads.sort(function (a, b) {
			if (a.key === NONE) return 1;
			if (b.key === NONE) return -1;
			return b.newest - a.newest;
		});
		return threads;
	}

	/**
	 * The desk's two sections: the threads that still owe somebody, and the rest of the bus.
	 *
	 * A section with nothing in it is not drawn at all: an empty "waiting on you" over a full bus of read
	 * mail is a heading that answers a question nobody asked.
	 */
	board.sectionsOf = function (view) {
		var query = board.query === undefined ? "" : board.query;
		var threads = threadsOf(view, query);
		var waiting = [];
		var rest = [];
		for (var i = 0; i < threads.length; i++) (threads[i].owed > 0 ? waiting : rest).push(threads[i]);
		var out = [];
		if (waiting.length > 0) out.push({ key: "waiting", word: "waiting on you", tone: "warn", threads: waiting });
		if (rest.length > 0) out.push({ key: "rest", word: "the rest of the bus", tone: "", threads: rest });
		return out;
	};

	/** The selected thread, or undefined when the address names one the desk no longer draws. */
	board.threadOf = function (view, key) {
		if (key === undefined) return undefined;
		var threads = threadsOf(view, "");
		for (var i = 0; i < threads.length; i++) if (threads[i].key === key) return threads[i];
		return undefined;
	};

	/** The thread the pane should read: the address's when the filter still draws it, else the newest the desk draws. */
	board.shownThread = function (view) {
		var sections = board.sectionsOf(view);
		for (var s = 0; s < sections.length; s++) {
			for (var t = 0; t < sections[s].threads.length; t++) {
				if (sections[s].threads[t].key === board.threadId) return sections[s].threads[t];
			}
		}
		for (var i = 0; i < sections.length; i++) if (sections[i].threads.length > 0) return sections[i].threads[0];
		return undefined;
	};

	/**
	 * One thread, as the card it is about.
	 *
	 * The four blocks are the board's: the number and the kind, the title at a card's size, the sentence
	 * the card owes — this desk's own reason line — and the meta line, where the lane is a word and not
	 * only a paper tone. The title's whole text is on the row's hover: a clamped title has nowhere else
	 * to be read on this tab, and the thread pane names the column rather than repeating the card.
	 */
	function threadRow(view, thread, selected, tabbable) {
		var row = el("li", "bf-row " + N.thread);
		row.setAttribute("role", "option");
		row.setAttribute("data-thread", thread.key);
		row.setAttribute("data-lane", thread.card === undefined ? "muted" : thread.card.lane);
		row.setAttribute("aria-selected", selected ? "true" : "false");
		row.setAttribute("tabindex", tabbable ? "0" : "-1");
		var ref = el("span", "bf-row__id", thread.key === NONE ? "no card" : "#" + thread.key);
		var top = el("span", N.threadTop);
		top.appendChild(ref);
		if (thread.card !== undefined) {
			var kind = board.kindLabel(thread.card);
			if (kind !== undefined) top.appendChild(kind);
		}
		row.appendChild(top);
		var title = thread.card !== undefined ? thread.card.title : String(thread.messages[0].text).split("\n")[0];
		var head = el("span", N.threadTitle, title);
		head.title = title;
		row.appendChild(head);
		var last = spoke(thread.messages);
		var reason = el("span", N.threadReason);
		if (thread.owed > 0) reason.appendChild(el("b", N.threadOwed, thread.owed + " owed"));
		reason.appendChild(
			document.createTextNode(
				(thread.owed > 0 ? " \u00b7 " : "") + board.nameOf(view, last.from) + ": " + board.firstLine(last.text),
			),
		);
		reason.title = board.firstLine(last.text);
		row.appendChild(reason);
		var meta = el("span", N.threadMeta);
		if (thread.card !== undefined) {
			var lane = board.laneOf(view, thread.card.lane);
			var word = el("span", N.laneWord, lane === undefined ? thread.card.lane : lane.label.toLowerCase());
			word.setAttribute("data-lane", thread.card.lane);
			meta.appendChild(word);
			if (thread.card.owner !== undefined) {
				meta.appendChild(el("span", "", "\u00b7"));
				meta.appendChild(el("span", N.rowOwner, board.nameOf(view, thread.card.owner)));
			}
		} else if (thread.key !== NONE) {
			// Mail outlives the card it names, and the row keeps the number: the record it points at is gone,
			// and a row that said nothing about that would send a reader to a card the board does not hold.
			meta.appendChild(el("span", N.threadRecord, "no record"));
		}
		if (thread.card !== undefined || thread.key !== NONE) meta.appendChild(el("span", "", "\u00b7"));
		meta.appendChild(el("span", N.threadMail, plural(thread.messages.length, "message")));
		meta.appendChild(board.stamp(thread.newest, undefined, true));
		row.appendChild(meta);
		row.title = title;
		row.addEventListener("click", function () {
			board.showThread(thread.key);
		});
		row.addEventListener("keydown", function (event) {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			board.showThread(thread.key);
		});
		return row;
	}

	/**
	 * The column's signature: the facts its rows print and nothing that moves on its own.
	 *
	 * A card's title and lane move when the card does; an age is drawn by the ticker and is not one. The
	 * query is in it because a query can empty the list, and two empty lists say different things. The
	 * notices are in it too: the refused files, the cap and the mail nobody holds are drawn under the
	 * rows, so a frame where only one of those moved is still a frame.
	 */
	function signature(view, sections, query, page) {
		var parts = ["threads:" + (query || "") + ":" + (board.deskThread || "")];
		var refused = page.refused === undefined ? [] : page.refused;
		parts.push(
			"notices:" +
				(page.remaining === undefined ? 0 : page.remaining) +
				":" +
				(page.unheld === undefined ? 0 : page.unheld) +
				":" +
				refused.join(","),
		);
		for (var s = 0; s < sections.length; s++) {
			parts.push("s:" + sections[s].key + ":" + sections[s].threads.length);
			for (var t = 0; t < sections[s].threads.length; t++) {
				var thread = sections[s].threads[t];
				var last = spoke(thread.messages);
				parts.push(
					[
						thread.key,
						thread.messages.length,
						thread.owed,
						thread.newest,
						board.nameOf(view, last.from),
						thread.card === undefined ? "" : thread.card.rev,
						thread.card === undefined ? "" : thread.card.title,
						thread.card === undefined ? "" : thread.card.lane,
						thread.card === undefined || thread.card.owner === undefined ? "" : board.nameOf(view, thread.card.owner),
					].join(":"),
				);
			}
		}
		return parts.join("|");
	}

	/** One frame on the column: the sections the filter allows, or the sentence that says why none. */
	board.renderIndex = function (view) {
		var root = document.getElementById("board-desk-list");
		if (root === null) return;
		var query = board.query === undefined ? "" : board.query;
		var sections = board.sectionsOf(view);
		var page = view.mail === undefined ? {} : view.mail;
		var refused = page.refused === undefined ? [] : page.refused;
		var remaining = page.remaining === undefined ? 0 : page.remaining;
		var unheld = page.unheld === undefined ? 0 : page.unheld;
		var sig = signature(view, sections, query, page);
		if (root.getAttribute("data-sig") === sig) return;
		var active = document.activeElement;
		var held = null;
		if (active !== null && root.contains(active) && active.closest) {
			var heldRow = active.closest("[data-thread]");
			if (heldRow !== null) held = heldRow.getAttribute("data-thread");
		}
		root.setAttribute("data-sig", sig);
		root.textContent = "";
		// A file this build cannot parse is not a row and not a count: it is a note under the caption,
		// drawn first, so an inbox whose only file is that one does not read as a quiet desk.
		if (refused.length > 0) root.appendChild(el("p", N.teamEmpty, board.unreadableText(refused)));
		if (sections.length === 0) {
			// Only unheld mail is not a quiet desk: the notice under the rows names it, and the empty
			// sentence would contradict it. A filter that hid a held thread still names itself.
			if (unheld === 0 || board.itemsOf(view).length > 0) {
				root.appendChild(
					el(
						"p",
						N.teamEmpty,
						board.itemsOf(view).length === 0 || query === ""
							? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"
							: "nothing matches \u201c" +
									query +
									"\u201d \u2014 the filter names a card by its title, a note, an owner, or #id",
					),
				);
			}
		} else {
			var shown = board.deskThread;
			for (var s = 0; s < sections.length; s++) {
				var section = el("section", "bf-section");
				if (sections[s].tone !== "") section.setAttribute("data-tone", sections[s].tone);
				var count = plural(sections[s].threads.length, "thread");
				var head = board.paneHead(sections[s].word, count);
				// The count is a phrase in its own unit, so the caption's own name is said once, here.
				head.setAttribute("aria-label", sections[s].word + ", " + count);
				section.appendChild(head);
				var list = el("ul", N.deskThreads);
				list.setAttribute("role", "listbox");
				list.setAttribute("aria-label", sections[s].word);
				for (var t = 0; t < sections[s].threads.length; t++) {
					var thread = sections[s].threads[t];
					list.appendChild(
						threadRow(
							view,
							thread,
							shown === thread.key,
							shown === thread.key || (shown === undefined && s === 0 && t === 0),
						),
					);
				}
				section.appendChild(list);
				root.appendChild(section);
			}
		}
		// What the cap left out, and the mail nobody holds: the two numbers that keep a deep inbox and a
		// pruned one from reading as a quiet desk. Both count the whole bus, so under a filter they say so.
		if (remaining > 0) {
			root.appendChild(
				el(
					"p",
					N.teamEmpty,
					plural(remaining, "older message") + (query === "" ? "" : " across the whole bus, whatever the filter"),
				),
			);
		}
		if (unheld > 0) {
			root.appendChild(
				el(
					"p",
					N.teamEmpty,
					plural(unheld, "message") +
						" in " +
						(unheld === 1 ? "an inbox" : "inboxes") +
						" nobody holds \u2014 /mails \u00b7 Unheld ends " +
						(unheld === 1 ? "it" : "them"),
				),
			);
		}
		if (held !== null) {
			var rows = root.querySelectorAll(".board-desk__thread");
			for (var r = 0; r < rows.length; r++) {
				if (rows[r].getAttribute("data-thread") === held) {
					if (rows[r].focus) rows[r].focus();
					break;
				}
			}
		}
	};
})();

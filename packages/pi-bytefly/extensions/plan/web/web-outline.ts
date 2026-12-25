/**
 * The review page's outline: the section list in the sidebar, the one rule that says which section
 * the reader is in, and the one that says which section a source line belongs to.
 *
 * Written as ordinary TypeScript and exported as source — `WEB_OUTLINE_JS` — because the
 * review client is a template literal no compiler sees. The functions are given what
 * they read rather than closing over the bundle's variables, which is what makes them
 * testable here: `renderOutline` returns the per-line counters it built instead of
 * assigning the client's `outlineItems`, `sectionFor` takes the outline it searches, and
 * `watchSections` takes the pane it listens to.
 *
 * `el` is the client runtime's builder, declared here because this source is spliced into
 * the same bundle it lives in: the declaration emits nothing, so the body calls the one
 * builder. The nodes are reached through a structural type because this project compiles
 * without a DOM lib; the annotations are erased before the source is spliced.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import type { NotesTally } from "./web-band.ts";
import { type PageWords, type ProofCounts, type ReviewPageData } from "./web-payload.ts";
import type { ReviewRole } from "../types.ts";

/** One entry of the page's `outline` island: a heading, its line, and whether it moved. */
export interface OutlineEntry {
	id: string;
	level: number;
	line: number;
	text: string;
	changed?: boolean;
	/** Content blocks this section no longer holds, when the baseline can say so. */
	removed?: number;
	/** The section's size, as the island counted it: the rail draws this as the row's height. */
	size?: number;
}

/** Where a heading sits in the viewport, as the scroll pass reads it. */
export interface SectionPosition {
	id: string;
	top: number;
}

/** What the pane's scroll pass leaves the client to hold: one handle, and dropping it. */
export interface SectionWatch {
	disconnect(): void;
}

/** The one member the pass reads off a heading. */
interface Boxed {
	getBoundingClientRect(): { top: number };
}

/** The pane, which is both a box to measure and the element that scrolls. */
interface ScrollBox extends Boxed {
	clientHeight: number;
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: string, listener: () => void): void;
}

/** What `el` has to answer for an outline. Spliced beside it; declared for the checker. */
type Build = (tag: string, className?: string, text?: string | null) => ClientNode;
declare const el: Build;

/**
 * The section a source line belongs to: the last heading at or before it.
 *
 * `null` when the line sits above the first heading, which is how a preamble renders
 * without a section of its own.
 */
export function sectionFor(entries: readonly OutlineEntry[], line: number): OutlineEntry | null {
	let found: OutlineEntry | null = null;
	for (const item of entries) if (item.line <= line) found = item;
	return found;
}

/**
 * Draw the section list and return the counter each line owns.
 *
 * The caller keeps the returned map because the counters are updated later, when the
 * comments are counted per section; returning it is what lets this function be a pure
 * build with no handle on the client's state.
 *
 * A repaint is not a reset: the mark saying which section the reader is in is read off the
 * list being replaced and put back on the link for the same heading, because the page
 * rebuilds the rail whenever the plan does. A heading that moved has a new id, so the mark
 * goes with the section it was on rather than landing on whatever now sits at its line.
 *
 * `jump` is the caller's arrival hook, called with the entry's id once the mark has moved.
 * A link scrolls the pane, and a section that scrolled into view has announced nothing, so
 * the page puts the keyboard on it; the hook is optional because the outline is also drawn
 * where there is no plan frame to focus.
 */
export function renderOutline(
	list: ClientNode | null,
	entries: readonly OutlineEntry[],
	jump?: (id: string) => void,
): Record<number, ClientNode> {
	const counters: Record<number, ClientNode> = {};
	if (!list) return counters;
	const current = list.querySelector("[aria-current]")?.getAttribute("data-id") ?? "";
	list.replaceChildren();
	for (const item of entries) {
		const li = el("li", "review-outline__item review-outline__item--" + item.level);
		// Every row is one height (card 1631): the size is the number printed beside the name, not the
		// row's height, so the li carries no size of its own.
		const link = el("a", "bf-outline__link");
		link.href = "#" + item.id;
		link.setAttribute("data-id", item.id);
		// The header's second row says this name while the reader is in the section; the rail is the
		// only place it is spelled, so the echo reads the attribute rather than a second copy.
		link.setAttribute("data-title", item.text);
		if (item.id === current) link.setAttribute("aria-current", "true");
		const label = el("span", "bf-outline__label");
		label.textContent = item.text;
		link.appendChild(label);
		if (item.changed) {
			const dot = el("span", "review-outline__changed");
			dot.setAttribute("role", "img");
			dot.setAttribute("aria-label", "Changed since your last review");
			dot.title = "Changed since your last review";
			link.appendChild(dot);
		}
		if (item.removed !== undefined && item.removed > 0) {
			// A block that left cannot be drawn where it was, so the count is the fact the
			// page can still give: how much shorter this section has become. It is drawn rather
			// than left in a tooltip, which a touch reader and a printed page never see.
			const sentence =
				item.removed === 1
					? "1 block removed since your last review"
					: item.removed + " blocks removed since your last review";
			link.title = sentence;
			const removed = el("span", "review-outline__removed");
			removed.setAttribute("role", "img");
			removed.setAttribute("aria-label", sentence);
			removed.title = sentence;
			removed.textContent = "\u2212" + item.removed;
			link.appendChild(removed);
		}
		// The size, beside the name: the one fact about length now that every row shares a height. It says
		// what it counts, because a rail reading "Context 7" names neither the section nor the number (#1723).
		if (item.size !== undefined) {
			const size = el("span", "review-outline__size");
			size.textContent = String(item.size);
			const saidSize = item.size === 1 ? "1 block" : item.size + " blocks";
			size.setAttribute("role", "img");
			size.setAttribute("aria-label", saidSize);
			size.title = saidSize;
			link.appendChild(size);
		}
		const count = el("span", "review-outline__count");
		count.hidden = true;
		// Drawn as empty and filled by the facts below, which are where its sentence is written: the
		// number and what it counts are the same fact, so the two are painted together.
		count.setAttribute("role", "img");
		link.appendChild(count);
		// A jump is the reader naming the section they want, so the mark moves to it at once; the
		// scroll pass still owns it from the next scroll on.
		link.addEventListener("click", () => {
			const links = list.querySelectorAll("a");
			for (let i = 0; i < links.length; i++) links[i]?.removeAttribute("aria-current");
			link.setAttribute("aria-current", "true");
			if (jump) jump(item.id);
		});
		li.appendChild(link);
		list.appendChild(li);
		counters[item.line] = count;
	}
	return counters;
}

/**
 * The section the reader is in: the last heading whose top is at or above the reading line.
 *
 * An empty id when every heading is below the line, which is how a preamble longer than the top
 * two-fifths of the pane renders without a section of its own.
 */
export function sectionAtLine(positions: readonly SectionPosition[], line: number): string {
	let found = "";
	for (const position of positions) if (position.top <= line) found = position.id;
	return found;
}

/**
 * Mark the section the pane's reading line is in, on every scroll it makes.
 *
 * The pane is the box that scrolls, so its own scroll event is the whole input: a step, End, a
 * scrollbar dragged to the bottom, and a bare `scrollTop` write all move it, and a position read
 * afterwards answers which heading is above the line. An observer rooted in the same pane was the
 * previous owner and could not answer that: a jump delivers no entry that intersects, so the mark
 * stayed on whatever section was marked before it.
 *
 * One pass per frame: a burst of scroll events asks for one animation frame between them, so a drag
 * costs a pass a frame rather than a pass an event. The pass runs once when it is installed, because
 * a repaint rebuilds the rail and restores the scroll position the pass reads.
 *
 * The watch is returned rather than stored, so the client owns the one handle it has to drop and
 * this function owns the rule: the last heading above the line wins, and a page with no headings
 * needs no watch at all.
 */
export function watchSections(
	planEl: ClientNode | null,
	list: ClientNode | null,
	previous: SectionWatch | null,
): SectionWatch | null {
	if (previous) previous.disconnect();
	if (!planEl || !list) return null;
	const headings = planEl.querySelectorAll(".bf-block[id]");
	if (headings.length === 0) return null;
	const pane = planEl as unknown as ScrollBox;
	const frames = globalThis as unknown as {
		requestAnimationFrame(callback: () => void): number;
		cancelAnimationFrame(handle: number): void;
	};
	let pending = 0;
	/** Mark one section, or none: the one attribute the rail reads, written in one place. */
	const mark = (id: string): void => {
		const links = list.querySelectorAll("a");
		let title = "";
		for (let i = 0; i < links.length; i++) {
			const link = links[i];
			if (!link) continue;
			if (id !== "" && link.getAttribute("data-id") === id) {
				link.setAttribute("aria-current", "true");
				// The row's own label names the section, so the header's echo reads it from the rail rather
				// than from the entries again: one pass, one answer, and no third source to keep in step.
				title = link.getAttribute("data-title") ?? "";
			} else link.removeAttribute("aria-current");
		}
		paintReadingSection(title);
	};
	const pass = (): void => {
		pending = 0;
		// The top two-fifths of the pane is the line a reader's eye sits on. A jump lands its heading at
		// `scroll-margin-top: 88px`, above the line at every width the suite draws, so a click's own mark
		// and the next pass agree rather than taking turns.
		const line = pane.getBoundingClientRect().top + pane.clientHeight * 0.4;
		const positions: SectionPosition[] = [];
		for (let i = 0; i < headings.length; i++) {
			const heading = headings[i];
			if (!heading) continue;
			positions.push({ id: heading.id, top: (heading as unknown as Boxed).getBoundingClientRect().top });
		}
		mark(sectionAtLine(positions, line));
	};
	const schedule = (): void => {
		if (pending === 0) pending = frames.requestAnimationFrame(pass);
	};
	pane.addEventListener("scroll", schedule);
	pass();
	return {
		disconnect(): void {
			pane.removeEventListener("scroll", schedule);
			if (pending !== 0) frames.cancelAnimationFrame(pending);
			pending = 0;
		},
	};
}

/**
 * The section the reader is in, in the header's second row: the one fact that row had no home for.
 *
 * The rail is the document's map and the actions are the page's verbs, so "where am I" — the question
 * a long plan makes a reader ask, and the one a folded rail cannot answer on a phone — had nowhere to
 * sit. One span, painted by the same pass that marks the rail's row, so the two cannot disagree; it is
 * a fact and not a control, so it carries no tab stop and no listener.
 */
export function paintReadingSection(label: string): void {
	// A page that has none — a node suite driving the pass — has nothing to paint, rather than a fault.
	const doc = (globalThis as unknown as { document?: { getElementById(id: string): ClientNode | null } }).document;
	const where = doc === undefined ? null : doc.getElementById("reading-section");
	if (!where) return;
	where.textContent = label === "" ? "" : `\u00a7 ${label}`;
	if (label === "") where.removeAttribute("title");
	else where.setAttribute("title", label);
}

/** One note, as the facts need it: the line it is drawn under, when the plan can place it. */
export interface AnchoredComment {
	line?: number;
	/** A settled note counts in the section's thread but not among the open ones. */
	resolved?: true;
}

/**
 * Paint the review facts: the plan's step progress, the comment total, and one count per
 * section in the outline.
 *
 * The counters are the ones `renderOutline` returned, so the two functions agree by
 * construction; a section a comment cannot be placed in is skipped rather than counted
 * against the first heading, which is what "not attached to a current block" means.
 */
export function renderFacts(
	notes: readonly AnchoredComment[],
	tally: NotesTally,
	counters: Record<number, ClientNode>,
	entries: readonly OutlineEntry[],
	proof?: ProofCounts,
): void {
	const doc = (
		globalThis as unknown as {
			document: {
				getElementById(id: string): ClientNode | null;
				querySelectorAll(selector: string): ArrayLike<ClientNode>;
			};
		}
	).document;
	// The island's own count, painted as it stands: the server read the plan's promise once, so the
	// first HTML paint and this one cannot disagree. An island from a build before the field leaves the
	// server's text alone rather than recomputing it here.
	if (proof !== undefined) {
		const node = doc.getElementById("fact-proof");
		if (node)
			node.textContent = proof.run + proof.judged === 0 ? "none" : `${proof.run} run \u00b7 ${proof.judged} judged`;
	}
	// How long the review is: the sections the outline lists and the blocks the document drew.
	const size = doc.getElementById("fact-size");
	if (size)
		size.textContent = `${entries.length} sections \u00b7 ${doc.querySelectorAll("#plan .bf-block").length} blocks`;
	const total = doc.getElementById("comment-total");
	// The rail's fact answers what is left, open first: "3 open · 2 resolved" says what is still the
	// reader's to answer, and the resolved half stays because the file keeps it. The tally comes from
	// the page's one arithmetic rather than an import this spliced body may not carry.
	if (total)
		total.textContent =
			tally.resolved === 0 ? String(tally.open) : `${tally.open} open \u00b7 ${tally.resolved} resolved`;
	// The column's head answers how many the list holds — it draws one card per note, resolved ones
	// included — so its number is the total, and the open split stands beside it only when something
	// is settled. A total beside an "open" that equals it is noise, and an "open" without the total
	// beside three cards reads as a note gone missing (#1674).
	const column = doc.getElementById("notes-count");
	if (column) column.textContent = String(tally.total);
	const openNotes = doc.getElementById("notes-open");
	if (openNotes) openNotes.textContent = tally.resolved === 0 ? "" : `\u00b7 ${tally.open} open`;
	for (const line of Object.keys(counters)) {
		const node = counters[Number(line)];
		if (node) node.hidden = true;
	}
	for (const note of notes) {
		const section = sectionFor(entries, note.line ?? -1);
		if (!section) continue;
		const node = counters[section.line];
		if (!node) continue;
		const value = node.hidden ? 0 : Number(node.textContent);
		const filled = value + 1;
		node.textContent = String(filled);
		// The count says what it counts, as the badge beside a thread does: the row's name is a section
		// and its facts, and "Context 7 1" names neither (#1723).
		const said = filled === 1 ? "1 note" : filled + " notes";
		node.setAttribute("aria-label", said);
		node.title = said;
		node.hidden = false;
	}
}

/**
 * The review facts panel's markup: the step progress an owner or a viewer is owed — approval is what
 * an owner's list is seeded from, and a viewer is reading the same steps — and the comment total.
 *
 * It lives here, beside `renderFacts` that fills the same three ids from the page's own blocks and
 * notes: the markup and its painter are one subject, and a region's markup belongs with its region
 * rather than in the frame that assembles them (#1678's split of web-page.ts).
 */
export function reviewFacts(data: ReviewPageData): string {
	// The one count the island carries: the client paints the same field, so the server's first paint
	// and every repaint word one number.
	const { run, judged } = data.proof;
	const proof = run + judged === 0 ? "none" : `${run} run \u00b7 ${judged} judged`;
	const size = `${data.outline.length} sections \u00b7 ${data.blocks.length} blocks`;
	const notes = data.notes.length;
	return `<div class="review-facts" id="review-facts">
<div class="review-fact"><span>Proof</span><span class="review-fact__value" id="fact-proof">${proof}</span></div>
<div class="review-fact"><span>Size</span><span class="review-fact__value" id="fact-size">${size}</span></div>
<div class="review-fact"><span>Notes</span><span class="review-fact__value" id="comment-total">${notes}</span></div>
</div>`;
}

/**
 * The finish block: one sentence naming the decisions this reader's role has, because the buttons are
 * the same weight and the difference was only ever in the docs. It sits in the panel, not the sticky
 * header: a taller header would hide the section an outline link just jumped to.
 *
 * It lives beside `reviewFacts`, the rail's other markup, for the reason #1678 split web-page.ts: a
 * region's markup belongs with its region, and the foot is the rail's third part (#1739).
 */
export function finishBlock(role: ReviewRole, canApprove: boolean, words: PageWords): string {
	// A viewer has no decision at all, so the sentence is about the page rather than about a
	// button: there is nothing to press, and saying what is absent is the only useful fact.
	if (role === "viewer")
		return `<p class="review-finish"><strong>${words.viewOnly}</strong> — ${words.viewSentence}</p>`;
	if (canApprove)
		return `<p class="review-finish"><strong>${words.approve}</strong> ${words.approveSentence} <strong>${words.save}</strong></p>`;
	return `<p class="review-finish"><strong>${words.save}</strong> ${words.saveSentence}</p>`;
}

/** The section list, the facts beside it, and the pass that marks where the reader is. */
export const WEB_OUTLINE_JS = [
	sectionFor,
	sectionAtLine,
	renderOutline,
	watchSections,
	paintReadingSection,
	renderFacts,
]
	.map(pageSource)
	.join("\n\n");

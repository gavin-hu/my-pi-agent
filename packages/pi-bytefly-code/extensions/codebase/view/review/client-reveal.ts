/**
 * The review page's reveal: where a row lands when the page brings it into view, the scroll the
 * page itself set, and the room the last screenful needs below its last row.
 *
 * It is its own module because one geometry has three readers: placement, the spy that names the
 * file in view, and the tail spacer that gives the last row somewhere to go. The place owns the
 * cursor; this owns the viewport the cursor moves in. `restoring` outranks the spy on the first
 * paints, and `expectedScroll` marks a scroll the page made — both are state of the page, passed
 * in through the deps interface below and kept by `client.ts`.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import type { ReviewDocument, ReviewNode } from "./client-state.ts";

/** Every file section the page drew, in document order. */
function docSections(doc: ReviewDocument): ReviewNode[] {
	return Array.prototype.slice.call(doc.querySelectorAll(".rv-file")) as ReviewNode[];
}

export interface RevealDeps {
	doc: ReviewDocument;
	win: { requestAnimationFrame(callback: () => void): number };
	currentFile: string | null;
	restoring: boolean;
	expectedScroll: number | null;
	spyFrame: number;
	paintRail(): void;
}

/** The pinned head's height over a section's rows: the head that comes to rest above them. */
export function headHeight(section: ReviewNode | null): number {
	const head = section ? section.querySelector(".rv-file__head") : null;
	return head ? head.offsetHeight : 0;
}

/** The tallest head at this width: a head may wrap, so the band is measured from the tallest. */
export function headBand(doc: ReviewDocument): number {
	let height = 0;
	docSections(doc).forEach(function (section) {
		const measured = headHeight(section);
		if (measured > height) height = measured;
	});
	return height;
}

/** Where a row lands in the main's viewport: one third down the band under its file's head. */
export function readingLine(main: ReviewNode, section: ReviewNode | null): number {
	const READING_LINE = 1 / 3;
	const height = headHeight(section);
	return main.getBoundingClientRect().top + height + (main.clientHeight - height) * READING_LINE;
}

/**
 * Bring a row onto the reading line. With keep, move only when the row has left the band around
 * that line, and then by the least that returns it: reading down a file must not scroll the page
 * on every line it passes. The row lives inside the diff's own overflow box, so scrollIntoView
 * stops at that box; scrolling the main by the measured delta is the one path that lands where
 * the reader looks.
 */
export function reveal(deps: RevealDeps, row: ReviewNode | null, keep?: boolean): void {
	const main = deps.doc.getElementById("rv-main");
	if (!main || !row) return;
	const section = row.closest(".rv-file");
	const line = readingLine(main, section);
	const top = row.getBoundingClientRect().top;
	let target = line;
	if (keep) {
		const band = main.clientHeight - headHeight(section);
		const low = line - band / 4;
		const high = line + band / 4;
		if (top >= low && top <= high) return;
		target = top < low ? low : high;
	}
	main.scrollTop += top - target;
	// A scroll the page made is not a scroll the reader made: the spy must not repaint the
	// rail from the position a jump just set.
	deps.expectedScroll = main.scrollTop;
}

/**
 * The room below the last row that lets it reach the reading line: the scroll box cannot be
 * scrolled past its content, so a row in the last screenful needs somewhere to go. The spacer
 * hangs on the content, because a flex child spends its own padding inside its height.
 */
export function fitTail(deps: { doc: ReviewDocument }): void {
	const READING_LINE = 1 / 3;
	const main = deps.doc.getElementById("rv-main");
	const tail = deps.doc.getElementById("rv-tail");
	if (!main || !tail) return;
	const content = main.scrollHeight - tail.offsetHeight;
	const band = main.clientHeight - headBand(deps.doc);
	tail.style.height = content > main.clientHeight ? Math.max(0, Math.round(band * (1 - READING_LINE))) + "px" : "0px";
}

/**
 * The file the reader is in: the last section whose head reached the reading line. One geometry
 * with placement — the line a jump puts a row on is the line that names the file — so a jump
 * into a new file is not read back as the file it left. Two passes, because the line is measured
 * from the head that will be pinned and the pinned head is the one the line names.
 */
export function fileInView(main: ReviewNode, list: ReviewNode[]): ReviewNode | null {
	let inView = list[0] || null;
	for (let pass = 0; pass < 2; pass++) {
		if (!inView) return null;
		const line = readingLine(main, inView);
		let found = list[0] || null;
		for (let index = 0; index < list.length; index++) {
			const section = list[index];
			if (!section) continue;
			const head = section.querySelector(".rv-file__head");
			const top = head ? head.getBoundingClientRect().top : section.getBoundingClientRect().top;
			if (top <= line) found = section;
			else break;
		}
		if (found === inView) return inView;
		inView = found;
	}
	return inView;
}

export function spy(deps: RevealDeps): void {
	if (deps.restoring) return;
	const main = deps.doc.getElementById("rv-main");
	if (!main) return;
	if (deps.expectedScroll !== null) {
		// The first scroll event after the page's own scroll is the page's, not the reader's. It is
		// spent whether or not it was ours: a suppression kept past its scroll would swallow the
		// reader's next one at the same position.
		const ours = Math.abs(main.scrollTop - deps.expectedScroll) < 2;
		deps.expectedScroll = null;
		if (ours) return;
	}
	const inView = fileInView(main, docSections(deps.doc));
	if (!inView) return;
	const path = inView.getAttribute("data-path");
	if (path !== deps.currentFile) {
		deps.currentFile = path;
		deps.paintRail();
	}
}

export function onScroll(deps: RevealDeps): void {
	if (deps.spyFrame) return;
	deps.spyFrame = deps.win.requestAnimationFrame(function () {
		deps.spyFrame = 0;
		spy(deps);
	});
}

export const REVIEW_REVEAL_JS = [
	headHeight,
	headBand,
	readingLine,
	reveal,
	fitTail,
	fileInView,
	spy,
	onScroll,
	docSections,
]
	.map(pageSource)
	.join("\n\n");

import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode } from "../../../../../../test/helpers/fixtures/review-web.ts";
import { fitTail, fileInView, headBand, headHeight, onScroll, readingLine, reveal, spy } from "./client-reveal.ts";
import type { RevealDeps } from "./client-reveal.ts";

function sectionWithHead(fake: ReturnType<typeof createReviewFake>, path: string, headTop: number, headHeight: number) {
	const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	const head = fakeNode(fake.doc, "div", {
		className: "rv-file__head",
		box: { top: headTop, bottom: headTop + headHeight },
	});
	head.offsetHeight = headHeight;
	section.appendChild(head);
	fake.doc.body.appendChild(section);
	return { section, head };
}

describe("the review reveal geometry", () => {
	test("measure the tallest head and place a row a third down the band under it", () => {
		const fake = createReviewFake();
		const first = sectionWithHead(fake, "a.ts", 0, 30);
		const second = sectionWithHead(fake, "b.ts", 300, 50);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		fake.doc.body.appendChild(main);
		expect(headHeight(first.section)).toBe(30);
		expect(headHeight(second.section)).toBe(50);
		expect(headBand(fake.doc)).toBe(50);
		expect(readingLine(main, first.section)).toBeCloseTo(30 + (600 - 30) / 3);
	});

	test("bring a row onto the reading line and spend the page's own scroll once", () => {
		const fake = createReviewFake();
		const { section } = sectionWithHead(fake, "a.ts", 0, 30);
		const row = fakeNode(fake.doc, "div", { className: "bf-diff-line", box: { top: 300, bottom: 320 } });
		section.appendChild(row);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		main.scrollHeight = 2000;
		fake.doc.body.appendChild(main);
		const deps: RevealDeps & { railPaints: number } = {
			doc: fake.doc,
			win: fake.win,
			currentFile: "a.ts",
			restoring: false,
			expectedScroll: null,
			spyFrame: 0,
			paintRail: () => {
				deps.railPaints += 1;
			},
			railPaints: 0,
		};
		reveal(deps, row, false);
		expect(main.scrollTop).toBeCloseTo(300 - (30 + (600 - 30) / 3));
		expect(deps.expectedScroll).toBe(main.scrollTop);
		// Inside the band around the reading line, a kept move does nothing.
		const before = main.scrollTop;
		reveal(deps, fakeNode(fake.doc, "div", { box: { top: 200, bottom: 220 } }), true);
		expect(main.scrollTop).toBe(before);
		// The page's scroll is spent on the first event even when it was not ours.
		spy(deps);
		expect(deps.expectedScroll).toBeNull();
	});

	test("leave room below the last row only when the content scrolls", () => {
		const fake = createReviewFake();
		sectionWithHead(fake, "a.ts", 0, 40);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		main.scrollHeight = 2000;
		const tail = fakeNode(fake.doc, "div", { id: "rv-tail" });
		tail.offsetHeight = 50;
		fake.doc.body.appendChild(main);
		fake.doc.body.appendChild(tail);
		fitTail({ doc: fake.doc });
		expect(tail.style.height).toBe(Math.round((600 - 40) * (1 - 1 / 3)) + "px");
		main.scrollHeight = 600;
		fitTail({ doc: fake.doc });
		expect(tail.style.height).toBe("0px");
	});

	test("name the file whose head reached the reading line, and repaint the rail once", () => {
		const fake = createReviewFake();
		const a = sectionWithHead(fake, "a.ts", 0, 40);
		const b = sectionWithHead(fake, "b.ts", 400, 40);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		fake.doc.body.appendChild(main);
		expect(fileInView(main, [a.section, b.section])).toBe(a.section);
		const deps = {
			doc: fake.doc,
			win: fake.win,
			currentFile: "a.ts",
			restoring: false,
			expectedScroll: null,
			spyFrame: 0,
			paintRail: () => {
				deps.paints += 1;
			},
			paints: 0,
		};
		// Move b's head above the reading line: the spy adopts it.
		b.head.box.top = 100;
		spy(deps);
		expect(deps.currentFile).toBe("b.ts");
		expect(deps.paints).toBe(1);
		spy(deps);
		expect(deps.paints).toBe(1);
	});

	test("restoring outranks the spy, and onScroll schedules one frame at a time", () => {
		const fake = createReviewFake();
		const { section } = sectionWithHead(fake, "a.ts", 0, 40);
		const main = fakeNode(fake.doc, "main", { id: "rv-main", box: { top: 0, bottom: 600 } });
		main.clientHeight = 600;
		fake.doc.body.appendChild(main);
		const deps = {
			doc: fake.doc,
			win: fake.win,
			currentFile: "other.ts",
			restoring: true,
			expectedScroll: null,
			spyFrame: 0,
			paintRail: () => {
				deps.paints += 1;
			},
			paints: 0,
		};
		spy(deps);
		expect(deps.currentFile).toBe("other.ts");
		deps.restoring = false;
		onScroll(deps);
		onScroll(deps);
		expect(fake.win.frames).toHaveLength(1);
		fake.flushFrames();
		expect(deps.currentFile).toBe("a.ts");
		expect(section.getAttribute("data-path")).toBe("a.ts");
	});
});

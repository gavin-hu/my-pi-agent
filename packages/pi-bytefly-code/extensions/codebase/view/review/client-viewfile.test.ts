import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode } from "../../../../../../test/helpers/fixtures/review-web.ts";
import { landWholeLine, syncViewFile } from "./client-viewfile.ts";
import type { ViewFileDeps } from "./client-viewfile.ts";

function sectionWithLink(fake: ReturnType<typeof createReviewFake>, path: string, href: string) {
	const section = fakeNode(fake.doc, "section", { className: "rv-file", attrs: { "data-path": path } });
	const acts = fakeNode(fake.doc, "span", { className: "rv-file__acts" });
	const link = fakeNode(fake.doc, "a", { attrs: { href: href } });
	acts.appendChild(link);
	section.appendChild(acts);
	fake.doc.body.appendChild(section);
	return { section, link };
}

describe("the whole-file place", () => {
	test("mark the line the address asked for and scroll it into view once", () => {
		const fake = createReviewFake();
		fake.win.location.href = "http://localhost/code/review/1?line=2";
		const panel = fakeNode(fake.doc, "pre", { className: "bf-code--numbered" });
		const rows = ["one", "two"].map((text) => fakeNode(fake.doc, "span", { className: "bf-code__line", text }));
		for (const row of rows) panel.appendChild(row);
		fake.doc.body.appendChild(panel);
		const deps: ViewFileDeps = {
			doc: fake.doc,
			win: fake.win,
			cursor: null,
			viewFileSeeds: {},
			cursorAnchor: () => null,
		};
		landWholeLine(deps);
		expect(rows[0]?.getAttribute("data-at")).toBeNull();
		expect(rows[1]?.getAttribute("data-at")).toBe("true");
		// Nothing asked: nothing marked.
		fake.win.location.href = "http://localhost/code/review/1";
		rows[1]?.removeAttribute("data-at");
		landWholeLine(deps);
		expect(rows[1]?.getAttribute("data-at")).toBeNull();
	});

	test("point each head's whole-file link at the reader's line, and leave other files on their seed", () => {
		const fake = createReviewFake();
		const a = sectionWithLink(fake, "a.ts", "/code/review/new?file=a.ts&whole=1");
		const b = sectionWithLink(fake, "b.ts", "/code/review/new?file=b.ts&whole=1");
		const deps: ViewFileDeps = {
			doc: fake.doc,
			win: fake.win,
			cursor: { path: "a.ts", row: 0 },
			viewFileSeeds: {},
			cursorAnchor: () => ({ side: "new", line: 12 }),
		};
		syncViewFile(deps);
		expect(a.link.getAttribute("href")).toBe("/code/review/new?file=a.ts&whole=1&line=12");
		expect(b.link.getAttribute("href")).toBe("/code/review/new?file=b.ts&whole=1");
		expect(deps.viewFileSeeds).toEqual({
			"a.ts": "/code/review/new?file=a.ts&whole=1",
			"b.ts": "/code/review/new?file=b.ts&whole=1",
		});
		// The seed is read once, so moving the cursor clears the line without losing the whole-file address.
		deps.cursor = null;
		syncViewFile(deps);
		expect(a.link.getAttribute("href")).toBe("/code/review/new?file=a.ts&whole=1");
		// The cursor moves to b: its link follows while a stays at its seed.
		deps.cursor = { path: "b.ts", row: 0 };
		deps.cursorAnchor = () => ({ side: "old", line: 3 });
		syncViewFile(deps);
		expect(a.link.getAttribute("href")).toBe("/code/review/new?file=a.ts&whole=1");
		expect(b.link.getAttribute("href")).toBe("/code/review/new?file=b.ts&whole=1&line=3");
	});
});

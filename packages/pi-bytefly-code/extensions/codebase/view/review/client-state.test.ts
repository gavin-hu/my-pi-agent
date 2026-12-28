import { describe, expect, test } from "bun:test";
import { createReviewFake, fakeNode, reviewHelpers } from "../../../../fixtures/review-web.ts";
import {
	byId,
	commentBody,
	commentsFor,
	draftsOf,
	excerpt,
	nodeList,
	numberedRows,
	pageStateOf,
	railNote,
	reviewedSet,
	rowAnchor,
	rowFor,
	rowText,
	splitPath,
	stateWord,
	toast,
	visibleFiles,
	type ReviewData,
} from "./client-state.ts";

function row(doc: ReturnType<typeof createReviewFake>["doc"], oldNo: string, newNo: string, text: string) {
	const node = fakeNode(doc, "div", { className: "bf-diff-line" });
	const old = fakeNode(doc, "span", { className: "browse-diff-no", text: oldNo });
	const neu = fakeNode(doc, "span", { className: "browse-diff-no", text: newNo });
	const sign = fakeNode(doc, "span", { text: "+" });
	const code = fakeNode(doc, "span", { text: text });
	node.appendChild(old);
	node.appendChild(neu);
	node.appendChild(sign);
	node.appendChild(code);
	return node;
}

describe("the shared review rules", () => {
	test("anchor a row on its new line, else its old, and number only the anchored rows", () => {
		const { doc } = createReviewFake();
		const added = row(doc, "", "12", "const a = 1;");
		const deleted = row(doc, "7", "", "const b = 2;");
		const context = row(doc, "", "", "  }");
		expect(rowAnchor(added)).toEqual({ side: "new", line: 12 });
		expect(rowAnchor(deleted)).toEqual({ side: "old", line: 7 });
		expect(rowAnchor(context)).toBeNull();
		const section = fakeNode(doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		section.appendChild(added);
		section.appendChild(context);
		section.appendChild(deleted);
		expect(numberedRows(section)).toEqual([added, deleted]);
		expect(rowText(added)).toBe("const a = 1;");
	});

	test("find a row by side's line, and fall back to the whole-file numbering", () => {
		const { doc } = createReviewFake();
		const section = fakeNode(doc, "section", { className: "rv-file", attrs: { "data-path": "a.ts" } });
		section.appendChild(row(doc, "4", "5", "new"));
		const whole = fakeNode(doc, "pre", { className: "bf-code--numbered" });
		const line2 = fakeNode(doc, "span", { className: "bf-code__line", text: "two" });
		whole.appendChild(fakeNode(doc, "span", { className: "bf-code__line", text: "one" }));
		whole.appendChild(line2);
		section.appendChild(whole);
		doc.body.appendChild(section);
		expect(rowFor(doc, "a.ts", 5, "new")).not.toBeNull();
		expect(rowFor(doc, "a.ts", 4, "old")).not.toBeNull();
		expect(rowFor(doc, "a.ts", 2, "new")).toBe(line2);
		expect(rowFor(doc, "missing.ts", 1, "new")).toBeNull();
	});

	test("count comments and reviewed files with the rail's one state word", () => {
		const data: ReviewData = {
			files: 2,
			comments: [
				{ id: "c1", rel: "a.ts", line: 1, side: "new", body: "fix", state: "draft" },
				{ id: "c2", rel: "a.ts", line: 2, side: "new", body: "sent", state: "sent" },
				{ id: "c3", rel: "b.ts", line: 1, side: "new", body: "x", state: "draft" },
			],
			reviewed: ["a.ts"],
			limits: { quote: 100, body: 1000 },
		};
		expect(draftsOf(data).map((c) => c.id)).toEqual(["c1", "c3"]);
		expect(reviewedSet(data).has("a.ts")).toBe(true);
		expect(commentsFor(data, "a.ts")).toHaveLength(2);
		expect(commentBody(data, "c2")).toBe("sent");
		expect(commentBody(data, "nope")).toBe("");
		expect(pageStateOf(data, "a.ts", reviewHelpers)).toBe("reviewed");
		expect(pageStateOf(data, "b.ts", reviewHelpers)).toBe("commented");
		expect(pageStateOf(data, "c.ts", reviewHelpers)).toBe("new");
		expect(stateWord("reviewed")).toBe("marked reviewed");
		expect(stateWord("commented")).toBe("no comment");
		expect(railNote(data, "a.ts", reviewHelpers)).toBe("2 comments, marked reviewed");
		expect(railNote(data, "b.ts", reviewHelpers)).toBe("1 comment");
		expect(railNote(data, "c.ts", reviewHelpers)).toBe("no comment");
	});

	test("split a path, shorten an excerpt, and list only visible rails", () => {
		expect(splitPath("packages/a/file.ts")).toEqual({ dir: "packages/a", name: "file.ts" });
		expect(splitPath("file.ts")).toEqual({ dir: "", name: "file.ts" });
		expect(excerpt("  a\n b  ")).toBe("a b");
		expect(excerpt("x".repeat(41))).toBe("x".repeat(39) + "…");
		const { doc } = createReviewFake();
		const shown = fakeNode(doc, "div", { className: "cb-rail-row", attrs: { "data-path": "a.ts" } });
		const hidden = fakeNode(doc, "div", { className: "cb-rail-row", attrs: { "data-path": "b.ts" } });
		hidden.hidden = true;
		doc.body.appendChild(shown);
		doc.body.appendChild(hidden);
		expect(visibleFiles(doc)).toEqual(["a.ts"]);
		expect(byId(doc, "missing")).toBeNull();
		expect(nodeList(doc, ".cb-rail-row")).toHaveLength(2);
	});

	test("toast every message through the bar's clearance and one timer", () => {
		const { doc, win } = createReviewFake();
		const el = fakeNode(doc, "div", { id: "rv-toast" });
		doc.body.appendChild(el);
		let timer = 0;
		let cleared = 0;
		let scheduled: (() => void) | null = null;
		const deps = {
			doc,
			win,
			barClearance: () => 54,
			setTimer: (callback: () => void) => {
				scheduled = callback;
				return ++timer;
			},
			clearTimer: () => {
				cleared += 1;
			},
			toastTimer: 0,
		};
		toast(deps, "Saved");
		expect(el.textContent).toBe("Saved");
		expect(el.getAttribute("data-open")).toBe("true");
		expect(el.style.bottom).toBe("54px");
		expect(cleared).toBe(1);
		expect(deps.toastTimer).toBe(1);
		const close = scheduled as (() => void) | null;
		if (close) close();
		expect(el.getAttribute("data-open")).toBe("false");
	});
});

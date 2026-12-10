/**
 * The markdown link rule: what a link points at, and the anchors a page answers.
 *
 * Two surfaces read it — the doc gate and the landing door — so its cases are the ones both depend
 * on: the shapes that resolve to a repository path, the shapes that deliberately do not, and the two
 * rebuilds the door compares with.
 */

import { describe, expect, test } from "bun:test";
import { anchorsIn, headingAnchor, linksIn, resolveDocLink, rewrittenTarget, withoutTargets } from "./markdown.ts";

describe("linksIn", () => {
	test("splits a destination into its path and its anchor, and keeps the offset a rebuild needs", () => {
		const text = "see [the page](../README.md#what-a-change-costs) and [here](#top)";
		const [first, second] = linksIn(text);
		expect(first).toMatchObject({
			link: "../README.md#what-a-change-costs",
			target: "../README.md",
			anchor: "what-a-change-costs",
		});
		expect(second).toMatchObject({ link: "#top", target: "", anchor: "top" });
		// The offset is where the destination starts, which is what a rebuild slices at.
		expect(text.slice(first?.at ?? 0).startsWith(first?.link ?? "")).toBe(true);
	});

	test("reads a link whose label holds a space, and one whose label holds brackets", () => {
		expect(linksIn("[the plan file](../plans/x.md)").map((link) => link.target)).toEqual(["../plans/x.md"]);
		expect(linksIn("[`a` and `b`](./x.ts)").map((link) => link.target)).toEqual(["./x.ts"]);
	});

	test("leaves a bare URL alone: it is a link, and it resolves to no path here", () => {
		const [link] = linksIn("[upstream](https://example.com/x)");
		expect(link?.target).toBe("https://example.com/x");
		expect(resolveDocLink("", link?.target ?? "")).toBeUndefined();
	});
});

describe("resolveDocLink", () => {
	test("answers a repo-relative path for a link that stays inside the repository", () => {
		expect(resolveDocLink("lib/surface", "./web/README.md")).toBe("lib/surface/web/README.md");
		expect(resolveDocLink("", "./lib/host/tool-schema.ts")).toBe("lib/host/tool-schema.ts");
		expect(resolveDocLink("", "./.github/workflows/publish.yml")).toBe(".github/workflows/publish.yml");
	});

	test("answers undefined for an escape past the root, and for a path that names no file", () => {
		expect(resolveDocLink("lib", "../../outside.md")).toBeUndefined();
		expect(resolveDocLink("", "lib/x.ts")).toBeUndefined();
		expect(resolveDocLink("docs", "#anchor")).toBeUndefined();
	});
});

describe("withoutTargets", () => {
	test("blanks the path and keeps the anchor, so two files compare on prose and heading", () => {
		expect(withoutTargets("see [a](./one.ts) and [b](./two.ts#k)")).toBe("see [a]() and [b](#k)");
	});

	test("two changelogs that differ only in which file a link names read the same", () => {
		const before = "- `lib`: a landing runs the verb ([`lib/tool-schema.ts`](./lib/tool-schema.ts))\n";
		const after = "- `lib`: a landing runs the verb ([`lib/tool-schema.ts`](./lib/host/tool-schema.ts))\n";
		expect(withoutTargets(before)).toBe(withoutTargets(after));
	});

	test("a restyled label still reads differently, so blanking the path does not excuse prose", () => {
		expect(withoutTargets("- [one](./a.ts)")).not.toBe(withoutTargets("- [two](./a.ts)"));
	});
});

describe("rewrittenTarget", () => {
	test("rewrites every link that named the old path, each anchor kept", () => {
		expect(rewrittenTarget("a [x](./old.ts) b [y](./old.ts#k) c [z](./other.ts)", "./old.ts", "./new.ts")).toBe(
			"a [x](./new.ts) b [y](./new.ts#k) c [z](./other.ts)",
		);
	});

	test("leaves a link that names a different path, and one with no path, exactly as they were", () => {
		const text = "[a](./old.tsx) [b](#top) [c](./old.ts)";
		expect(rewrittenTarget(text, "./old.ts", "./new.ts")).toBe("[a](./old.tsx) [b](#top) [c](./new.ts)");
	});
});

describe("anchorsIn", () => {
	test("hyphenates each space, so an em dash between words leaves two", () => {
		// GitHub replaces every space, it does not collapse a run of them.
		expect(headingAnchor("`price` — cost calculation")).toBe("price--cost-calculation");
	});

	test("suffixes a repeated heading, and reads no heading inside a fence", () => {
		const text = ["# Same", "", "## Same", "", "```", "# Not a heading", "```", "", "# Third"].join("\n");
		expect([...anchorsIn(text)]).toEqual(["same", "same-1", "third"]);
	});
});

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { formatCwd } from "../../../lib/base/path.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { WHERE_LABEL, whereLine, whereVisible } from "./format.ts";

/** The directory a worktree session sits in: three levels under home, so the ladder has room. */
const WORKTREE = "/home/u/repo/my-pi-agent/.pi/worktrees/where-rail";

/** The line's text, without the ink the terminal would draw. */
const text = (line: string): string => stripTerminalSequences(line);

describe("whether the rail draws", () => {
	test("stays quiet at the main checkout's own root", () => {
		// The footer's chips already name that place, so a row restating it is a row nobody reads.
		expect(whereVisible("/home/u/repo/project", "/home/u/repo/project")).toBe(false);
	});

	test("speaks in a linked worktree, which is the case it exists for", () => {
		expect(whereVisible(WORKTREE, "/home/u/repo/my-pi-agent")).toBe(true);
	});

	test("speaks in a subdirectory of the checkout", () => {
		expect(whereVisible("/home/u/repo/project/docs", "/home/u/repo/project")).toBe(true);
	});

	test("speaks when nothing could name the checkout", () => {
		// No repository, or a read that failed: the path is then the only place fact on screen.
		expect(whereVisible("/tmp/scratch", undefined)).toBe(true);
	});
});

describe("the rail's line", () => {
	test("draws the label, a separator, and the path", () => {
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, 120))).toBe(
			`Where · ~/repo/my-pi-agent/.pi/worktrees/where-rail`,
		);
	});

	test("steps the path down as the row narrows, keeping its tail", () => {
		// Wide enough for the whole path, then the two forms `formatCwd` states, then a clip.
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, 120))).toContain(
			"~/repo/my-pi-agent/.pi/worktrees/where-rail",
		);
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, 46))).toBe("Where · …/worktrees/where-rail");
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, 28))).toBe("Where · where-rail");
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, 16))).toBe("Where · where-r…");
	});

	test("takes its middle form from the shared ladder, so the two cannot drift", () => {
		// The rail does not spell `…/worktrees/where-rail` itself: it draws whatever
		// `formatCwd` calls level 1, at the width that form exactly fills. A change to the
		// ladder then fails here as well as in its own suite, rather than leaving this rail
		// printing a form the ladder no longer has.
		const middle = formatCwd(WORKTREE, "/home/u", 1);
		const width = visibleWidth("Where · ") + visibleWidth(middle);
		expect(text(whereLine(WORKTREE, "/home/u", fakeTheme, width))).toBe(`Where · ${middle}`);
		expect(middle).toBe("…/worktrees/where-rail");
	});

	test("never exceeds the width it was given", () => {
		for (const width of [8, 12, 20, 28, 46, 80, 120]) {
			expect(visibleWidth(whereLine(WORKTREE, "/home/u", fakeTheme, width)), `${width}`).toBeLessThanOrEqual(width);
		}
	});

	test("measures wide characters as columns, not as characters", () => {
		const cwd = "/home/u/repo/項目項目";
		for (const width of [12, 20, 30, 60]) {
			expect(visibleWidth(whereLine(cwd, "/home/u", fakeTheme, width)), `${width}`).toBeLessThanOrEqual(width);
		}
		expect(text(whereLine(cwd, "/home/u", fakeTheme, 60))).toContain("項目項目");
	});

	test("prints the absolute path when no home is known", () => {
		expect(text(whereLine("/var/log/nginx", undefined, fakeTheme, 80))).toBe("Where · /var/log/nginx");
	});

	test("keeps the label while the path clips", () => {
		const line = whereLine(WORKTREE, "/home/u", fakeTheme, 9);
		expect(visibleWidth(line)).toBeLessThanOrEqual(9);
		expect(text(line).startsWith(WHERE_LABEL)).toBe(true);
	});
});

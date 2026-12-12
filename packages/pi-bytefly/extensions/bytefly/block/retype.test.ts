/**
 * `retypeCall`: the one rule that shapes a call line.
 *
 * The frame owns it (see `component.ts`), and it is separate from `block.test.ts` because
 * it is a capability of its own — a pure transform over the strings Pi's renderers
 * produced, with no frame, rail, or memo in sight. The cases that matter are the ones the
 * frame cannot see: a subject that paints itself, a run that does not, a theme whose
 * title token is not the accent, and a line that never names its tool.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, Text } from "@earendil-works/pi-tui";
import { BOLD_SGR, distinctTitleTheme, fakeTheme, ROLE_SGR, roleSgrTheme } from "../../../../../test/helpers/fakes.ts";
import { retypeCall, toolBlockLines } from "./component.ts";
import { callFallback } from "./fallback.ts";

/** An OSC 8 hyperlink around `text`, as Pi's `renderToolPath` wraps a path. */
const linked = (text: string, url = "file:///repo/src/a.ts") => `\u001b]8;;${url}\u0007${text}\u001b]8;;\u0007`;

describe("retypeCall", () => {
	test("spends the accent on the name and the subject role after it", () => {
		const line = `${roleSgrTheme.fg("toolTitle", "read")} ${roleSgrTheme.fg("accent", "src/a.ts")}`;
		const [retyped = ""] = retypeCall([line], "read", roleSgrTheme);
		expect(retyped).toContain(`${ROLE_SGR.accent}read`);
		expect(retyped).toContain(`${ROLE_SGR.other}src/a.ts`);
		expect(retyped).not.toContain(`${ROLE_SGR.accent}src/a.ts`);
	});

	test("retypes a continuation line, which is still the call", () => {
		const head = `${roleSgrTheme.fg("toolTitle", "edit")} ${roleSgrTheme.fg("accent", "src/a.ts")}`;
		const [, path = ""] = retypeCall([head, roleSgrTheme.fg("accent", "src/a/long/path.ts")], "edit", roleSgrTheme);
		expect(path).toContain(`${ROLE_SGR.other}src/a/long/path.ts`);
		expect(path).not.toContain(ROLE_SGR.accent);
	});

	test("keeps every wrapped fragment of a shell command in the subject role", () => {
		// The wrap re-emits a run as one combined SGR, which no opening can be swapped
		// inside, so a wrapped tail is repainted whole.
		const args = Array.from({ length: 12 }, (_, i) => `arg${i}`).join(" ");
		const wrapped = new Text(roleSgrTheme.fg("toolTitle", roleSgrTheme.bold(`$ ${args}`)), 0, 0).render(24);
		const [head = "", ...tail] = retypeCall(wrapped, "bash", roleSgrTheme);
		expect(stripTerminalSequences(head)).toContain("bash");
		expect(tail.length).toBeGreaterThan(0);
		for (const line of tail) {
			expect(line).toContain(ROLE_SGR.other);
			expect(line).not.toContain(ROLE_SGR.accent);
		}
	});

	test("rewrites a shell prompt and splits its one run at the name", () => {
		// Pi paints `$ cmd` as a single `toolTitle` run, so there is no opening to swap:
		// the run ends at the name, which is also what ends its bold.
		const [line = ""] = retypeCall([roleSgrTheme.bold("$ ls")], "bash", roleSgrTheme);
		expect(line).toBe(`${BOLD_SGR.open}bash ${BOLD_SGR.close}${ROLE_SGR.other}ls${BOLD_SGR.close}`);
	});

	test("retypes a shell command where the title token has its own colour", () => {
		const titled = distinctTitleTheme.fg("toolTitle", distinctTitleTheme.bold("$ ls"));
		const [line = ""] = retypeCall([titled], "bash", distinctTitleTheme);
		expect(line).toContain(`${ROLE_SGR.ownTitle}${BOLD_SGR.open}bash`);
		expect(line).toContain(`${ROLE_SGR.other}ls`);
	});

	test("keeps a linked path's hyperlink and a range's own role", () => {
		// A subject's paint is the block's business; a hyperlink and a `warning` range are
		// what the base drew, so the opening is swapped and nothing else.
		const range = `${ROLE_SGR.other}:1-8`;
		const line = `${roleSgrTheme.fg("toolTitle", "read")} ${linked(roleSgrTheme.fg("accent", "src/a.ts"))}${range}`;
		const [retyped = ""] = retypeCall([line], "read", roleSgrTheme);
		expect(retyped).toContain("\u001b]8;;file:///repo/src/a.ts\u0007");
		expect(retyped).toContain(`${ROLE_SGR.other}src/a.ts`);
		expect(retyped).toContain(range);
	});

	test("leaves a line that does not name its tool alone", () => {
		// Pi's compact `read` form for a skill opens `[skill]`, not with the name.
		const skill = roleSgrTheme.fg("accent", "[skill] deep-research");
		expect(retypeCall([skill], "read", roleSgrTheme)).toEqual([skill]);
	});

	test("is a no-op on a line the kit already drew", () => {
		const line = callFallback("foo", { query: "retry" }, roleSgrTheme, false);
		expect(retypeCall([line], "foo", roleSgrTheme)).toEqual([line]);
	});

	test("rewrites the prompt with no theme, and leaves an unpainted line alone", () => {
		expect(retypeCall(["$ bun run check"], "bash")).toEqual(["bash bun run check"]);
		expect(retypeCall(["> Get-ChildItem"], "powershell")).toEqual(["powershell Get-ChildItem"]);
		expect(retypeCall(["read src/a.ts"], "read", fakeTheme)).toEqual(["read src/a.ts"]);
	});

	test("sanitizes the name it writes, and returns nothing for no lines", () => {
		expect(retypeCall(["$ ls"], "ba\u0007sh")).toEqual(["ba sh ls"]);
		expect(retypeCall([], "read", roleSgrTheme)).toEqual([]);
	});
});

describe("the path a call names", () => {
	/** One call line as the base draws it: the name, then the linked subject Pi was given. */
	const callLine = (name: string, subject: string, url?: string) =>
		`${roleSgrTheme.fg("toolTitle", name)} ${url === undefined ? roleSgrTheme.fg("accent", subject) : linked(roleSgrTheme.fg("accent", subject), url)}`;

	const frame = (line: string, options: Parameters<typeof toolBlockLines>[3], width = 80) =>
		toolBlockLines(new Text(line, 0, 0), width, 0, { headline: true, theme: roleSgrTheme, ...options })[0] ?? "";

	test("draws the argument relative to the session's cwd and keeps its link", () => {
		// The very case the card was written for: the row sits in that repository, so the prefix
		// buys nothing — and the link still targets the absolute path, because that is the file.
		const absolute = "/repo/src/a.ts";
		const head = frame(callLine("read", absolute, "file:///repo/src/a.ts"), {
			toolName: "read",
			path: absolute,
			cwd: "/repo",
		});
		expect(stripTerminalSequences(head)).toBe("read src/a.ts");
		expect(head).toContain("\u001b]8;;file:///repo/src/a.ts\u0007");
	});

	test("leaves a path the cwd does not hold exactly as the base drew it", () => {
		const outside = "/tmp/a.ts";
		const drawn = callLine("read", outside);
		const head = frame(drawn, { toolName: "read", path: outside, cwd: "/repo" });
		expect(stripTerminalSequences(head)).toBe("read /tmp/a.ts");
	});

	test("touches nothing when the tool names no path: a shell command is not one", () => {
		// The keys decide, not the text: a command that happens to contain an absolute path ran it.
		const head = frame(callLine("bash", "ls /repo/src/a.ts"), { toolName: "bash" });
		expect(stripTerminalSequences(head)).toBe("bash ls /repo/src/a.ts");
	});
});

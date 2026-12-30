/**
 * The pure shell-command detection: a routed command is found across segments, assignments, wrappers
 * and shell bodies; an inline interpreter is found by its flags without mistaking scripts or quoted
 * text for one.
 */

import { describe, expect, test } from "bun:test";
import { CODE_TOOL, GIT_TOOL, WORKTREE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { inlineInterpreterOfCommand, routedCommandOf } from "./command.ts";

describe("routedCommandOf", () => {
	test("finds the first routed command across segments, wrappers and assignments", () => {
		expect(routedCommandOf("git status")?.route.tool).toBe(GIT_TOOL);
		expect(routedCommandOf("git status")?.action).toBe("status");
		expect(routedCommandOf("git -C repo diff --stat")?.action).toBe("diff");
		expect(routedCommandOf("cd repo && git status")?.action).toBe("status");
		expect(routedCommandOf("git worktree list")?.route.tool).toBe(WORKTREE_TOOL);
		expect(routedCommandOf("codegraph query auth")?.route.tool).toBe(CODE_TOOL);
		expect(routedCommandOf("codegraph query auth")?.action).toBe("search");
		expect(routedCommandOf("FOO=1 git status")?.action).toBe("status");
		expect(routedCommandOf("sudo -u root git status")?.action).toBe("status");
		expect(routedCommandOf("sh -c 'git status'")?.action).toBe("status");
		expect(routedCommandOf("(git status)")?.action).toBe("status");
	});

	test("leaves unowned commands, quoted text and heredoc bodies alone", () => {
		for (const command of [
			"git branch",
			'echo "git status"',
			"cat <<EOF\ngit status\nEOF",
			"codegraph init",
		]) {
			expect(routedCommandOf(command), command).toBeUndefined();
		}
	});
});

describe("inlineInterpreterOfCommand", () => {
	test("recognises inline interpreter flags and wrapped commands", () => {
		for (const command of [
			"python -c 'print(1)'",
			"python3.12 -c 'print(1)'",
			"node -e '1'",
			"bun --eval '1'",
			"deno eval '1'",
			"ruby -e 'puts 1'",
			"php -r 'echo 1;'",
			"tsx -e '1'",
			"sudo python -c 'print(1)'",
			"env NODE_ENV=test node -e '1'",
			"sh -c 'node -e 1'",
			"cd repo && python -c 1",
			"echo ok | python -",
		]) {
			expect(inlineInterpreterOfCommand(command), command).toBeDefined();
		}
	});

	test("leaves scripts, tool commands, quoted text and heredoc bodies alone", () => {
		for (const command of [
			"python script.py",
			"node build.js",
			"bun test",
			"node --version",
			'echo "python -c 1"',
			"cat <<EOF\npython -c 1\nEOF",
			"python -m pytest",
		]) {
			expect(inlineInterpreterOfCommand(command), command).toBeUndefined();
		}
	});
});

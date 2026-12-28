import { describe, expect, test } from "bun:test";
import { toGitStructured } from "./result.ts";

describe("git structuredContent", () => {
	test("mirrors the action, argv and exit code", () => {
		expect(toGitStructured({ action: "status", argv: ["status", "--short", "--branch"], exitCode: 0 })).toEqual({
			action: "status",
			argv: ["status", "--short", "--branch"],
			exitCode: 0,
		});
	});

	test("mirrors stdout on success and the failure detail on a rejected call", () => {
		expect(toGitStructured({ action: "status", argv: ["status"], exitCode: 0, output: "M file.ts" })).toEqual({
			action: "status",
			argv: ["status"],
			exitCode: 0,
			output: "M file.ts",
		});
		expect(toGitStructured({ action: "status", argv: [], exitCode: 1, error: "fatal: not a repository" })).toEqual({
			action: "status",
			argv: [],
			exitCode: 1,
			error: "fatal: not a repository",
		});
	});

	test("mirrors the recovery hint when one was reported", () => {
		expect(
			toGitStructured({
				action: "push",
				argv: ["push", "origin", "main:main"],
				exitCode: 1,
				error: "stale info",
				hint: "read the remote sha again",
			}),
		).toEqual({
			action: "push",
			argv: ["push", "origin", "main:main"],
			exitCode: 1,
			error: "stale info",
			hint: "read the remote sha again",
		});
	});

	test("carries the moved ref only when one was reported", () => {
		expect(
			toGitStructured({
				action: "commit",
				argv: ["commit", "-m", "msg", "--", "file.ts"],
				exitCode: 0,
				sha: "abc123",
			}),
		).toEqual({
			action: "commit",
			argv: ["commit", "-m", "msg", "--", "file.ts"],
			exitCode: 0,
			sha: "abc123",
		});
		expect(toGitStructured({ action: "branch", argv: ["branch", "feature"], exitCode: 0, branch: "feature" })).toEqual({
			action: "branch",
			argv: ["branch", "feature"],
			exitCode: 0,
			branch: "feature",
		});
	});
});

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

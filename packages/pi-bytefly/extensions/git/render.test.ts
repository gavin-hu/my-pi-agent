/**
 * The git result block and model text: the result body carries only new facts, so
 * the command line the caller typed is never restated as `$ git <argv>`.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { renderGitResult } from "./render.ts";
import { formatGitResult, type GitDetails } from "./tool.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

function draw(details: GitDetails, expanded = false): readonly string[] {
	const component = renderGitResult({ content: [{ type: "text", text: "" }], details }, { expanded }, theme, {
		lastComponent: undefined,
		state: undefined,
		invalidate: () => {},
	});
	return component.render(80);
}

describe("git result grammar", () => {
	test("draws moved-ref badges without restating the call line", () => {
		const lines = draw({
			action: "commit",
			argv: ["commit", "-m", "Hold the rubric"],
			exitCode: 0,
			sha: "abcdef1234567",
			branch: "main",
		});
		expect(lines).toEqual(["branch main · commit abcdef1"]);
		expect(lines.join("\n")).not.toContain("$ git");
		expect(lines.join("\n")).not.toContain("(no output)");
	});

	test("draws stdout rows with no command line above them", () => {
		const lines = draw({
			action: "status",
			argv: ["status", "--short", "--branch"],
			exitCode: 0,
			output: " M file.ts\n?? new.ts",
		});
		expect(lines).toEqual(["M file.ts", "?? new.ts"]);
		expect(lines.join("\n")).not.toContain("$ git");
	});

	test("draws (no output) only when a success has no badges or stdout", () => {
		const lines = draw({ action: "status", argv: ["status"], exitCode: 0 });
		expect(lines).toEqual(["(no output)"]);
	});

	test("model-facing text keeps stdout or the failure detail alone", () => {
		expect(formatGitResult({ stdout: " M file.ts\n", stderr: "", code: 0 })).toEqual({
			text: " M file.ts",
			isError: false,
		});
		expect(formatGitResult({ stdout: "", stderr: "", code: 0 })).toEqual({
			text: "(no output)",
			isError: false,
		});
		expect(formatGitResult({ stdout: "", stderr: "fatal: not a repository\n", code: 128 })).toEqual({
			text: "fatal: not a repository",
			isError: true,
		});
	});
});

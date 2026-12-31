import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { resolveJobCwd } from "./client.ts";

const base = resolve("/repo/worktree");

describe("resolveJobCwd", () => {
	test("defaults to the effective workspace root", () => {
		expect(resolveJobCwd(base, undefined)).toBe(base);
		expect(resolveJobCwd(base, "")).toBe(base);
	});

	test("resolves a relative cwd from the effective workspace root", () => {
		expect(resolveJobCwd(base, "sub")).toBe(join(base, "sub"));
		expect(resolveJobCwd(base, join("..", "other"))).toBe(resolve(base, "../other"));
	});

	test("keeps an absolute cwd as given for the guard to refuse or accept", () => {
		expect(resolveJobCwd(base, "/elsewhere")).toBe(resolve("/elsewhere"));
	});
});

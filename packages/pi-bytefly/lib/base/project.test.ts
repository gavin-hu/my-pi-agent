/**
 * The pure readiness model: each unmet fact produces one door, a clean project produces no blockers,
 * and contributed rows join the base checklist without base naming their owners.
 */

import { describe, expect, test } from "bun:test";
import { evaluateReadiness, type ProjectFacts } from "./project.ts";

const CLEAN: ProjectFacts = {
	repo: { kind: "repo", branch: "main", defaultBranch: "main" },
	instructions: "/repo/AGENTS.md",
	check: { command: "bun run check", source: "project.check", recorded: true },
	look: { theme: "bytefly-warm", explicitTheme: true },
	price: { currency: "USD" },
};

describe("evaluateReadiness", () => {
	test("a clean project has rows and no blockers", () => {
		const readiness = evaluateReadiness(CLEAN);
		expect(readiness.blockers).toEqual([]);
		expect(readiness.items.map((item) => item.id)).toEqual(["git", "agents", "verify", "look", "price"]);
	});

	test("a bare directory asks for git and an instruction file, while a missing check stays unknown", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			repo: { kind: "none" },
			instructions: undefined,
			check: undefined,
			look: { explicitTheme: false },
		});
		expect(readiness.blockers.map((item) => [item.id, item.action])).toEqual([
			["git", "git-init"],
			["agents", "init-instructions"],
		]);
		expect(readiness.items.find((item) => item.id === "verify")).toMatchObject({
			state: "unknown",
			action: "provide-check",
			detail: "no check command found",
		});
	});

	test("a host without git on PATH asks for the install once", () => {
		const readiness = evaluateReadiness({ ...CLEAN, repo: { kind: "no-git" } });
		expect(readiness.blockers.map((item) => [item.id, item.action])).toEqual([["git", "git-install"]]);
		expect(readiness.items.find((item) => item.id === "git")?.detail).toBe("git is not installed or not on PATH");
	});

	test("names the git failure when the binary exists but cannot run", () => {
		const readiness = evaluateReadiness({ ...CLEAN, repo: { kind: "no-git", reason: "spawn git ENOENT" } });
		expect(readiness.items.find((item) => item.id === "git")?.detail).toBe("git could not run: spawn git ENOENT");
	});

	test("an unborn repository asks for a commit, and a master default is named", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			repo: { kind: "repo", branch: "master", defaultBranch: "master" },
		});
		expect(readiness.blockers).toEqual([]);
		expect(readiness.items[0]?.detail).toBe("repository · master");
		expect(evaluateReadiness({ ...CLEAN, repo: { kind: "unborn", branch: "main" } }).blockers[0]?.action).toBe(
			"git-commit",
		);
	});

	test("a detected manifest check is unknown until recorded, not a blocker", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			check: { command: "bun run check", source: "package.json", recorded: false },
		});
		const verify = readiness.items.find((item) => item.id === "verify");
		expect(verify?.state).toBe("unknown");
		expect(verify?.action).toBe("set-check");
		expect(verify?.detail).toContain("detected, not recorded");
		expect(readiness.blockers).toEqual([]);
	});

	test("merges a contributed row between verify and look", () => {
		const readiness = evaluateReadiness(CLEAN, [{ id: "team", state: "ok", detail: "card & team active" }]);
		expect(readiness.items.map((item) => item.id)).toEqual(["git", "agents", "verify", "team", "look", "price"]);
	});

	test("shows the look default while keeping explicit settings visible", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			look: { theme: "bytefly-warm", explicitTheme: false },
		});
		expect(readiness.items.find((item) => item.id === "look")?.detail).toContain("default");
		expect(readiness.items.find((item) => item.id === "look")?.action).toBeUndefined();
		expect(readiness.items.find((item) => item.id === "price")?.action).toBeUndefined();
	});
});

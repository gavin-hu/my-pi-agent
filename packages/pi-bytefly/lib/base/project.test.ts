/**
 * The pure readiness model: each unmet fact produces one door, a clean project produces no blockers,
 * and team rows are skipped when the pack is absent.
 */

import { describe, expect, test } from "bun:test";
import { evaluateReadiness, type ProjectFacts } from "./project.ts";

const CLEAN: ProjectFacts = {
	repo: { kind: "repo", branch: "main", defaultBranch: "main" },
	instructions: "/repo/AGENTS.md",
	check: { command: "bun run check", source: "team.land.gate", recorded: true },
	team: { installed: true, active: true },
	look: { theme: "bytefly-warm", explicitTheme: true },
	price: { currency: "USD" },
};

describe("evaluateReadiness", () => {
	test("a clean project has rows and no blockers", () => {
		const readiness = evaluateReadiness(CLEAN);
		expect(readiness.blockers).toEqual([]);
		expect(readiness.items.map((item) => item.id)).toEqual(["git", "agents", "verify", "team", "look", "price"]);
	});

	test("a bare directory asks for git and an instruction file, while a missing check stays unknown", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			repo: { kind: "none" },
			instructions: undefined,
			check: undefined,
			team: { installed: true, active: false },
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
		expect(readiness.items.find((item) => item.id === "team")?.state).toBe("unknown");
	});

	test("a host without git on PATH asks for the install without a second team blocker", () => {
		const readiness = evaluateReadiness({
			...CLEAN,
			repo: { kind: "no-git" },
			team: { installed: true, active: false },
		});
		expect(readiness.blockers.map((item) => [item.id, item.action])).toEqual([["git", "git-install"]]);
		expect(readiness.items.find((item) => item.id === "git")?.detail).toBe("git is not installed or not on PATH");
		expect(readiness.items.find((item) => item.id === "team")).toMatchObject({
			state: "unknown",
			detail: "needs git on PATH",
			action: "git-install",
		});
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

	test("skips the team row when the pack is not installed", () => {
		const readiness = evaluateReadiness({ ...CLEAN, team: undefined });
		expect(readiness.items.some((item) => item.id === "team")).toBe(false);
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

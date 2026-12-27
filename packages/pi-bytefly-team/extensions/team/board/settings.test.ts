import { describe, expect, test } from "bun:test";
import {
	DEFAULT_LANDING_MODE,
	DEFAULT_LOCK_WAIT_MS,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WORKTREE_REQUIRED,
	MAX_LOCK_WAIT_MS,
	MIN_LOCK_WAIT_MS,
	normalizeLandingMode,
	normalizeTeamConfig,
	normalizeWorktreeConfig,
} from "./settings.ts";

describe("team.land.mode", () => {
	test("defaults to auto", () => {
		expect(DEFAULT_LANDING_MODE).toBe("auto");
		expect(DEFAULT_TEAM_CONFIG.land.mode).toBe("auto");
	});

	test("accepts auto, remote, and local", () => {
		for (const mode of ["auto", "remote", "local"] as const) expect(normalizeLandingMode(mode)).toBe(mode);
	});

	test("an unknown or non-string word falls back to auto rather than keeping a broken value", () => {
		expect(normalizeLandingMode("origin")).toBe("auto");
		expect(normalizeLandingMode("")).toBe("auto");
		expect(normalizeLandingMode(5)).toBe("auto");
		expect(normalizeLandingMode("elsewhere", "local")).toBe("auto");
	});

	test("a missing key keeps the base it was layered over", () => {
		expect(normalizeLandingMode(undefined, "local")).toBe("local");
		expect(normalizeLandingMode(undefined, "remote")).toBe("remote");
	});

	test("normalizeTeamConfig reads land.mode over the base leaf by leaf and ignores a retired gate leaf", () => {
		const base = normalizeTeamConfig({ land: { gate: "bun run check", mode: "local" } });
		expect(base.land).toEqual({ mode: "local" });

		const overridden = normalizeTeamConfig({ land: { mode: "remote" } }, base);
		expect(overridden.land).toEqual({ mode: "remote" });

		const broken = normalizeTeamConfig({ land: { mode: "elsewhere" } }, base);
		expect(broken.land).toEqual({ mode: "auto" });
	});
});

describe("team.lock.waitMs", () => {
	test("defaults to 750 and clamps to 50..10000", () => {
		expect(DEFAULT_LOCK_WAIT_MS).toBe(750);
		expect(DEFAULT_TEAM_CONFIG.lock.waitMs).toBe(750);
		expect(normalizeTeamConfig({ lock: { waitMs: 10 } }).lock.waitMs).toBe(MIN_LOCK_WAIT_MS);
		expect(normalizeTeamConfig({ lock: { waitMs: 999_999 } }).lock.waitMs).toBe(MAX_LOCK_WAIT_MS);
		expect(normalizeTeamConfig({ lock: { waitMs: "soon" } }).lock.waitMs).toBe(750);
	});

	test("reads lock.waitMs over the base leaf by leaf", () => {
		const base = normalizeTeamConfig({ lock: { waitMs: 2000 } });
		expect(base.lock.waitMs).toBe(2000);
		expect(normalizeTeamConfig({}, base).lock.waitMs).toBe(2000);
		expect(normalizeTeamConfig({ lock: { waitMs: 500 } }, base).lock.waitMs).toBe(500);
	});
});

describe("team.worktree.required", () => {
	test("defaults to off so a solo board in the checkout keeps working", () => {
		expect(DEFAULT_WORKTREE_REQUIRED).toBe(false);
		expect(DEFAULT_TEAM_CONFIG.worktree.required).toBe(false);
	});

	test("only the literal true turns it on; anything else normalizes to false", () => {
		expect(normalizeWorktreeConfig({ required: true })).toEqual({ required: true });
		for (const other of [false, "true", 1, null, {}]) {
			expect(normalizeWorktreeConfig({ required: other })).toEqual({ required: false });
		}
	});

	test("a missing or non-object key keeps the base", () => {
		expect(normalizeWorktreeConfig(undefined, { required: true })).toEqual({ required: true });
		expect(normalizeWorktreeConfig({}, { required: true })).toEqual({ required: true });
		expect(normalizeWorktreeConfig("yes", { required: true })).toEqual({ required: true });
	});

	test("normalizeTeamConfig reads worktree.required over the base leaf by leaf", () => {
		const on = normalizeTeamConfig({ worktree: { required: true } });
		expect(on.worktree).toEqual({ required: true });
		expect(on.land).toEqual(DEFAULT_TEAM_CONFIG.land);
		const kept = normalizeTeamConfig({ land: { mode: "local" } }, on);
		expect(kept.worktree).toEqual({ required: true });
		expect(kept.land.mode).toBe("local");
	});
});

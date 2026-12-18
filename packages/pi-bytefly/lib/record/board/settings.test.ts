import { describe, expect, test } from "bun:test";
import { DEFAULT_LANDING_MODE, DEFAULT_TEAM_CONFIG, normalizeLandingMode, normalizeTeamConfig } from "./settings.ts";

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

	test("normalizeTeamConfig reads land.mode over the base leaf by leaf", () => {
		const base = normalizeTeamConfig({ land: { gate: "bun run check", mode: "local" } });
		expect(base.land).toEqual({ gate: "bun run check", mode: "local" });

		const overridden = normalizeTeamConfig({ land: { mode: "remote" } }, base);
		expect(overridden.land).toEqual({ gate: "bun run check", mode: "remote" });

		const broken = normalizeTeamConfig({ land: { mode: "elsewhere" } }, base);
		expect(broken.land).toEqual({ gate: "bun run check", mode: "auto" });
	});
});

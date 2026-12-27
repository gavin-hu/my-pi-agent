import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, normalizeConfig } from "./config.ts";

describe("rewind config", () => {
	test("returns the base when the section is absent", () => {
		expect(normalizeConfig(undefined, DEFAULT_CONFIG)).toBe(DEFAULT_CONFIG);
	});

	test("clamps max to 1..1000 and ignores non-numbers", () => {
		expect(normalizeConfig({ max: 0 }, DEFAULT_CONFIG).max).toBe(1);
		expect(normalizeConfig({ max: 1001 }, DEFAULT_CONFIG).max).toBe(1000);
		expect(normalizeConfig({ max: "12" }, DEFAULT_CONFIG).max).toBe(12);
		expect(normalizeConfig({ max: "nope" }, DEFAULT_CONFIG).max).toBe(DEFAULT_CONFIG.max);
	});

	test("accepts namespaces under refs/pi and strips trailing slashes", () => {
		expect(normalizeConfig({ refNamespace: "refs/pi/rewind/" }, DEFAULT_CONFIG).refNamespace).toBe(
			"refs/pi/rewind",
		);
		expect(normalizeConfig({ refNamespace: "refs/pi/custom_area" }, DEFAULT_CONFIG).refNamespace).toBe(
			"refs/pi/custom_area",
		);
	});

	test("falls back for namespaces outside refs/pi and malformed segments", () => {
		for (const value of [
			"refs/heads",
			"refs/tags",
			"refs/pi",
			"refs/pi/",
			"refs/pi/../heads",
			"refs/pi/rewind/../heads",
			"refs/pi//rewind",
			"refs/pi/rewind.",
			"",
			42,
		]) {
			expect(normalizeConfig({ refNamespace: value }, DEFAULT_CONFIG).refNamespace, String(value)).toBe(
				DEFAULT_CONFIG.refNamespace,
			);
		}
	});

	test("keeps boolean flags and trims string lists", () => {
		const config = normalizeConfig(
			{
				autoSnapshots: false,
				includeUntracked: false,
				safetySnapshot: false,
				autoPrune: false,
				showStatus: false,
				watch: [" custom ", "", 3],
				ignore: ["bash"],
			},
			DEFAULT_CONFIG,
		);
		expect(config.autoSnapshots).toBe(false);
		expect(config.includeUntracked).toBe(false);
		expect(config.safetySnapshot).toBe(false);
		expect(config.autoPrune).toBe(false);
		expect(config.showStatus).toBe(false);
		expect(config.watch).toEqual(["custom"]);
		expect(config.ignore).toEqual(["bash"]);
	});
});

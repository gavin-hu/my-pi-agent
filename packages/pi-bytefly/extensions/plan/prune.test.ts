/**
 * The plan store's sweep against the neutral artifact protocol: no provider means the store's own
 * bound, a provider's names spare plans, and a provider refusal or failure refuses the whole pass
 * rather than pruning blind.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { writeArtifactHeldMarks } from "@gavin-hu/pi-bytefly/lib/host/artifact-marks.ts";
import { answerArtifactHeld } from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import type { PlanConfig } from "./config.ts";
import { sweepOne } from "./prune.ts";

const CONFIG: PlanConfig = { enabled: true, keep: 1, maxAgeDays: 36_500, enter: "manual" };
const NOW_MS = Date.UTC(2026, 0, 1);
const OLD_SECONDS = Date.UTC(2000, 0, 1) / 1000;

type Handler = (data: unknown) => void;

function fakePi(): Pick<ExtensionAPI, "events"> {
	const handlers = new Map<string, Set<Handler>>();
	const events = {
		on(channel: string, handler: Handler): () => void {
			const set = handlers.get(channel) ?? new Set<Handler>();
			set.add(handler);
			handlers.set(channel, set);
			return () => set.delete(handler);
		},
		emit(channel: string, data: unknown): void {
			for (const handler of [...(handlers.get(channel) ?? [])]) handler(data);
		},
	};
	return { events } as unknown as Pick<ExtensionAPI, "events">;
}

function seedPlan(dir: string, name: string): string {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, "# Plan\n");
	utimesSync(path, OLD_SECONDS, OLD_SECONDS);
	return path;
}

describe("plan sweep artifact providers", () => {
	let base = "";
	let dir = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-plan-prune-"));
		dir = join(base, "plans");
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("prunes by the store's own bound with no provider loaded", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");
		const report = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS });
		expect(report.removed).toBe(1);
		expect(report.spared).toBe(0);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(false);
	});

	test("spares the names a provider reports and counts them as held", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");
		const pi = fakePi();
		answerArtifactHeld(pi, "plan", () => new Set(["older.md"]));
		const report = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS, pi });
		expect(report.removed).toBe(0);
		expect(report.spared).toBe(1);
		expect(report.kept).toBe(2);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);
	});

	test("spares names written into the store's held marks when no provider is loaded", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");
		await writeArtifactHeldMarks(dir, "plan", ["older.md"]);
		const report = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS });
		expect(report.removed).toBe(0);
		expect(report.spared).toBe(1);
		expect(report.kept).toBe(2);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);
	});

	test("spares every plan an open review page is serving", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");
		const report = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS, reviews: new Set([older, newest]) });
		expect(report.removed).toBe(0);
		expect(report.spared).toBe(2);
		expect(report.kept).toBe(2);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);
	});

	test("unions the provider's names with the stored marks", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");
		await writeArtifactHeldMarks(dir, "plan", ["newest.md", "older.md"]);
		const pi = fakePi();
		answerArtifactHeld(pi, "plan", () => new Set());
		const report = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS, pi });
		expect(report.removed).toBe(0);
		expect(report.spared).toBe(2);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);
	});

	test("refuses the sweep on a provider refusal or failure and takes nothing", async () => {
		const newest = seedPlan(dir, "newest.md");
		const older = seedPlan(dir, "older.md");

		const refusedPi = fakePi();
		answerArtifactHeld(refusedPi, "plan", () => ({ refused: "the round could not be read" }));
		const refused = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS, pi: refusedPi });
		expect(refused.removed).toBe(0);
		expect(refused.refused).toEqual(["the round could not be read"]);
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);

		const failingPi = fakePi();
		answerArtifactHeld(failingPi, "plan", () => {
			throw new Error("provider exploded");
		});
		const failed = await sweepOne(dir, { config: CONFIG, nowMs: NOW_MS, pi: failingPi });
		expect(failed.removed).toBe(0);
		expect(failed.refused?.[0]).toContain("provider exploded");
		expect(existsSync(newest)).toBe(true);
		expect(existsSync(older)).toBe(true);
	});
});

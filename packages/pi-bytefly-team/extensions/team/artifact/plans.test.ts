/**
 * Team's artifact providers: the board scanner reads held and landed plan names from the round
 * beside a plan store, answers the neutral held/landed collects, and builds the neutral landing
 * event, all asserted through base's public artifact contract.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	collectArtifactHeld,
	collectArtifactLanded,
	readArtifactLanded,
} from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { planArtifactLanded } from "./event.ts";
import { heldNames, landedPlans, livePlanPaths } from "./plans.ts";
import { registerPlanArtifactProviders } from "./providers.ts";

type Handler = (data: unknown) => void;

function fakeEvents() {
	const handlers = new Map<string, Set<Handler>>();
	return {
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
}

function piOf(events: ReturnType<typeof fakeEvents>): Pick<ExtensionAPI, "events"> {
	return { events } as unknown as Pick<ExtensionAPI, "events">;
}

function writeCard(dir: string, id: string, fields: Record<string, unknown>): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${id.padStart(4, "0")}.json`),
		JSON.stringify({
			v: 3,
			id,
			title: `Card ${id}`,
			paths: [],
			notes: [],
			notesDropped: 0,
			rev: 1,
			createdAt: 1,
			updatedAt: 1,
			by: "tester",
			...fields,
		}),
	);
}

describe("team plan artifact scanner", () => {
	let base = "";
	let agentDir = "";
	let storeDir = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-team-artifact-"));
		agentDir = join(base, "agent");
		storeDir = join(agentDir, "repos", "local-e2e", "plans");
		mkdirSync(storeDir, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("resolves held and landed plan names from the round beside the store", async () => {
		const round = join(agentDir, "repos", "local-e2e", "team");
		mkdirSync(storeDir, { recursive: true });
		writeCard(join(round, "cards"), "1", { planPath: "held.md" });
		writeCard(join(round, "archive"), "2", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "a".repeat(40), at: 100 },
			by: "author",
			log: [{ lane: "done", at: 100, by: "lander" }],
		});
		writeCard(join(round, "archive"), "3", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "b".repeat(40), at: 200 },
			by: "author",
			log: [{ lane: "done", at: 200, by: "lander-2" }],
		});

		expect(await livePlanPaths(round, storeDir)).toEqual(new Set(["held.md"]));
		expect(await heldNames(storeDir)).toEqual(new Set(["held.md"]));
		expect(await landedPlans(storeDir)).toEqual([
			{
				kind: "plan",
				name: "landed.md",
				merge: "b".repeat(40),
				at: 200,
				by: "lander-2",
			},
		]);
	});

	test("refuses held names when the round is elsewhere but old board cards are present", async () => {
		const oldCards = join(agentDir, "repos", "local-e2e", "board", "cards");
		writeCard(oldCards, "1", { planPath: "held.md" });
		expect(await heldNames(storeDir)).toEqual({
			refused: `the round is not at ${join(agentDir, "repos", "local-e2e", "team")} but its cards are at ${join(agentDir, "repos", "local-e2e", "board")}`,
		});
	});

	test("builds the neutral landing event only for a card that records a plan", () => {
		const event = planArtifactLanded("a.md", "a".repeat(40), 5, "tester");
		expect(event).toEqual({
			kind: "plan",
			name: "a.md",
			merge: "a".repeat(40),
			at: 5,
			by: "tester",
		});
		expect(readArtifactLanded(event)).toEqual(event);
		expect(planArtifactLanded(undefined, "a".repeat(40), 5, "tester")).toBeUndefined();
		expect(planArtifactLanded("  ", "a".repeat(40), 5)).toBeUndefined();
	});

	test("registers both providers and answers the artifact collects", async () => {
		const round = join(agentDir, "repos", "local-e2e", "team");
		writeCard(join(round, "cards"), "1", { planPath: "held.md" });
		writeCard(join(round, "archive"), "2", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "c".repeat(40), at: 50 },
		});
		const pi = piOf(fakeEvents());
		registerPlanArtifactProviders(pi);
		expect(await collectArtifactHeld(pi, { kind: "plan", dir: storeDir })).toEqual(new Set(["held.md"]));
		expect(await collectArtifactLanded(pi, { kind: "plan", dir: storeDir })).toEqual([
			{ kind: "plan", name: "landed.md", merge: "c".repeat(40), at: 50, by: "tester" },
		]);
	});
});

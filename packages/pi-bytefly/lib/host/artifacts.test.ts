/**
 * The neutral artifact contract: held names and historical landings collect over the bus with
 * empty-set/empty-list fallbacks when no provider is loaded, merge every provider's answer when
 * several are, and refuse the pass on a provider refusal or failure.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	answerArtifactHeld,
	answerArtifactLanded,
	ARTIFACT_LANDED_CHANNEL,
	type ArtifactLandedEvent,
	collectArtifactHeld,
	collectArtifactLanded,
	readArtifactLanded,
} from "./artifacts.ts";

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

const LANDING: ArtifactLandedEvent = {
	kind: "plan",
	name: "a.md",
	merge: "a".repeat(40),
	at: 10,
	by: "tester",
};

describe("the artifact held collect", () => {
	test("answers an empty set with no provider and when the host has no bus", async () => {
		expect(await collectArtifactHeld(piOf(fakeEvents()), { kind: "plan", dir: "/store" })).toEqual(new Set());
		expect(await collectArtifactHeld(undefined, { kind: "plan", dir: "/store" })).toEqual(new Set());
	});

	test("passes the kind and store directory and merges every provider's names", async () => {
		const pi = piOf(fakeEvents());
		let askedDir: string | undefined;
		answerArtifactHeld(pi, "plan", async (query) => {
			askedDir = query.dir;
			return new Set(["a.md", "b.md"]);
		});
		answerArtifactHeld(pi, "plan", () => new Set(["b.md", "c.md"]));
		answerArtifactHeld(pi, "other", () => new Set(["ignored.md"]));

		const held = await collectArtifactHeld(pi, { kind: "plan", dir: "/store" });
		expect(askedDir).toBe("/store");
		expect(held instanceof Set).toBe(true);
		expect(held instanceof Set ? [...held].sort() : []).toEqual(["a.md", "b.md", "c.md"]);
	});

	test("returns a provider refusal and turns a thrown failure into a refusal", async () => {
		const refused = piOf(fakeEvents());
		answerArtifactHeld(refused, "plan", () => ({ refused: "the round is elsewhere" }));
		expect(await collectArtifactHeld(refused, { kind: "plan", dir: "/store" })).toEqual({
			refused: "the round is elsewhere",
		});

		const failing = piOf(fakeEvents());
		answerArtifactHeld(failing, "plan", () => {
			throw new Error("unreadable store");
		});
		const answer = await collectArtifactHeld(failing, { kind: "plan", dir: "/store" });
		expect("refused" in answer && answer.refused).toContain("unreadable store");

		const rejected = piOf(fakeEvents());
		answerArtifactHeld(rejected, "plan", async () => {
			throw new Error("async failure");
		});
		const asyncAnswer = await collectArtifactHeld(rejected, { kind: "plan", dir: "/store" });
		expect("refused" in asyncAnswer && asyncAnswer.refused).toContain("async failure");
	});
});

describe("the artifact landed collect and event", () => {
	test("answers an empty list with no provider", async () => {
		expect(await collectArtifactLanded(piOf(fakeEvents()), { kind: "plan", dir: "/store" })).toEqual([]);
		expect(await collectArtifactLanded(undefined, { kind: "plan", dir: "/store" })).toEqual([]);
	});

	test("merges providers, keeps the newest landing per kind and name, and filters by kind", async () => {
		const pi = piOf(fakeEvents());
		let askedDir: string | undefined;
		answerArtifactLanded(pi, "plan", async (query) => {
			askedDir = query.dir;
			return [LANDING, { ...LANDING, name: "b.md", merge: "b".repeat(40), at: 20 }];
		});
		answerArtifactLanded(pi, "plan", () => [
			{ ...LANDING, merge: "c".repeat(40), at: 30 },
			{ ...LANDING, kind: "other", name: "ignored.md" },
		]);

		const rows = await collectArtifactLanded(pi, { kind: "plan", dir: "/store" });
		expect(askedDir).toBe("/store");
		expect(rows).toEqual([
			{ ...LANDING, merge: "c".repeat(40), at: 30 },
			{ ...LANDING, name: "b.md", merge: "b".repeat(40), at: 20 },
		]);
	});

	test("returns a provider refusal and a thrown failure as a refusal", async () => {
		const refused = piOf(fakeEvents());
		answerArtifactLanded(refused, "plan", () => ({ refused: "cannot read history" }));
		expect(await collectArtifactLanded(refused, { kind: "plan", dir: "/store" })).toEqual({
			refused: "cannot read history",
		});

		const failing = piOf(fakeEvents());
		answerArtifactLanded(failing, "plan", () => {
			throw new Error("history unreadable");
		});
		const answer = await collectArtifactLanded(failing, { kind: "plan", dir: "/store" });
		expect("refused" in answer && answer.refused).toContain("history unreadable");
	});

	test("reads only well-formed landing events", () => {
		expect(readArtifactLanded(LANDING)).toEqual(LANDING);
		expect(readArtifactLanded({ ...LANDING, by: undefined })).toEqual({
			kind: "plan",
			name: "a.md",
			merge: "a".repeat(40),
			at: 10,
		});
		expect(readArtifactLanded({ ...LANDING, kind: "" })).toBeUndefined();
		expect(readArtifactLanded({ ...LANDING, name: "" })).toBeUndefined();
		expect(readArtifactLanded({ ...LANDING, merge: "" })).toBeUndefined();
		expect(readArtifactLanded({ ...LANDING, at: Number.NaN })).toBeUndefined();
		expect(readArtifactLanded({ ...LANDING, by: 3 })).toBeUndefined();
		expect(readArtifactLanded(null)).toBeUndefined();
		expect(ARTIFACT_LANDED_CHANNEL).toContain("artifact-landed");
	});
});

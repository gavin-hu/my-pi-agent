import { describe, expect, test } from "bun:test";
import { bareCtx } from "../../../../../test/helpers/context.ts";
import { createTrackingReader, type TrackingDeps } from "./tracking.ts";

/** A reader over answers a case controls, counting the reads it was asked for. */
function build(answers: Array<{ ahead: number; behind: number } | undefined | Error>) {
	const reads: string[] = [];
	const read: NonNullable<TrackingDeps["read"]> = async (cwd) => {
		reads.push(cwd);
		const answer = answers.shift();
		if (answer instanceof Error) throw answer;
		return answer;
	};
	const reader = createTrackingReader(
		{ exec: async () => ({ stdout: "", stderr: "", code: 0, killed: false, truncated: false }) },
		{ read },
	);
	return { reader, reads };
}

describe("the tracking reader", () => {
	test("holds the counts a read answered, and draws nothing before one lands", async () => {
		const { reader } = build([{ ahead: 2, behind: 0 }]);

		expect(reader.value()).toBeNull();
		expect(await reader.sync(bareCtx("/repo/my-pi-agent"))).toBe(true);
		expect(reader.value()).toEqual({ ahead: 2, behind: 0 });
	});

	test("a frame reads the held counts, never git", async () => {
		const { reader, reads } = build([{ ahead: 1, behind: 0 }]);

		await reader.sync(bareCtx("/repo/my-pi-agent"));
		// The bar redraws on every keystroke; what a frame does is ask for the value it already has.
		reader.value();
		reader.value();
		expect(reads).toHaveLength(1);
	});

	test("reads again at every settle point, because a count moves without the directory", async () => {
		// This is the difference from the project reader: a directory is a property of the checkout, so
		// its read is cached on the path. A commit moves the counts in place, so there is nothing to key.
		const { reader, reads } = build([
			{ ahead: 2, behind: 0 },
			{ ahead: 3, behind: 0 },
		]);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		expect(await reader.sync(ctx)).toBe(true);
		expect(reads).toHaveLength(2);
		expect(reader.value()).toEqual({ ahead: 3, behind: 0 });
	});

	test("says nothing changed when the counts are the same", async () => {
		const { reader } = build([
			{ ahead: 2, behind: 0 },
			{ ahead: 2, behind: 0 },
		]);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		expect(await reader.sync(ctx)).toBe(false);
	});

	test("draws no counts for a branch nothing tracks, and says the chip changed", async () => {
		const { reader } = build([{ ahead: 2, behind: 0 }, undefined]);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		expect(await reader.sync(ctx)).toBe(true);
		expect(reader.value()).toBeNull();
	});

	test("keeps the last counts when a read fails, rather than drawing a zero", async () => {
		const { reader } = build([{ ahead: 4, behind: 1 }, new Error("no upstream, git says")]);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		expect(await reader.sync(ctx)).toBe(false);
		expect(reader.value()).toEqual({ ahead: 4, behind: 1 });
	});

	test("forgets the counts on clear, so the next session reads its own", async () => {
		const { reader, reads } = build([
			{ ahead: 1, behind: 0 },
			{ ahead: 1, behind: 0 },
		]);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		reader.clear();
		expect(reader.value()).toBeNull();
		await reader.sync(ctx);
		expect(reads).toHaveLength(2);
	});
});

/**
 * The shared running-call clock: arms one interval per running row, repaints on its
 * tick, clears on settle, and clears itself when a row state is collected. No real
 * timer is armed in a test.
 */

import { describe, expect, test } from "bun:test";
import { elapsedSuffix, syncElapsedTimer } from "./tool-clock.ts";
import type { Theme } from "@earendil-works/pi-coding-agent";

type Handle = ReturnType<typeof setInterval>;

function fakeTimers() {
	let next = 1;
	const handlers = new Map<number, { handler: () => void; cleared: boolean }>();
	const cleared: number[] = [];
	const handles = new Map<number, Handle>();
	const timers = {
		setInterval: (handler: () => void): Handle => {
			const id = next++;
			const handle = { unref: () => {} } as unknown as Handle;
			handles.set(id, handle);
			handlers.set(id, { handler, cleared: false });
			return handle;
		},
		clearInterval: (handle: Handle): void => {
			for (const [id, candidate] of handles) {
				if (candidate !== handle) continue;
				const entry = handlers.get(id);
				if (entry !== undefined) entry.cleared = true;
				cleared.push(id);
				return;
			}
		},
	};
	return {
		timers,
		cleared,
		handlerCount: () => [...handlers.values()].filter((entry) => !entry.cleared).length,
		tick: (): void => {
			for (const entry of [...handlers.values()]) if (!entry.cleared) entry.handler();
		},
	};
}

describe("syncElapsedTimer", () => {
	test("arms once while running, repaints on each tick, and clears on settle", () => {
		const fake = fakeTimers();
		const state: Record<string, unknown> = {};
		let invalidated = 0;
		const context = { state, invalidate: () => invalidated++ };
		expect(syncElapsedTimer(true, context, 1000, fake.timers)).toBe(1000);
		expect(fake.handlerCount()).toBe(1);
		expect(syncElapsedTimer(true, context, 1500, fake.timers)).toBe(1000);
		expect(fake.handlerCount()).toBe(1);
		fake.tick();
		expect(invalidated).toBe(1);
		expect(syncElapsedTimer(false, context, 2000, fake.timers)).toBe(1000);
		expect(fake.cleared).toHaveLength(1);
		expect(fake.handlerCount()).toBe(0);
		fake.tick();
		expect(invalidated).toBe(1);
		expect(syncElapsedTimer(false, context, 3000, fake.timers)).toBe(1000);
		expect(fake.cleared).toHaveLength(1);
	});

	test("clears its interval when the row state has been collected", () => {
		const fake = fakeTimers();
		const state: Record<string, unknown> = {};
		let invalidated = 0;
		let live: object | undefined = state;
		const context = { state, invalidate: () => invalidated++ };
		syncElapsedTimer(true, context, 1000, {
			...fake.timers,
			weakRef: () => ({ deref: () => live }),
		});
		live = undefined;
		fake.tick();
		expect(fake.cleared).toHaveLength(1);
		expect(invalidated).toBe(0);
	});

	test("does nothing when the row state is absent or not an object", () => {
		const fake = fakeTimers();
		expect(syncElapsedTimer(true, { state: undefined, invalidate: () => {} }, 1000, fake.timers)).toBeUndefined();
		expect(syncElapsedTimer(true, { state: "x", invalidate: () => {} }, 1000, fake.timers)).toBeUndefined();
		expect(fake.handlerCount()).toBe(0);
	});
});

describe("elapsedSuffix", () => {
	test("prints a faint duration only at or above the perceptible floor", () => {
		const theme = { fg: (_token: string, text: string) => text, bold: (text: string) => text } as unknown as Theme;
		expect(elapsedSuffix(theme, undefined)).toBe("");
		expect(elapsedSuffix(theme, 999)).toBe("");
		expect(elapsedSuffix(theme, 1000)).toContain("1.0s");
	});
});

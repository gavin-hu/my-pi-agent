import { describe, expect, test } from "bun:test";
import { createTtlMemo } from "./ttl.ts";

/** A promise a case resolves by hand, for the in-flight case. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe("the TTL memo", () => {
	test("stamps the window when the read starts, so a resolved failure is reused for the same ttl", async () => {
		let now = 100;
		let calls = 0;
		const memo = createTtlMemo(
			async (): Promise<string | undefined> => {
				calls += 1;
				return undefined;
			},
			{ ttlMs: 1000, now: () => now },
		);

		expect(await memo()).toBeUndefined();
		expect(await memo()).toBeUndefined();
		expect(calls).toBe(1);

		now = 1100;
		expect(await memo()).toBeUndefined();
		expect(calls).toBe(2);
	});

	test("shares one in-flight read between concurrent callers", async () => {
		const read = deferred<string>();
		let calls = 0;
		const memo = createTtlMemo(
			() => {
				calls += 1;
				return read.promise;
			},
			{ ttlMs: 1000, now: () => 1 },
		);
		const first = memo();
		const second = memo();
		expect(calls).toBe(1);
		read.resolve("value");
		expect(await first).toBe("value");
		expect(await second).toBe("value");
	});

	test("does not cache a rejection: the next call reads again", async () => {
		let calls = 0;
		const memo = createTtlMemo(
			async () => {
				calls += 1;
				if (calls === 1) throw new Error("transient");
				return "ok";
			},
			{ ttlMs: 1000, now: () => 1 },
		);
		await expect(memo()).rejects.toThrow("transient");
		expect(await memo()).toBe("ok");
		expect(calls).toBe(2);
	});
});

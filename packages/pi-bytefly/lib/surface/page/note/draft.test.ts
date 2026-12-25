import { describe, expect, test } from "bun:test";
import { clearStoredDraft, mintDraftId, readStoredDraft, writeStoredDraft } from "./draft.ts";

function storage(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
		removeItem: (key: string) => void values.delete(key),
		peek: (key: string) => values.get(key),
		values,
	};
}

describe("the shared draft store", () => {
	test("reads a JSON value and treats absent or malformed data as no draft", () => {
		const store = storage({ ok: '{"a":1}', bad: "{not json", empty: "" });
		expect(readStoredDraft(store, "ok")).toEqual({ a: 1 });
		expect(readStoredDraft(store, "bad")).toBeUndefined();
		expect(readStoredDraft(store, "empty")).toBeUndefined();
		expect(readStoredDraft(store, "missing")).toBeUndefined();
	});

	test("writes within the character limit, skips an oversized value, and clears", () => {
		const store = storage();
		writeStoredDraft(store, "d", { text: "hi" });
		expect(store.peek("d")).toBe('{"text":"hi"}');
		writeStoredDraft(store, "d", { text: "this is too long" }, { limit: 8 });
		expect(store.peek("d")).toBe('{"text":"hi"}');
		clearStoredDraft(store, "d");
		expect(store.peek("d")).toBeUndefined();
	});

	test("a refused storage never throws", () => {
		const refused = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("full");
			},
			removeItem: () => {
				throw new Error("blocked");
			},
		};
		expect(readStoredDraft(refused, "d")).toBeUndefined();
		expect(() => writeStoredDraft(refused, "d", {})).not.toThrow();
		expect(() => clearStoredDraft(refused, "d")).not.toThrow();
	});

	test("mints an id until it is not taken", () => {
		const first = mintDraftId(4, 12345, () => false);
		expect(first.startsWith("d4-1-")).toBe(true);
		expect(mintDraftId(4, 12345, (candidate) => candidate === first)).not.toBe(first);
	});
});

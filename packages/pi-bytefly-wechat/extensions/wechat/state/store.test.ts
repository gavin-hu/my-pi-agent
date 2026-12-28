/**
 * `state/store.ts`: the snapshot a connection reads, the mutations it makes, and
 * the flush points that make them durable.
 */

import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "../../../fixtures/env.ts";
import { createStateStore } from "./store.ts";
import { readState, writeState } from "./state.ts";
import type { WechatState } from "../types.ts";

describe("the state store", () => {
	test("loads the persisted snapshot from its path without writing", () => {
		const path = join(tempDir("wechat-store-"), "state.json");
		writeState(path, { cursor: "c1", ownerId: "owner" });
		const store = createStateStore({ path });
		expect(store.load()).toEqual({ cursor: "c1", ownerId: "owner" });
		expect(readState(path)).toEqual({ cursor: "c1", ownerId: "owner" });
	});

	test("mutations stay in memory until flush, then persist atomically", () => {
		const saved: WechatState[] = [];
		const store = createStateStore({
			load: () => ({ cursor: "" }),
			save: (state) => saved.push(structuredClone(state)),
		});
		store.load();
		store.update((state) => {
			state.cursor = "c2";
		});
		expect(saved).toEqual([]);
		expect(store.current().cursor).toBe("c2");

		store.flush();
		expect(saved).toEqual([{ cursor: "c2" }]);
	});

	test("replace swaps the snapshot and persists it immediately", () => {
		const saved: WechatState[] = [];
		const store = createStateStore({
			load: () => ({ cursor: "old", ownerId: "previous" }),
			save: (state) => saved.push(structuredClone(state)),
		});
		store.load();
		store.replace({ cursor: "", ownerId: "next" });
		expect(store.current()).toEqual({ cursor: "", ownerId: "next" });
		expect(saved).toEqual([{ cursor: "", ownerId: "next" }]);
	});
});

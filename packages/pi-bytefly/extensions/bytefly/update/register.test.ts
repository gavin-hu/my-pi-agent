/**
 * The update surface's lifecycle: the cache window, the once-per-load notice,
 * the shutdown that invalidates an in-flight read and restores the host's
 * method, and the two on-demand verbs the panel calls.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, PackageSource } from "@earendil-works/pi-coding-agent";
import pkg from "../../../package.json";
import { UPDATE_CACHE_TTL_MS, updateCacheKey, type UpdateCacheEntry } from "./cache.ts";
import { registerUpdate, type UpdateHandle } from "./register.ts";
import { createUpdateState, type UpdateSource } from "./state.ts";
import type { PackageUpdate } from "./types.ts";

const CURRENT = pkg.version;

/** The next minor after the manifest's version, so the "newer" fixture survives a bump. */
function nextVersion(version: string): string {
	const [major = "0", minor = "0"] = version.split(".");
	return `${major}.${Number(minor) + 1}.0`;
}

const NEXT = nextVersion(CURRENT);

function ownRow(): PackageUpdate {
	return { source: "npm:@gavin-hu/pi-bytefly", displayName: "@gavin-hu/pi-bytefly", type: "npm", scope: "user" };
}

function otherRow(): PackageUpdate {
	return {
		source: "npm:@gavin-hu/pi-bytefly-team",
		displayName: "@gavin-hu/pi-bytefly-team",
		type: "npm",
		scope: "user",
	};
}

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

interface HarnessOptions {
	mode?: string;
	offline?: boolean;
	cache?: UpdateCacheEntry;
	read?: () => Promise<PackageUpdate[] | undefined>;
	latest?: () => Promise<string | undefined>;
	apply?: () => Promise<void>;
	packages?: PackageSource[];
	now?: number;
	cwd?: string;
}

interface Harness {
	state: {
		entry: UpdateCacheEntry | undefined;
		reads: number;
		writes: UpdateCacheEntry[];
		restores: number;
		suppresses: number;
		updates: number;
		applyCalls: number;
		messages: unknown[];
	};
	store: UpdateSource;
	handle: UpdateHandle;
	emit(event: "session_start" | "session_shutdown"): Promise<void>;
}

const NOW = 1_700_000_000_000;

function createHarness(options: HarnessOptions = {}): Harness {
	const cwd = options.cwd ?? "/repo";
	const state: Harness["state"] = {
		entry: options.cache,
		reads: 0,
		writes: [],
		restores: 0,
		suppresses: 0,
		updates: 0,
		applyCalls: 0,
		messages: [],
	};
	const handlers = new Map<string, Handler[]>();
	const pi = {
		on: (event: string, handler: Handler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		sendMessage: (message: unknown) => {
			state.messages.push(message);
		},
		getSettings: () => ({ packages: options.packages }),
	} as unknown as ExtensionAPI;
	const ctx = {
		cwd,
		mode: options.mode ?? "tui",
		isProjectTrusted: () => true,
		ui: { notify: () => {} },
	} as unknown as ExtensionContext;
	const store = createUpdateState();
	const handle = registerUpdate(pi, store, {
		readUpdates: async () => {
			state.reads += 1;
			return options.read === undefined ? undefined : options.read();
		},
		fetchLatest: async () => (options.latest === undefined ? undefined : options.latest()),
		applyUpdates: async () => {
			state.applyCalls += 1;
			if (options.apply !== undefined) await options.apply();
		},
		isOffline: () => options.offline === true,
		cache: {
			read: () => state.entry,
			write: (entry) => {
				state.writes.push(entry);
				state.entry = entry;
			},
		},
		now: () => options.now ?? NOW,
		suppress: () => {
			state.suppresses += 1;
			return {
				check: async () => [],
				restore: () => {
					state.restores += 1;
				},
			};
		},
		onUpdate: () => {
			state.updates += 1;
		},
	});
	const emit = async (event: "session_start" | "session_shutdown"): Promise<void> => {
		for (const handler of handlers.get(event) ?? []) await handler({}, ctx);
	};
	return { state, store, handle, emit };
}

/** Drain the promise chain a background check leaves behind; no timer is involved. */
async function flush(): Promise<void> {
	for (let index = 0; index < 25; index++) await Promise.resolve();
}

function freshEntry(updates: PackageUpdate[], latest = NEXT): UpdateCacheEntry {
	return { key: updateCacheKey("/repo", undefined), checkedAt: NOW - 1_000, updates, latest };
}

describe("registerUpdate — the session start", () => {
	test("a cache hit inside the window reuses it, paints the marker and announces once", async () => {
		const h = createHarness({ cache: freshEntry([ownRow()]) });
		await h.emit("session_start");
		await flush();
		expect(h.state.reads).toBe(0);
		expect(h.state.suppresses).toBe(1);
		expect(h.state.updates).toBe(1);
		expect(h.store.latest()).toBe(NEXT);
		expect(h.state.messages).toHaveLength(1);
	});

	test("an expired cache re-runs the check, writes the snapshot and announces", async () => {
		const expired = { ...freshEntry([otherRow()]), checkedAt: NOW - UPDATE_CACHE_TTL_MS - 1 };
		const h = createHarness({
			cache: expired,
			read: async () => [ownRow(), otherRow()],
			latest: async () => NEXT,
		});
		await h.emit("session_start");
		await flush();
		expect(h.state.reads).toBe(1);
		expect(h.state.writes).toEqual([
			{ key: updateCacheKey("/repo", undefined), checkedAt: NOW, updates: [ownRow(), otherRow()], latest: NEXT },
		]);
		expect(h.store.latest()).toBe(NEXT);
		expect(h.state.messages).toHaveLength(1);
	});

	test("a failed read leaves the cache, the marker and the transcript untouched", async () => {
		const expired = { ...freshEntry([otherRow()]), checkedAt: NOW - UPDATE_CACHE_TTL_MS - 1 };
		const h = createHarness({ cache: expired, read: async () => undefined });
		await h.emit("session_start");
		await flush();
		expect(h.state.writes).toEqual([]);
		expect(h.store.latest()).toBeUndefined();
		expect(h.state.messages).toEqual([]);
		expect(h.state.entry).toBe(expired);
	});

	test("a cache keyed to another directory or package list is a miss", async () => {
		const otherDir = { ...freshEntry([]), key: updateCacheKey("/elsewhere", undefined) };
		const first = createHarness({ cache: otherDir, read: async () => [] });
		await first.emit("session_start");
		await flush();
		expect(first.state.reads).toBe(1);
		expect(first.state.writes[0]?.key).toBe(updateCacheKey("/repo", undefined));

		const otherPackages = { ...freshEntry([]), key: updateCacheKey("/repo", undefined) };
		const second = createHarness({ cache: otherPackages, packages: ["npm:extra"], read: async () => [] });
		await second.emit("session_start");
		await flush();
		expect(second.state.reads).toBe(1);
		expect(second.state.writes[0]?.key).toBe(updateCacheKey("/repo", ["npm:extra"]));
	});

	test("offline paints a matching cached marker and posts no notice", async () => {
		const h = createHarness({ offline: true, cache: freshEntry([ownRow()]) });
		await h.emit("session_start");
		await flush();
		expect(h.state.reads).toBe(0);
		expect(h.store.latest()).toBe(NEXT);
		expect(h.state.messages).toEqual([]);
	});

	test("a second session in the same load reuses the first check's cache and does not announce twice", async () => {
		const h = createHarness({ read: async () => [otherRow()] });
		await h.emit("session_start");
		await flush();
		await h.emit("session_start");
		await flush();
		expect(h.state.reads).toBe(1);
		expect(h.state.messages).toHaveLength(1);
	});

	test("a non-tui session installs no shim and runs no check", async () => {
		const h = createHarness({ mode: "rpc", read: async () => [ownRow()], latest: async () => NEXT });
		await h.emit("session_start");
		await flush();
		expect(h.state.suppresses).toBe(0);
		expect(h.state.reads).toBe(0);
		expect(await h.handle.recheck()).toEqual({
			kind: "available",
			updates: [ownRow()],
			ownLatest: NEXT,
		});
		expect(h.store.latest()).toBe(NEXT);
		expect(h.state.messages).toEqual([]);
	});
});

describe("registerUpdate — shutdown", () => {
	test("drops the marker, restores the host's method and invalidates an in-flight check", async () => {
		let release: (value: PackageUpdate[] | undefined) => void = () => {};
		const h = createHarness({
			read: () =>
				new Promise((resolve) => {
					release = resolve;
				}),
		});
		await h.emit("session_start");
		await h.emit("session_shutdown");
		release([otherRow()]);
		await flush();
		expect(h.state.writes).toEqual([]);
		expect(h.store.latest()).toBeUndefined();
		expect(h.state.messages).toEqual([]);
		expect(h.state.restores).toBe(1);
	});

	test("a session after a shutdown suppresses again", async () => {
		const h = createHarness({ cache: freshEntry([ownRow()]) });
		await h.emit("session_start");
		await flush();
		await h.emit("session_shutdown");
		await h.emit("session_start");
		await flush();
		expect(h.state.suppresses).toBe(2);
		expect(h.state.restores).toBe(1);
		expect(h.state.messages).toHaveLength(1);
	});
});

describe("registerUpdate — the handle", () => {
	test("recheck ignores the cache window and never posts a notice", async () => {
		const h = createHarness({
			cache: freshEntry([ownRow()]),
			read: async () => [ownRow(), otherRow()],
			latest: async () => NEXT,
		});
		await h.emit("session_start");
		await flush();
		const outcome = await h.handle.recheck();
		expect(outcome).toEqual({ kind: "available", updates: [ownRow(), otherRow()], ownLatest: NEXT });
		expect(h.state.reads).toBe(1);
		expect(h.state.messages).toHaveLength(1);
	});

	test("recheck answers current, failed and offline without throwing", async () => {
		const current = createHarness({ read: async () => [] });
		await current.emit("session_start");
		await flush();
		expect(await current.handle.recheck()).toEqual({ kind: "current" });

		const failed = createHarness({ read: async () => undefined });
		await failed.emit("session_start");
		await flush();
		expect(await failed.handle.recheck()).toEqual({ kind: "failed" });

		const throwing = createHarness({
			read: async () => {
				throw new Error("boom");
			},
		});
		await throwing.emit("session_start");
		await flush();
		expect(await throwing.handle.recheck()).toEqual({ kind: "failed" });

		const offline = createHarness({ offline: true });
		expect(await offline.handle.recheck()).toEqual({ kind: "offline" });
	});

	test("recheck and apply before any session answer failed", async () => {
		const h = createHarness({ read: async () => [otherRow()] });
		expect(await h.handle.recheck()).toEqual({ kind: "failed" });
		expect(await h.handle.apply()).toEqual({ kind: "failed" });
		expect(h.state.applyCalls).toBe(0);
	});

	test("apply runs the package manager, re-reads, and reports a package still behind", async () => {
		const behind = createHarness({ read: async () => [otherRow()] });
		await behind.emit("session_start");
		await flush();
		expect(await behind.handle.apply()).toEqual({ kind: "updated", pending: true });
		expect(behind.state.applyCalls).toBe(1);

		const settled = createHarness({ read: async () => [] });
		await settled.emit("session_start");
		await flush();
		expect(await settled.handle.apply()).toEqual({ kind: "updated", pending: false });
	});

	test("a throwing package manager becomes an update-failed outcome", async () => {
		const h = createHarness({
			read: async () => [],
			apply: async () => {
				throw new Error("npm said no");
			},
		});
		await h.emit("session_start");
		await flush();
		expect(await h.handle.apply()).toEqual({ kind: "update-failed", reason: "npm said no" });
	});
});

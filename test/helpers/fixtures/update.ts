/**
 * The update check's notice, as its cases read it.
 *
 * The notice is the shared one (`lib/notice.ts`), so the shape comes from there rather than from a
 * local copy: a field the notice gains reaches this fixture, and a case that prints one asserts on
 * the renderer-facing details the notice actually carries.
 */

import { expect } from "bun:test";
import pkg from "../../../packages/pi-bytefly/package.json";
import type { NoticeDetails } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { type UpdateCacheEntry, updateCacheKey } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/cache.ts";
import type { PackageUpdate } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/types.ts";
import type { UpdateSuppression } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/suppress.ts";
import { registerUpdate, type UpdateCache } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/register.ts";
import { createUpdateState } from "@gavin-hu/pi-bytefly/extensions/bytefly/update/state.ts";
import { fakeCtx } from "../context.ts";
import { makeFakePi } from "../fakes.ts";
import { settle } from "../process.ts";

/** The message a surface posted, with the notice details the update check builds. */
interface UpdateNotice {
	customType: string;
	content: string;
	details: NoticeDetails & {
		items: Array<{ label: string; detail: string; severity: string }>;
	};
}

/** The notice the surface posted, when there is exactly one. */
export function noticeOf(customMessages: Array<{ message: UpdateNotice }>): UpdateNotice {
	expect(customMessages).toHaveLength(1);
	return customMessages[0].message;
}

export const OWN: PackageUpdate = {
	source: "@gavin-hu/pi-bytefly",
	displayName: pkg.name,
	type: "npm",
	scope: "user",
};
export const OTHER: PackageUpdate = {
	source: "github.com/example/tool",
	displayName: "example/tool",
	type: "git",
	scope: "project",
};
/** A facet install: one of the pack's names, never the base's. */
export const FACET: PackageUpdate = {
	source: "@gavin-hu/pi-bytefly-team",
	displayName: "@gavin-hu/pi-bytefly-team",
	type: "npm",
	scope: "user",
};
/** This repository installed by git, as Pi spells a git row: `host/path`, no scheme. */
export const OUR_REPOSITORY: PackageUpdate = {
	source: "github.com/gavin-hu/my-pi-agent",
	displayName: "github.com/gavin-hu/my-pi-agent",
	type: "git",
	scope: "user",
};
export const UPDATES: PackageUpdate[] = [
	{ source: "@gavin-hu/pi-bytefly", displayName: "@gavin-hu/pi-bytefly", type: "npm", scope: "user" },
];
export const NEWER = "99.0.0";
export const NOW = 1_767_225_600_000;
export const RELEASE = "https://github.com/gavin-hu/my-pi-agent/releases/tag/v0.14.0";

export const entry: UpdateCacheEntry = {
	key: "cwd-and-packages",
	checkedAt: NOW,
	updates: UPDATES,
	latest: "0.13.0",
};

/** An in-memory cache that records what the lifecycle wrote. */
export function memoryCache(initial?: UpdateCacheEntry): UpdateCache & { writes: UpdateCacheEntry[] } {
	const writes: UpdateCacheEntry[] = [];
	let current = initial;
	return {
		writes,
		read: () => current,
		write(next) {
			writes.push(next);
			current = next;
		},
	};
}

interface UpdateBootOptions {
	updates?: PackageUpdate[];
	latest?: string;
	latestFails?: boolean;
	subscriptionFails?: boolean;
	/** The package-manager read answers "cannot run" (undefined), not "nothing to update". */
	listUnavailable?: boolean;
	offline?: boolean;
	mode?: string;
	cache?: ReturnType<typeof memoryCache>;
	packages?: string[];
	/** Pi's manager rejects, as a failed install command does. */
	applyFails?: boolean;
}

/** Boot the update surface over a fixed package list and version answer. */
export function bootUpdate(options: UpdateBootOptions = {}) {
	const { pi, customMessages } = makeFakePi({ settings: { packages: options.packages ?? [] } });
	const { ctx } = fakeCtx({ mode: options.mode ?? "tui" });
	const state = createUpdateState();
	const cache = options.cache ?? memoryCache();
	const reads: number[] = [];
	const latestReads: number[] = [];
	const updates: number[] = [];
	const restores: number[] = [];
	const applies: number[] = [];
	const suppression: UpdateSuppression = {
		check: async () => options.updates ?? [],
		restore: () => restores.push(1),
	};
	let suppressCalls = 0;
	const handle = registerUpdate(pi, state, {
		suppress: () => {
			suppressCalls++;
			return suppression;
		},
		readUpdates: async () => {
			reads.push(1);
			if (options.subscriptionFails) throw new Error("package manager unavailable");
			if (options.listUnavailable) return undefined;
			return options.updates ?? [];
		},
		fetchLatest: async () => {
			latestReads.push(1);
			if (options.latestFails) throw new Error("registry unreachable");
			return options.latest;
		},
		isOffline: () => options.offline ?? false,
		applyUpdates: async () => {
			applies.push(1);
			if (options.applyFails) throw new Error("npm exited 1");
		},
		cache,
		now: () => NOW,
		onUpdate: () => updates.push(1),
	});
	const start = async (): Promise<void> => {
		for (const handler of pi.handlers.get("session_start") ?? []) await handler({}, ctx);
		await settle();
	};
	const shutdown = async (): Promise<void> => {
		for (const handler of pi.handlers.get("session_shutdown") ?? []) await handler({}, ctx);
		await settle();
	};
	return {
		pi,
		ctx,
		state,
		cache,
		customMessages,
		reads,
		latestReads,
		updates,
		restores,
		applies,
		suppression,
		suppressCalls: () => suppressCalls,
		handle,
		start,
		shutdown,
	};
}

/** The cache key the default test context produces. */
export function keyFor(ctx: { cwd: string }, packages: string[] = []): string {
	return updateCacheKey(ctx.cwd, packages);
}

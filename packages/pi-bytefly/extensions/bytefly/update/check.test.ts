/**
 * The update check: the version comparison the registry answer passes through,
 * the snapshot cache and its window, the one registry read, and the wording the
 * header marker, the notice and the re-check answer print.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	isFresh,
	readUpdateCache,
	UPDATE_CACHE_TTL_MS,
	updateCacheKey,
	updateCachePath,
	writeUpdateCache,
	type UpdateCacheEntry,
} from "./cache.ts";
import { fetchLatestVersion, LATEST_VERSION_URL, UPDATE_TIMEOUT_MS } from "./check.ts";
import { isOwnRelease, piReleaseNotice, updateMarker, updateNotice, updateOutcomeText } from "./format.ts";
import type { PackageUpdate, PiRelease } from "./types.ts";
import { isNewerVersion, parseVersion } from "./version.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-update-${label}-`));
	roots.push(dir);
	return dir;
}

function update(overrides: Partial<PackageUpdate> = {}): PackageUpdate {
	return {
		source: "npm:@gavin-hu/pi-bytefly",
		displayName: "@gavin-hu/pi-bytefly",
		type: "npm",
		scope: "user",
		...overrides,
	};
}

const OTHER = update({ source: "npm:left-pad", displayName: "left-pad" });

const RELEASE: PiRelease = { version: "9.8.7", note: "Fixes the thing." };

describe("version comparison", () => {
	test("parses the numeric core and the prerelease run", () => {
		expect(parseVersion("1.2.3")).toEqual({ core: [1, 2, 3], pre: [] });
		expect(parseVersion("v2.4")).toEqual({ core: [2, 4, 0], pre: [] });
		expect(parseVersion("1.0.0-beta.2")).toEqual({ core: [1, 0, 0], pre: ["beta", "2"] });
		expect(parseVersion("1.0.0+build.5")).toEqual({ core: [1, 0, 0], pre: [] });
	});

	test("rejects a string that is not a version", () => {
		expect(parseVersion("")).toBeUndefined();
		expect(parseVersion("latest")).toBeUndefined();
		expect(parseVersion("1.2.3-")).toBeUndefined();
		expect(parseVersion("1.2.3-beta..1")).toBeUndefined();
	});

	test("orders the core numerically and never treats a garbage side as newer", () => {
		expect(isNewerVersion("1.2.4", "1.2.3")).toBe(true);
		expect(isNewerVersion("1.10.0", "1.9.9")).toBe(true);
		expect(isNewerVersion("1.2.3", "1.2.3")).toBe(false);
		expect(isNewerVersion("1.2.3", "1.2.4")).toBe(false);
		expect(isNewerVersion("not-a-version", "1.0.0")).toBe(false);
		expect(isNewerVersion("1.2.3", "also-not")).toBe(false);
	});

	test("puts a prerelease below the release it leads to", () => {
		expect(isNewerVersion("2.0.0", "2.0.0-rc.1")).toBe(true);
		expect(isNewerVersion("2.0.0-rc.1", "2.0.0")).toBe(false);
		expect(isNewerVersion("2.0.0-rc.2", "2.0.0-rc.1")).toBe(true);
		expect(isNewerVersion("2.0.0-beta", "2.0.0-1")).toBe(true);
		expect(isNewerVersion("2.0.0-1", "2.0.0-alpha")).toBe(false);
	});
});

describe("update cache", () => {
	test("keys on the cwd and the effective package sources", () => {
		expect(updateCacheKey("/a", undefined)).toBe(updateCacheKey("/a", []));
		expect(updateCacheKey("/a", [])).not.toBe(updateCacheKey("/b", []));
		expect(updateCacheKey("/a", ["npm:x"])).not.toBe(updateCacheKey("/a", ["npm:y"]));
	});

	test("round-trips one snapshot and keeps a valid own latest", () => {
		const dir = tempDir("cache");
		const path = updateCachePath(join(dir, "agent"));
		const entry: UpdateCacheEntry = { key: "k1", checkedAt: 1_700_000_000_000, updates: [update()], latest: "0.39.0" };
		writeUpdateCache(path, entry);
		expect(readUpdateCache(path)).toEqual(entry);
	});

	test("drops a latest that is not a version and misses on every malformed file", () => {
		const dir = tempDir("cache-bad");
		const path = updateCachePath(join(dir, "agent"));
		writeUpdateCache(path, { key: "k1", checkedAt: 10, updates: [update()], latest: "soon" });
		expect(readUpdateCache(path)?.latest).toBeUndefined();

		const missing = join(dir, "nope.json");
		expect(readUpdateCache(missing)).toBeUndefined();

		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, "{ not json");
		expect(readUpdateCache(path)).toBeUndefined();

		writeFileSync(path, JSON.stringify({ key: "", checkedAt: 10, updates: [] }));
		expect(readUpdateCache(path)).toBeUndefined();

		writeFileSync(path, JSON.stringify({ key: "k", checkedAt: 10, updates: [{ source: "s" }] }));
		expect(readUpdateCache(path)).toBeUndefined();

		writeFileSync(path, JSON.stringify({ key: "k", checkedAt: 0, updates: [] }));
		expect(readUpdateCache(path)).toBeUndefined();
	});

	test("reuses a snapshot through the window, both boundaries included", () => {
		const entry: UpdateCacheEntry = { key: "k", checkedAt: 1_000, updates: [] };
		expect(isFresh(undefined, 1_000)).toBe(false);
		expect(isFresh(entry, 1_000)).toBe(true);
		expect(isFresh(entry, 1_000 + UPDATE_CACHE_TTL_MS)).toBe(true);
		expect(isFresh(entry, 1_000 + UPDATE_CACHE_TTL_MS + 1)).toBe(false);
		expect(isFresh(entry, 999)).toBe(false);
	});
});

describe("fetchLatestVersion", () => {
	test("reads the version from the registry document", async () => {
		const seen: { url: string; accept: string }[] = [];
		const version = await fetchLatestVersion({
			fetch: async (url, init) => {
				seen.push({ url, accept: init.headers.accept ?? "" });
				return { ok: true, json: async () => ({ version: " 0.39.0 " }) };
			},
		});
		expect(version).toBe("0.39.0");
		expect(seen).toEqual([{ url: LATEST_VERSION_URL, accept: "application/json" }]);
		expect(LATEST_VERSION_URL).toMatch(/^https:\/\/registry\.npmjs\.org\/.+\/latest$/);
	});

	test("answers undefined for a non-ok response, a bad body and a non-version", async () => {
		const no = await fetchLatestVersion({ fetch: async () => ({ ok: false, json: async () => ({ version: "9.9.9" }) }) });
		expect(no).toBeUndefined();
		const bad = await fetchLatestVersion({ fetch: async () => ({ ok: true, json: async () => ({ version: "latest" }) }) });
		expect(bad).toBeUndefined();
		const empty = await fetchLatestVersion({ fetch: async () => ({ ok: true, json: async () => ({}) }) });
		expect(empty).toBeUndefined();
	});

	test("offers an abort signal and resolves undefined when the request rejects", async () => {
		let signal: AbortSignal | undefined;
		const version = await fetchLatestVersion({
			fetch: (_url, init) => {
				signal = init.signal;
				return Promise.reject(new Error("offline"));
			},
		});
		expect(version).toBeUndefined();
		expect(signal).toBeInstanceOf(AbortSignal);
		expect(signal?.aborted).toBe(false);
		expect(UPDATE_TIMEOUT_MS).toBeGreaterThan(0);
	});
});

describe("update wording", () => {
	test("the header marker is the arrow and the version", () => {
		expect(updateMarker("0.39.0")).toMatch(/0\.39\.0$/);
		expect(updateMarker("0.39.0")).not.toBe("0.39.0");
	});

	test("an explicit re-check answers every outcome with its severity", () => {
		expect(updateOutcomeText({ kind: "offline" }, "0.38.0")).toEqual({
			text: "bytefly: the update check was skipped (PI_OFFLINE is set).",
			severity: "info",
		});
		expect(updateOutcomeText({ kind: "failed" }, "0.38.0").severity).toBe("warning");
		expect(updateOutcomeText({ kind: "current" }, "0.38.0").text).toContain("up to date");
		expect(updateOutcomeText({ kind: "update-failed", reason: "boom\u001b" }, "0.38.0")).toEqual({
			text: "bytefly: the update did not finish — boom",
			severity: "warning",
		});
		expect(updateOutcomeText({ kind: "updated", pending: false }, "0.38.0").severity).toBe("info");
		expect(updateOutcomeText({ kind: "updated", pending: true }, "0.38.0").severity).toBe("warning");
	});

	test("an available answer names the rows, this package's move and the command", () => {
		const answer = updateOutcomeText(
			{ kind: "available", updates: [update(), OTHER], ownLatest: "0.39.0" },
			"0.38.0",
		);
		expect(answer.severity).toBe("info");
		expect(answer.text).toContain("2 package updates available: @gavin-hu/pi-bytefly, left-pad.");
		expect(answer.text).toContain("This package is v0.38.0 → v0.39.0.");
		expect(answer.text).toContain("Run pi update --extensions.");
	});

	test("a single update is singular and a foreign list says nothing about this package", () => {
		const single = updateOutcomeText({ kind: "available", updates: [OTHER] }, "0.38.0");
		expect(single.text).toContain("1 package update available: left-pad.");
		expect(single.text).not.toContain("This package");
	});

	test("the session notice carries the rows and the release link when this package is behind", () => {
		const notice = updateNotice([update(), OTHER], "0.38.0", "0.39.0");
		expect(notice.display).toBe(true);
		expect(notice.details.title).toBe("2 package updates available");
		expect(notice.content).toContain("v0.38.0 → v0.39.0");
		expect(notice.content).toContain("Release notes: https://github.com/");
		const rows = notice.details.items ?? [];
		expect(rows.map((row) => row.label)).toEqual([
			"@gavin-hu/pi-bytefly",
			"left-pad",
			"update",
			"release",
		]);
		expect(rows[0]?.detail).toBe("v0.38.0 → v0.39.0");
		expect(rows[1]?.detail).toBe("global");
	});

	test("a notice for a foreign package only names the command", () => {
		const notice = updateNotice([OTHER], "0.38.0");
		expect(notice.details.title).toBe("1 package update available");
		expect(notice.content).not.toContain("Release notes");
		expect((notice.details.items ?? []).map((row) => row.label)).toEqual(["left-pad", "update"]);
	});

	test("Pi's release notice is one notice with the note on the model line and sanitized in its row", () => {
		const notice = piReleaseNotice({ ...RELEASE, note: "line\u001b[31m one" }, "1.0.0");
		expect(notice.content).toContain("Pi v9.8.7 is available; this session runs v1.0.0.");
		expect(notice.content).toContain("Run `pi update`.");
		expect(notice.content).toContain("Release notes: line");
		expect(notice.details.title).toBe("pi v9.8.7 is available");
		const labels = (notice.details.items ?? []).map((row) => row.label);
		expect(labels).toEqual(["pi", "update", "changelog", "release notes"]);
		expect(notice.details.items?.[0]?.detail).toBe("v1.0.0 → v9.8.7");
		expect(notice.details.items?.[3]?.detail).not.toContain("\u001b");
	});

	test("a release with no note states no note row", () => {
		const notice = piReleaseNotice({ version: "9.8.7" }, "1.0.0");
		expect(notice.content).not.toContain("Release notes");
		expect((notice.details.items ?? []).map((row) => row.label)).toEqual(["pi", "update", "changelog"]);
	});

	test("a package row is this package's by one of its five names or by the repository's git identity", () => {
		expect(isOwnRelease(update())).toBe(true);
		const own = "github.com/gavin-hu/my-pi-agent";
		expect(isOwnRelease({ source: `git:${own}`, displayName: own, type: "git", scope: "user" })).toBe(true);
		const foreign = "github.com/other/repo";
		expect(isOwnRelease({ source: `git:${foreign}`, displayName: foreign, type: "git", scope: "user" })).toBe(false);
	});
});

/**
 * The release identity table: the five npm names one tag publishes, pinned to the
 * five manifests on disk, and which package-manager rows are this release's.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_IN_ONE, isOwnRelease, NAMES, PACKS, REPOSITORY } from "./release.ts";
import type { PackageUpdate } from "./update/types.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function manifest(path: string): { name: string } {
	return JSON.parse(readFileSync(join(REPO_ROOT, path, "package.json"), "utf8")) as { name: string };
}

describe("the five published names", () => {
	test("says one name per pack and the all-in-one, in the table's order", () => {
		expect(NAMES).toEqual([...PACKS.map((pack) => pack.name), ALL_IN_ONE]);
	});

	test("holds NAMES to the five manifests", () => {
		const onDisk = [ALL_IN_ONE, ...PACKS.map((pack) => manifest(pack.dir).name)];
		expect([...NAMES].sort()).toEqual(onDisk.sort());
		expect(manifest("packages/pi-bytefly").name).toBe("@gavin-hu/pi-bytefly");
	});

	test("derives this repository's git identity from the manifest", () => {
		expect(REPOSITORY).toBe("github.com/gavin-hu/my-pi-agent");
	});
});

describe("isOwnRelease", () => {
	function npm(displayName: string, scope: "user" | "project" = "user"): PackageUpdate {
		return { source: `npm:${displayName}`, displayName, type: "npm", scope };
	}

	test("accepts any of the five names and refuses another package", () => {
		for (const name of NAMES) expect(isOwnRelease(npm(name)), name).toBe(true);
		expect(isOwnRelease(npm("left-pad"))).toBe(false);
	});

	test("accepts this repository's git row and refuses another repository's", () => {
		const own: PackageUpdate = {
			source: `git:${REPOSITORY}`,
			displayName: REPOSITORY,
			type: "git",
			scope: "user",
		};
		expect(isOwnRelease(own)).toBe(true);
		expect(isOwnRelease({ ...own, displayName: "github.com/other/repo", source: "git:github.com/other/repo" })).toBe(
			false,
		);
	});
});

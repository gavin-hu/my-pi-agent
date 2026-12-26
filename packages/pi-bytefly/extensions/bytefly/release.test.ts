/**
 * The release identity table: the five npm names one tag publishes, pinned to the
 * five manifests on disk, and which pack a package-manager row belongs to.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_IN_ONE, isOwnRelease, NAMES, PACKS, packOf, REPOSITORY } from "./release.ts";
import type { PackageUpdate } from "./update/types.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function manifest(path: string): { name: string } {
	return JSON.parse(readFileSync(join(REPO_ROOT, path, "package.json"), "utf8")) as { name: string };
}

describe("the five published names", () => {
	test("says one name per pack and the all-in-one, in the table's order", () => {
		expect(NAMES).toEqual([...PACKS.map((pack) => pack.name), ALL_IN_ONE]);
		expect(PACKS.map((pack) => pack.word)).toEqual(["Code", "Team", "WeChat", "Base"]);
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

describe("packOf", () => {
	test("answers a facet row by its npm name, whatever path it carries", () => {
		const pack = packOf("npm:@gavin-hu/pi-bytefly-team", "/anywhere/at/all");
		expect(pack?.word).toBe("Team");
	});

	test("answers the all-in-one and this repository's git row by the pack its path sits under", () => {
		const teamPath = "/agent/repos/my-pi-agent/packages/pi-bytefly-team/extensions/team/index.ts";
		expect(packOf("npm:@gavin-hu/my-pi-agent", teamPath)?.word).toBe("Team");
		expect(packOf(`git:${REPOSITORY}`, "/x/packages/pi-bytefly-code/extensions/codebase/index.ts")?.word).toBe("Code");
		// The base pack's directory is not a prefix of the facet's on a segment boundary.
		expect(packOf("npm:@gavin-hu/my-pi-agent", "/x/packages/pi-bytefly-code/index.ts")?.word).toBe("Code");
	});

	test("answers no pack for a package outside the family or a git row outside the tree", () => {
		expect(packOf("npm:left-pad", "/x/packages/pi-bytefly/index.ts")).toBeUndefined();
		expect(packOf("git:github.com/other/repo", "/x/packages/pi-bytefly/extensions/bytefly/index.ts")).toBeUndefined();
		expect(packOf(`git:${REPOSITORY}`, "/x/elsewhere/index.ts")).toBeUndefined();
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

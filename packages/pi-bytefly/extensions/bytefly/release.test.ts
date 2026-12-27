/**
 * This package's release identity: its own npm name and the repository git
 * identity, both derived from its manifest, and which package-manager rows are
 * this package's.
 */

import { describe, expect, test } from "bun:test";
import { isOwnRelease, OWN_NAME, REPOSITORY } from "./release.ts";
import type { PackageUpdate } from "./update/types.ts";

describe("this package's release identity", () => {
	test("names its own manifest and derives this repository's git identity", () => {
		expect(OWN_NAME).toBe("@gavin-hu/pi-bytefly");
		expect(REPOSITORY).toBe("github.com/gavin-hu/my-pi-agent");
	});
});

describe("isOwnRelease", () => {
	function npm(displayName: string, scope: "user" | "project" = "user"): PackageUpdate {
		return { source: `npm:${displayName}`, displayName, type: "npm", scope };
	}

	test("accepts this package's own name and refuses another package", () => {
		expect(isOwnRelease(npm(OWN_NAME))).toBe(true);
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

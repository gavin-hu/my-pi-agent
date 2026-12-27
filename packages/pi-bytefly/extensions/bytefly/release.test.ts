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

interface Manifest {
	readonly name: string;
	readonly peerDependencies?: Readonly<Record<string, string>>;
	readonly devDependencies?: Readonly<Record<string, string>>;
}

function manifest(path: string): Manifest {
	return JSON.parse(readFileSync(join(REPO_ROOT, path, "package.json"), "utf8")) as Manifest;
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

describe("the Pi host contract", () => {
	const HOST = [
		"@earendil-works/pi-agent-core",
		"@earendil-works/pi-ai",
		"@earendil-works/pi-coding-agent",
		"@earendil-works/pi-tui",
	] as const;
	const MANIFESTS = [
		"",
		"packages/pi-bytefly",
		"packages/pi-bytefly-code",
		"packages/pi-bytefly-team",
		"packages/pi-bytefly-wechat",
	] as const;

	test("keeps every host package a wildcard peer in all five manifests", () => {
		for (const path of MANIFESTS) {
			const peers = manifest(path).peerDependencies ?? {};
			for (const name of HOST) expect(peers[name], `${path || "."} ${name}`).toBe("*");
		}
	});

	test("states the locked devDependency floor in the base README and the policy", () => {
		const dev = manifest("").devDependencies ?? {};
		const floors = HOST.map((name) => {
			const range = dev[name];
			expect(range, name).toBeDefined();
			const match = /^\D*(\d+\.\d+\.\d+)/u.exec(range ?? "");
			expect(match, range).not.toBeNull();
			return match?.[1] ?? "";
		});
		expect(new Set(floors).size).toBe(1);
		const floor = floors[0] ?? "";
		expect(readFileSync(join(REPO_ROOT, "packages/pi-bytefly/README.md"), "utf8")).toContain(
			`**Pi ${floor} or newer**`,
		);
		expect(readFileSync(join(REPO_ROOT, "CONTRIBUTING.md"), "utf8")).toContain(
			`The supported Pi host floor is \`${floor}\``,
		);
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

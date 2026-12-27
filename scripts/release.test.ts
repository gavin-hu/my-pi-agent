/**
 * The repository's release table: the five npm names one tag publishes, pinned
 * to the five manifests on disk, the one version they share, and the Pi host
 * contract those manifests carry.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_IN_ONE, NAMES, PACKS } from "./release.ts";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

interface Manifest {
	readonly name: string;
	readonly version?: string;
	readonly peerDependencies?: Readonly<Record<string, string>>;
	readonly devDependencies?: Readonly<Record<string, string>>;
}

/** The five manifests: the root all-in-one first, then the four packs. */
const MANIFESTS = ["", ...PACKS.map((pack) => pack.dir)] as const;

function manifest(path: string): Manifest {
	return JSON.parse(readFileSync(join(REPO, path, "package.json"), "utf8")) as Manifest;
}

describe("the five published names", () => {
	test("says one name per pack and the all-in-one, in the staged order", () => {
		expect(NAMES).toEqual([...PACKS.map((pack) => pack.name), ALL_IN_ONE]);
		expect(NAMES).toEqual([
			"@gavin-hu/pi-bytefly",
			"@gavin-hu/pi-bytefly-code",
			"@gavin-hu/pi-bytefly-team",
			"@gavin-hu/pi-bytefly-wechat",
			"@gavin-hu/my-pi-agent",
		]);
	});

	test("holds NAMES to the five manifests", () => {
		const onDisk = MANIFESTS.map((path) => manifest(path).name);
		expect([...NAMES].sort()).toEqual([...onDisk].sort());
		expect(manifest("").name).toBe(ALL_IN_ONE);
		expect(manifest("packages/pi-bytefly").name).toBe("@gavin-hu/pi-bytefly");
	});

	test("keeps all five manifests on one lockstep version", () => {
		const versions = MANIFESTS.map((path) => [path === "" ? "." : path, manifest(path).version] as const);
		for (const [path, version] of versions) expect(version, path).toMatch(/^\d+\.\d+\.\d+/u);
		const summary = versions.map(([path, version]) => `${path}=${version}`).join(" ");
		expect(new Set(versions.map(([, version]) => version)).size, summary).toBe(1);
	});
});

describe("the Pi host contract", () => {
	const HOST = [
		"@earendil-works/pi-agent-core",
		"@earendil-works/pi-ai",
		"@earendil-works/pi-coding-agent",
		"@earendil-works/pi-tui",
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
		expect(readFileSync(join(REPO, "packages/pi-bytefly/README.md"), "utf8")).toContain(`**Pi ${floor} or newer**`);
		expect(readFileSync(join(REPO, "CONTRIBUTING.md"), "utf8")).toContain(
			`The supported Pi host floor is \`${floor}\``,
		);
	});
});

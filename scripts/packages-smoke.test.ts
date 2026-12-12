/**
 * The packaging sweep: each published name's tarball against its own `pi` manifest.
 *
 * `packages-smoke.ts` holds the reading; these are the cases that keep the reading honest, and the one
 * that runs it over the five real tarballs — the card's acceptance criterion, which no suite that imports
 * the checkout can answer.
 */

import { describe, expect, test } from "bun:test";
import { PUBLISHED, type Manifest, pathsOf, smoke, smokeProblems } from "./packages-smoke.ts";

const MANIFEST: Manifest = {
	name: "@gavin-hu/pi-bytefly-code",
	pi: { extensions: ["./extensions/codebase/index.ts"] },
};

describe("a tarball's file list", () => {
	test("keeps the paths, without the directory the packer wraps them in", () => {
		const listing = ["package/package.json", "package/extensions/codebase/index.ts", "", "Total files: 2"].join("\n");
		expect(pathsOf(listing)).toEqual(["extensions/codebase/index.ts", "package.json"]);
	});
});

describe("what a tarball gets wrong", () => {
	test("says nothing when the entry and the manifest agree", () => {
		expect(smokeProblems(MANIFEST, ["extensions/codebase/index.ts", "package.json"])).toEqual([]);
	});

	test("names an entry the tarball does not carry", () => {
		expect(smokeProblems(MANIFEST, ["package.json"])).toEqual([
			"@gavin-hu/pi-bytefly-code: names ./extensions/codebase/index.ts, which the tarball does not carry",
		]);
	});

	test("refuses a suite shipped inside the package", () => {
		const problems = smokeProblems(MANIFEST, ["extensions/codebase/index.ts", "extensions/codebase/tools.test.ts"]);
		expect(problems).toEqual([
			"@gavin-hu/pi-bytefly-code: ships extensions/codebase/tools.test.ts, a suite belongs to the workspace",
		]);
	});

	test("names a skills or themes path the tarball does not hold", () => {
		// The case the root's own `./skills` was: the field resolved before the move and named nothing after it.
		const manifest: Manifest = {
			name: "@gavin-hu/my-pi-agent",
			pi: { extensions: ["./extensions/serve.ts"], skills: ["./skills"], themes: ["./themes/*.json"] },
		};
		const problems = smokeProblems(manifest, ["extensions/serve.ts", "packages/pi-bytefly/skills/doctor/SKILL.md"]);
		expect(problems).toEqual([
			"@gavin-hu/my-pi-agent: declares skills ./skills, which the tarball does not carry",
			"@gavin-hu/my-pi-agent: declares themes ./themes/*.json, which the tarball does not carry",
		]);
	});

	test("accepts a skills directory and a theme glob the tarball does hold", () => {
		const manifest: Manifest = {
			name: "@gavin-hu/my-pi-agent",
			pi: {
				extensions: ["./extensions/serve.ts"],
				skills: ["./packages/pi-bytefly/skills"],
				themes: ["./packages/pi-bytefly/themes/*.json"],
			},
		};
		expect(
			smokeProblems(manifest, [
				"extensions/serve.ts",
				"packages/pi-bytefly/skills/doctor/SKILL.md",
				"packages/pi-bytefly/themes/bytefly.json",
			]),
		).toEqual([]);
	});
});

describe("the five names this workspace publishes", () => {
	test("is four packs and the all-in-one that carries them", () => {
		expect(PUBLISHED.map((pkg) => pkg.name)).toEqual([
			"@gavin-hu/pi-bytefly",
			"@gavin-hu/pi-bytefly-code",
			"@gavin-hu/pi-bytefly-team",
			"@gavin-hu/pi-bytefly-wechat",
			"@gavin-hu/my-pi-agent",
		]);
	});

	test("carries exactly what each manifest names", async () => {
		// The real tarballs: a `files` entry and a `pi` entry are two lists, and only the packed tree says
		// whether they agree. Ten seconds at worst; it packs each package into a temporary directory.
		expect(await smoke()).toEqual([]);
	});
});

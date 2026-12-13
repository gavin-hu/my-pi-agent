/**
 * The packaging sweep: each published name's tarball against its own `pi` manifest.
 *
 * `packages-smoke.ts` holds the reading; these are the cases that keep the reading honest, and the one
 * that runs it over the five real tarballs — the card's acceptance criterion, which no suite that imports
 * the checkout can answer.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_IN_ONE, PUBLISHED } from "./packages.ts";
import { type Manifest, manifestProblems, pathsOf, smoke, smokeProblems } from "./packages-smoke.ts";
import { stage } from "./stage.ts";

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

	test("refuses a files pattern that matches nothing", () => {
		// The shape the four packs shipped: a manifest declaring a docs page and a screenshot it never held.
		const manifest: Manifest = {
			name: "@gavin-hu/pi-bytefly-team",
			files: ["extensions/**", "docs/extensions/**", "!**/*.test.ts"],
			pi: { extensions: ["./extensions/team/index.ts"] },
		};
		expect(smokeProblems(manifest, ["extensions/team/index.ts", "package.json"])).toEqual([
			"@gavin-hu/pi-bytefly-team: files docs/extensions/** matches nothing in the tarball",
		]);
	});

	test("refuses a card image whose file the repository lost", () => {
		// A raw URL of this repository names this tree, so it is read here rather than taken on trust.
		const manifest: Manifest = {
			name: "@gavin-hu/pi-bytefly-team",
			pi: {
				extensions: ["./extensions/team/index.ts"],
				image: "https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/team-board.png",
			},
		};
		const resolves = (path: string): boolean => path === "assets/screens/board.png";
		expect(smokeProblems(manifest, ["extensions/team/index.ts"], resolves)).toEqual([
			"@gavin-hu/pi-bytefly-team: names image https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/team-board.png, which is not in the repository",
		]);
	});

	test("accepts a card image the repository holds, and one that is somebody else's URL", () => {
		const mine: Manifest = {
			name: "team",
			pi: {
				extensions: ["./extensions/team/index.ts"],
				image: "https://raw.githubusercontent.com/gavin-hu/my-pi-agent/main/assets/screens/board.png",
			},
		};
		const theirs: Manifest = {
			name: "team",
			pi: { extensions: ["./extensions/team/index.ts"], image: "https://example.com/a.png" },
		};
		const resolves = (path: string): boolean => path === "assets/screens/board.png";
		expect(smokeProblems(mine, ["extensions/team/index.ts"], resolves)).toEqual([]);
		expect(smokeProblems(theirs, ["extensions/team/index.ts"], resolves)).toEqual([]);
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

describe("what a staged manifest gets wrong", () => {
	const SIGNED: Manifest = {
		name: "@gavin-hu/pi-bytefly-team",
		dependencies: { "@gavin-hu/pi-bytefly": "0.34.0" },
		publishConfig: { access: "public", provenance: true },
	};

	test("says nothing when the manifest is signed and names no workspace range", () => {
		expect(manifestProblems(SIGNED)).toEqual([]);
	});

	test("refuses a tarball that would publish unsigned", () => {
		// The root's own case until this change: a manifest with no `publishConfig` could only publish
		// from a machine that added the flag by hand.
		expect(manifestProblems({ name: "team" })).toEqual([
			"team: staged without publishConfig.provenance, so a publish would be unsigned",
			"team: staged without publishConfig.access public, so the publish would be refused",
		]);
	});

	test("refuses a range no registry knows", () => {
		// What every facet shipped until now: `workspace:*` is a repository range, and npm refuses it.
		const manifest: Manifest = { ...SIGNED, dependencies: { "@gavin-hu/pi-bytefly": "workspace:*" } };
		expect(manifestProblems(manifest)).toEqual([
			"@gavin-hu/pi-bytefly-team: depends on @gavin-hu/pi-bytefly at workspace:*, a range no registry knows",
		]);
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

	test("stages the all-in-one from the four pack directories", () => {
		// Three of the five tarballs cannot be packed where their sources live, so the base's view is the
		// table: one entry per surface, and the packs it reads them from beside it.
		const all = PUBLISHED.find((pkg) => pkg.allInOne !== undefined);
		expect(all?.root).toBe("packages/pi-bytefly");
		expect(all?.allInOne?.carries).toEqual([
			"packages/pi-bytefly-code",
			"packages/pi-bytefly-team",
			"packages/pi-bytefly-wechat",
		]);
	});

	test("stages the all-in-one's nineteen surfaces in the order the root declares", async () => {
		// The root's `pi.extensions` is the git install's list, so the tarball reuses it rather than
		// keeping a second order: nineteen entries, the chrome last, each one a directory of its own.
		const into = mkdtempSync(join(tmpdir(), "pi-stage-order-"));
		try {
			const dir = stage(ALL_IN_ONE, into);
			const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as Manifest;
			const entries = (manifest.pi?.extensions ?? []).map((entry) => entry.split("/").at(-2));
			expect(entries).toHaveLength(19);
			expect(entries.at(-1)).toBe("bytefly");
			expect(new Set(entries).size).toBe(19);
			for (const entry of manifest.pi?.extensions ?? []) expect(existsSync(join(dir, entry))).toBe(true);
		} finally {
			rmSync(into, { recursive: true, force: true });
		}
	});

	test("carries exactly what each manifest names", async () => {
		// The real tarballs: a `files` entry and a `pi` entry are two lists, and only the packed tree says
		// whether they agree. The five packs run at once — in turn they were 22 to 24 seconds, which a full
		// sweep on a busy box starved past this case's budget while nothing was wrong with packaging (#1726).
		expect(await smoke()).toEqual([]);
	});
});

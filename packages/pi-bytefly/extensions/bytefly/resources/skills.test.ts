/**
 * Skill metadata for the panel: the deduped path list the two discovery views
 * make, and the index a real `SKILL.md` load produces.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSkillIndex, resolvedSkillPaths } from "./skills.ts";
import type { Discovery, ResourceItem } from "./types.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-skills-"));
	roots.push(dir);
	return dir;
}

function skillItem(path: string): ResourceItem {
	return { path, enabled: true, metadata: { source: "auto", scope: "user", origin: "top-level" } };
}

function discoveryWith(global: ResourceItem[], effective: ResourceItem[]): Discovery {
	const store = {} as Discovery["stores"]["global"];
	return {
		extensions: { global: [], effective: [] },
		skills: { global, effective },
		stores: { global: store, project: store },
		trusted: true,
	};
}

describe("resolvedSkillPaths", () => {
	test("merges both views once, in order", () => {
		const shared = skillItem("/agent/skills/pdf/SKILL.md");
		const paths = resolvedSkillPaths(
			discoveryWith(
				[shared, skillItem("/agent/skills/one/SKILL.md")],
				[shared, skillItem("/repo/.pi/skills/two/SKILL.md")],
			),
		);
		expect(paths).toEqual([
			"/agent/skills/pdf/SKILL.md",
			"/agent/skills/one/SKILL.md",
			"/repo/.pi/skills/two/SKILL.md",
		]);
	});
});

describe("loadSkillIndex", () => {
	test("answers an empty index for no paths without touching the loader", () => {
		expect(loadSkillIndex([], "/repo", "/agent").size).toBe(0);
	});

	test("maps a loaded skill to its name, description and model flag, and a refused one to its problem", () => {
		const root = tempDir();
		const good = join(root, "pdf", "SKILL.md");
		const bad = join(root, "broken", "SKILL.md");
		mkdirSync(join(root, "pdf"), { recursive: true });
		mkdirSync(join(root, "broken"), { recursive: true });
		writeFileSync(good, ["---", "name: pdf-tools", "description: Read PDFs.", "---", "", "# PDF", ""].join("\n"));
		writeFileSync(bad, ["---", "name: broken-tool", "---", "", "# Broken", ""].join("\n"));

		const index = loadSkillIndex([good, bad], "/repo", "/agent");
		const loaded = index.get(good);
		expect(loaded).toMatchObject({ name: "pdf-tools", description: "Read PDFs.", modelHidden: false });
		expect(loaded?.problem).toBeUndefined();

		const refused = index.get(bad);
		expect(refused).toBeDefined();
		expect(refused?.problem).toBeTruthy();
	});
});

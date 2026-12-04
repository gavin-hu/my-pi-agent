/**
 * What a write names, refuses and replaces.
 *
 * The slug and the stamp a file is called by, the atomic replace that leaves no temp file
 * behind, what the store's containment refuses, the steps a plan ticks, and the feedback a
 * review saves.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { planTitle, slugify, stamp } from "./plans.ts";
import { MAX_STEP_LENGTH } from "./doc/projections.ts";
import { useEnv } from "../../test/helpers/env.ts";
import { fixedPlanDate, planAgentRoot, planStoreFor, planTempRoot } from "../../test/helpers/fixtures/plan.ts";
import { symlinkTest } from "../../test/helpers/platform.ts";

const FIXED = fixedPlanDate();

/** One agent directory for this file: plans live outside the project, so no case reaches the real one. */
const AGENT = planAgentRoot();

let scoped: { restore: () => void } | undefined;
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

describe("plan naming", () => {
	test("turns a title into a lowercase hyphenated slug", () => {
		expect(slugify("Add rate limiting!")).toBe("add-rate-limiting");
	});

	test("strips accents and collapses punctuation", () => {
		expect(slugify("  Café / déjà-vu  ")).toBe("cafe-deja-vu");
	});

	test("falls back to plan when nothing survives", () => {
		expect(slugify("***")).toBe("plan");
		expect(slugify("")).toBe("plan");
	});

	test("caps the slug length and trims a trailing hyphen", () => {
		const slug = slugify("a".repeat(100));
		expect(slug.length).toBeLessThanOrEqual(60);
		expect(slug.endsWith("-")).toBe(false);
	});

	test("stamps a local YYYY-MM-DD-HHmm", () => {
		expect(stamp(FIXED)).toBe("2026-10-08-1530");
	});

	test("derives a human title from a file name", () => {
		expect(planTitle("2026-10-08-1530-add-rate-limiting.md")).toBe("add-rate-limiting");
		expect(planTitle("custom-name.md")).toBe("custom-name");
	});
});

describe("plan store — atomic writes", () => {
	test("rewrites a plan in place without leaving a temp file", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Refine", content: "v1" });

		await store.write(root, { title: "Refine", content: "v2", planPath: file.path });

		const dir = await store.dirFor(root);
		expect(readFileSync(file.path, "utf-8")).toBe("v2");
		// The plan and the revision it replaced, and no temp file: the dotfile is the
		// history this store keeps, not a half-written plan.
		expect(readdirSync(dir).sort()).toEqual([`.${basename(file.path, ".md")}-r001.md`, basename(file.path)].sort());
		expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
	});

	test("a step edit leaves no temp file either", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "## Steps\n- One" });

		await store.setSteps(root, file.path, [{ step: 1, status: "completed", expected: "One" }]);

		const dir = await store.dirFor(root);
		expect(readdirSync(dir).sort()).toEqual([basename(file.path)]);
	});
});

describe("plan store — containment", () => {
	test("refuses to overwrite a dotfile or a non-markdown file beside the plans", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, ".state"), "keep");
		writeFileSync(join(dir, "notes.txt"), "keep");

		await expect(store.write(root, { title: "x", content: "x", planPath: join(dir, ".state") })).rejects.toThrow(
			/markdown plan file/,
		);
		await expect(store.write(root, { title: "x", content: "x", planPath: join(dir, "notes.txt") })).rejects.toThrow(
			/markdown plan file/,
		);

		expect(readFileSync(join(dir, ".state"), "utf-8")).toBe("keep");
		expect(readFileSync(join(dir, "notes.txt"), "utf-8")).toBe("keep");
	});

	symlinkTest("refuses a symlink that points outside the plans directory", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		const outside = join(root, "outside.md");
		writeFileSync(outside, "secret");
		const link = join(dir, "link.md");
		symlinkSync(outside, link);

		expect(await store.read(root, link)).toBeUndefined();
		await expect(store.write(root, { title: "x", content: "pwn", planPath: link })).rejects.toThrow(
			/markdown plan file/,
		);
		expect(readFileSync(outside, "utf-8")).toBe("secret");
	});

	symlinkTest("skips a dangling symlink when choosing a new plan name", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		const target = join(root, "created-by-write.md");
		symlinkSync(target, join(dir, "2026-10-08-1530-dangling.md"));

		const file = await store.write(root, { title: "Dangling", content: "body" });
		expect(file.path).toContain("2026-10-08-1530-dangling-2.md");
		expect(existsSync(target)).toBe(false);
	});

	symlinkTest("refuses a symlinked subdirectory that escapes the plans directory", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const dir = await store.dirFor(root);
		mkdirSync(dir, { recursive: true });
		const outside = mkdtempSync(join(tmpdir(), "pi-plan-outside-"));
		symlinkSync(outside, join(dir, "sub"));

		await expect(
			store.write(root, { title: "x", content: "pwn", planPath: join(dir, "sub", "escape.md") }),
		).rejects.toThrow(/markdown plan file/);
	});
});

describe("plan store — setSteps", () => {
	test("refuses a stale expected text and writes nothing", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "## Steps\n- [ ] One\n- [ ] Two" });

		await expect(
			store.setSteps(root, file.path, [{ step: 2, status: "completed", expected: "Wire it" }]),
		).rejects.toThrow(/Step 2 no longer reads "Wire it"/);
		expect(readFileSync(file.path, "utf-8")).toBe("## Steps\n- [ ] One\n- [ ] Two");
	});

	test("accepts an expected text that matches after normalization", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "## Steps\n1. Add the cache\n2. Wire it" });

		const updated = await store.setSteps(root, file.path, [
			{ step: 1, status: "completed", expected: " add   the CACHE " },
		]);
		expect(updated.content).toBe("## Steps\n1. [x] Add the cache\n2. Wire it");
	});

	test("ticks a step past the display cap with the line the file holds", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const long = "x".repeat(MAX_STEP_LENGTH + 40);
		const file = await store.write(root, { title: "Steps", content: `## Steps\n- [ ] ${long}` });

		// The file's own line, which is what a model reads and passes back: it used to be refused
		// because the guard compared against the shortened form nobody could see.
		const updated = await store.setSteps(root, file.path, [{ step: 1, status: "completed", expected: long }]);
		expect(updated.content).toBe(`## Steps\n- [x] ${long}`);
	});

	test("ticks off a step and returns the rewritten plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "## Steps\n1. One\n2. Two" });

		const updated = await store.setSteps(root, file.path, [{ step: 2, status: "completed", expected: "Two" }]);
		expect(updated.content).toBe("## Steps\n1. One\n2. [x] Two");
		expect(readFileSync(file.path, "utf-8")).toBe("## Steps\n1. One\n2. [x] Two");
	});

	test("applies a batch in one write", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "## Steps\n1. One\n2. Two\n3. Three" });

		const updated = await store.setSteps(root, file.path, [
			{ step: 1, status: "completed", expected: "One" },
			{ step: 3, status: "completed", expected: "Three" },
		]);
		expect(updated.content).toBe("## Steps\n1. [x] One\n2. Two\n3. [x] Three");
	});

	test("rejects an out-of-range step without touching the file", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "- One" });

		await expect(
			store.setSteps(root, file.path, [
				{ step: 1, status: "completed", expected: "One" },
				{ step: 3, status: "completed", expected: "Three" },
			]),
		).rejects.toThrow(/out of range/);
		expect(readFileSync(file.path, "utf-8")).toBe("- One");
	});

	test("names the valid range, or that the plan has no steps", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Steps", content: "Just prose." });

		await expect(store.setSteps(root, file.path, [{ step: 1, status: "completed", expected: "One" }])).rejects.toThrow(
			/it has no steps/,
		);
	});

	test("rejects a missing or outside plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		writeFileSync(join(root, "outside.md"), "- One");

		await expect(
			store.setSteps(root, join(root, ".pi", "plans", "nope.md"), [{ step: 1, status: "completed", expected: "One" }]),
		).rejects.toThrow(/No plan file/);
		await expect(
			store.setSteps(root, join(root, "outside.md"), [{ step: 1, status: "completed", expected: "One" }]),
		).rejects.toThrow(/No plan file/);
	});
});

describe("plan store — saveFeedback", () => {
	test("writes feedback into the plan and returns the updated content", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Review", content: "# Plan\n- [ ] step" });

		const updated = await store.saveFeedback(root, file.path, [{ anchor: 2, comment: "too vague" }]);
		expect(updated.content).toBe("# Plan\n- [ ] step\n> [!REVIEW] too vague");
		expect(readFileSync(file.path, "utf-8")).toBe(updated.content);
	});

	test("replaces earlier feedback instead of accumulating", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Review", content: "- [ ] step" });

		await store.saveFeedback(root, file.path, [{ anchor: 0, comment: "first" }]);
		const updated = await store.saveFeedback(root, file.path, [{ anchor: 0, comment: "second" }]);
		expect(updated.content).toBe("- [ ] step\n> [!REVIEW] second");
	});

	test("rejects a missing or outside plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		writeFileSync(join(root, "outside.md"), "- One");

		await expect(store.saveFeedback(root, join(root, ".pi", "plans", "nope.md"), [])).rejects.toThrow(/No plan file/);
		await expect(store.saveFeedback(root, join(root, "outside.md"), [])).rejects.toThrow(/No plan file/);
	});
});

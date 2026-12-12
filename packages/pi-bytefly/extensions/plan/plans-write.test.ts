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
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { readPlanDocument } from "./doc/projections.ts";
import { pageRevision } from "./doc/digest.ts";
import { withDraftNote } from "./plan-note.ts";
import { useEnv } from "../../../../test/helpers/env.ts";
import { fixedPlanDate, planAgentRoot, planStoreFor, planTempRoot } from "../../../../test/helpers/fixtures/plan.ts";
import { symlinkTest } from "../../../../test/helpers/platform.ts";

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

describe("plan store — saveFeedback", () => {
	/** A body with a section a note can be filed under, closed by the schema this build reads. */
	const BODY = "# Plan\n\n## Steps\n- [ ] step\n";
	const composed = `${BODY}\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;

	test("writes the notes into the plan and returns the updated content", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Review", content: composed });
		const note = { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "too vague" };

		const updated = await store.saveFeedback(root, file.path, [note]);
		const read = readPlanDocument(updated.content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes).toEqual([note]);
		expect(readFileSync(file.path, "utf-8")).toBe(updated.content);
	});

	test("replaces earlier notes instead of accumulating", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Review", content: composed });

		await store.saveFeedback(root, file.path, [{ at: "2026-12-09T10:00:00.000Z", section: "steps", text: "first" }]);
		const updated = await store.saveFeedback(root, file.path, [
			{ at: "2026-12-09T10:01:00.000Z", section: "steps", text: "second" },
		]);
		const read = readPlanDocument(updated.content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes).toEqual([{ at: "2026-12-09T10:01:00.000Z", section: "steps", text: "second" }]);
	});

	test("rejects a missing or outside plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		writeFileSync(join(root, "outside.md"), "- One");

		await expect(store.saveFeedback(root, join(root, ".pi", "plans", "nope.md"), [])).rejects.toThrow(/No plan file/);
		await expect(store.saveFeedback(root, join(root, "outside.md"), [])).rejects.toThrow(/No plan file/);
	});
});

describe("plan store — a draft note is the plan's list, edited", () => {
	/** A body with two sections a draft can be filed under. */
	const BODY = "# Plan\n\n## Steps\n- [ ] step\n\n## Risks\n- one\n";
	const composed = `${BODY}\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;

	/** The route's own shape: read the plan, merge one draft, save the list it merged. */
	async function draft(
		store: ReturnType<typeof planStoreFor>,
		root: string,
		path: string,
		note: { at: string; section: string; text: string },
	): Promise<void> {
		const current = await store.read(root, path);
		if (!current) throw new Error("the plan went missing");
		const content = withDraftNote(current.content, note);
		const read = readPlanDocument(content);
		if (!read.ok) throw new Error(read.error.message);
		await store.saveFeedback(root, path, read.document.notes, { expect: pageRevision(current.content) });
	}

	test("joins the list a round left, instead of replacing it, and says it is a draft", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Draft", content: composed });
		await store.saveFeedback(root, file.path, [{ at: "2026-12-09T10:00:00.000Z", section: "steps", text: "sent" }]);

		await draft(store, root, file.path, { at: "2026-12-09T10:01:00.000Z", section: "risks", text: "unsent" });

		const read = readPlanDocument((await store.read(root, file.path))?.content ?? "");
		if (!read.ok) throw new Error(read.error.message);
		expect(read.document.notes).toEqual([
			{ at: "2026-12-09T10:00:00.000Z", section: "steps", text: "sent" },
			{ at: "2026-12-09T10:01:00.000Z", section: "risks", text: "unsent", draft: true },
		]);
	});

	test("the later instant wins at one place, so a replayed write cannot clobber it", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Draft", content: composed });
		await draft(store, root, file.path, { at: "2026-12-09T10:01:00.000Z", section: "risks", text: "newer" });

		// The network's order is not the record's: an older draft arriving late is not news.
		await draft(store, root, file.path, { at: "2026-12-09T10:00:00.000Z", section: "risks", text: "older" });

		const read = readPlanDocument((await store.read(root, file.path))?.content ?? "");
		if (!read.ok) throw new Error(read.error.message);
		expect(read.document.notes).toEqual([
			{ at: "2026-12-09T10:01:00.000Z", section: "risks", text: "newer", draft: true },
		]);
	});

	test("a save of the same words without the flag promotes it: sending is what ends a draft", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Draft", content: composed });
		await draft(store, root, file.path, { at: "2026-12-09T10:00:00.000Z", section: "risks", text: "unsent" });

		const updated = await store.saveFeedback(root, file.path, [
			{ at: "2026-12-09T10:00:00.000Z", section: "risks", text: "unsent" },
		]);

		const read = readPlanDocument(updated.content);
		if (!read.ok) throw new Error(read.error.message);
		expect(read.document.notes).toEqual([{ at: "2026-12-09T10:00:00.000Z", section: "risks", text: "unsent" }]);
		// The file no longer says it is a draft: a promoted note is the plan's, and the model's.
		expect(updated.content).not.toContain('"draft"');
	});
});

/**
 * The quick-open palette's bundle and the answer it words itself from.
 *
 * The rendered empty states are Chrome-driven and live in `web-e2e/tests/codebase/browse.e2e.ts`
 * (#1838); the bundle's two string facts and the refused-folders answer stay in the gate.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testMountSource } from "../../../../../../test/helpers/serve.ts";
import { treeBase } from "../../../../../../test/helpers/fixtures/file-browse.ts";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { openPage, type Page as FileServer } from "../../page.ts";
import { CLIENT_JS } from "./client.ts";

const CASE_MS = 30_000;

let skippedRoot: FileServer | undefined;
let base = "";

beforeAll(async () => {
	base = mkdtempSync(join(tmpdir(), "pi-palette-"));
	const dirty = join(base, "dirty");
	mkdirSync(join(dirty, ".git"), { recursive: true });
	mkdirSync(join(dirty, "node_modules"), { recursive: true });
	writeFileSync(join(dirty, "README.md"), "# dirty\n");
	const outcome = await openPage({
		root: dirty,
		config: { ...DEFAULT_CONFIG, live: false },
		mount: testMountSource(),
		session: "palette-dirty",
	});
	if (outcome.kind !== "served") throw new Error(outcome.reason);
	skippedRoot = outcome.page;
}, CASE_MS);

afterAll(async () => {
	await skippedRoot?.close();
	if (base !== "") rmSync(base, { recursive: true, force: true });
}, CASE_MS);

describe("the palette's bundle", () => {
	test("takes the refused folders from the answer, not from a copy in the client", () => {
		expect(CLIENT_JS).toContain("paletteSkipped = data.skipped || []");
		// One owner: the set is `INDEX_IGNORED_DIRS` in files/index.ts, and the bundle names
		// neither directory, so a name added there reaches this message with no client edit.
		expect(CLIENT_JS).not.toContain("node_modules");
		expect(CLIENT_JS).not.toContain('".git"');
	});

	test("parses once spliced, which a fragment's escaping can undo", () => {
		// The fragments are template literals: an escape written for the browser is eaten by the
		// literal first, so a case that only greps the bundle stays green on a page that throws.
		expect(() => new Function(CLIENT_JS)).not.toThrow();
	});
});

describe("the answer the palette words itself from", () => {
	test("carries the folders the index refused, so the page can name them", async () => {
		if (skippedRoot === undefined) throw new Error("the suite's page was not served");
		const response = await fetch(`${treeBase(skippedRoot)}api/files?q=`);
		expect(response.status).toBe(200);
		const payload = (await response.json()) as { total: number; skipped: string[] };
		expect(payload.skipped).toEqual([".git", "node_modules"]);
		expect(payload.total).toBeGreaterThan(0);
	});
});

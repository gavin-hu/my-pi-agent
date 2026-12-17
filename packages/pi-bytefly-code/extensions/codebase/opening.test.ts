/**
 * The landing decision as a served script.
 *
 * The bare landing and the stored-view navigations are Chrome-driven and live in
 * `web-e2e/tests/codebase/browse.e2e.ts` (#1838); the served file itself is a string the gate can
 * read, so its two facts stay here.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { DEFAULT_CONFIG } from "./config/browse.ts";
import { openPage, type Page as CodebasePage } from "./page.ts";

const CASE_MS = 30_000;

let server: CodebasePage | undefined;
let root = "";

describe("the bare landing", () => {
	beforeAll(async () => {
		root = mkdtempSync(join(tmpdir(), "pi-codebase-opening-"));
		writeFileSync(join(root, "README.txt"), "read first\n");
		const outcome = await openPage({
			root,
			config: { ...DEFAULT_CONFIG, live: false },
			mount: testMountSource(),
			session: "opening",
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		server = outcome.page;
	}, CASE_MS);

	afterAll(async () => {
		await server?.close();
		if (root !== "") rmSync(root, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"serves the decision as a file, because a page may not run a tag of its own",
		async () => {
			if (server === undefined) throw new Error("the suite's page was not served");
			const answer = await fetch(new URL("landing.js", server.url));
			expect(answer.status).toBe(200);
			const body = await answer.text();
			// The two facts the page would otherwise have had to write into a tag: every view's
			// address, and the one address that is a landing.
			expect(body).toContain('"review":"/code/review"');
			expect(body).toContain('"/code"');
			expect(body).toContain("localStorage.getItem");
		},
		CASE_MS,
	);
});

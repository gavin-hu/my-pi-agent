/**
 * The Browse page over a real repository: the tree, rendered files, palette, keys, live status and
 * the crossing into the Review page.
 */

import type { Page } from "@playwright/test";
import { describe, expect, test } from "../../../fixtures/test.ts";
import {
	mountRealCode,
	openRealTab,
	realRepo,
	TINY_PNG,
	unexpectedErrors,
	type PageDoc,
} from "../../../fixtures/code-real.ts";

function dirtyRepo() {
	const repo = realRepo();
	repo.write(
		"src/app.ts",
		["export function start(): void {", "  const ready = true;", "  return;", "}", ""].join("\n"),
	);
	repo.write(
		"README.md",
		[
			"# Demo",
			"",
			"A [guide](docs/guide.md) and an ![image](img/dot.png).",
			"",
			"<div>raw block</div>",
			"",
			"<script>alert(1)</script>",
			"",
		].join("\n"),
	);
	repo.write("docs/guide.md", "# Guide\n\nLine one.\n");
	repo.write("img/dot.png", TINY_PNG);
	repo.write("bin.dat", Buffer.from([0, 1, 2, 3, 0, 4, 5]));
	repo.commit("base");
	repo.git(["checkout", "-b", "feature"]);
	repo.write(
		"src/app.ts",
		["export function start(): void {", "  const ready = false;", "  return;", "}", ""].join("\n"),
	);
	repo.commit("feature change");
	repo.write("docs/guide.md", "# Guide\n\nLine one changed in the worktree.\n");
	repo.write("src/staged.ts", "export const staged = 1;\n");
	repo.git(["add", "src/staged.ts"]);
	repo.write("notes/new.md", "# New note\n");
	return repo;
}

function storage(page: Page, key: string): Promise<string | null> {
	return page.evaluate(
		(k) =>
			(
				globalThis as unknown as { localStorage: { getItem(name: string): string | null } }
			).localStorage.getItem(k),
		key,
	);
}

function setStorage(page: Page, key: string, value: string): Promise<void> {
	return page.evaluate(
		([k, v]) =>
			(
				globalThis as unknown as { localStorage: { setItem(name: string, text: string): void } }
			).localStorage.setItem(k, v),
		[key, value] as const,
	);
}

describe("the Browse page over a real repository", () => {
	test("reads the tree, rendered files, palette, tree keys and theme", async () => {
		const repo = dirtyRepo();
		const real = await mountRealCode(repo);
		const tab = await openRealTab(real.url);
		const page = tab.page;

		expect(await page.title()).toContain("browse ·");
		await expect(page.locator(".browse-git").first()).toContainText("feature");
		const changes = page.locator("#browse-changes").first();
		await expect(changes).toBeVisible();
		await expect(changes).toContainText("3 changes");
		await expect(changes).toHaveAttribute("href", "/code/review");
		await expect(page.locator("table.browse-listing .browse-change")).toHaveCount(3);
		await expect(page.locator("nav.bf-tree .browse-change")).toHaveCount(3);

		// Sorting is remembered across a reload.
		const names = (): Promise<Array<string | null>> =>
			page.locator("table.browse-listing tbody tr").evaluateAll((rows) =>
				rows.map((row) => row.getAttribute("data-name")),
			);
		await page.locator('th .bf-sort[data-sort="name"]').click();
		expect((await names())[0]).toBe("src");
		await page.reload({ waitUntil: "load" });
		expect((await names())[0]).toBe("src");
		await page.locator('th .bf-sort[data-sort="name"]').click();
		expect((await names())[0]).toBe(".git");

		// Markdown is rendered safely and its raw mode shows the source.
		await page.goto(`${real.origin}/code/view/README.md`, { waitUntil: "load" });
		const prose = page.locator("article.bf-md");
		await expect(prose).toBeVisible();
		await expect(prose.locator("a").first()).toHaveAttribute("href", "/code/view/docs/guide.md");
		await expect(prose.locator("img").first()).toHaveAttribute("src", "/code/raw/img/dot.png");
		await expect(prose.locator("div", { hasText: "raw block" })).toBeVisible();
		await expect(prose.locator("script")).toHaveCount(0);
		await page.goto(`${real.origin}/code/view/README.md?raw=1`, { waitUntil: "load" });
		await expect(page.locator('pre.bf-code[data-path="README.md"]')).toBeVisible();
		await expect(page.locator("pre.bf-code")).toContainText("<div>raw block</div>");

		await page.goto(`${real.origin}/code/view/bin.dat`, { waitUntil: "load" });
		await expect(page.locator(".bf-empty__title")).toHaveText("Looks like a binary file.");
		await page.goto(`${real.origin}/code/view/img/dot.png`, { waitUntil: "load" });
		await expect(page.locator(".bf-media img")).toBeVisible();
		await page.goto(`${real.origin}/code/view/nope.txt`, { waitUntil: "load" });
		await expect(page.locator(".bf-empty__code")).toHaveText("404");
		await expect(page.locator(".bf-empty__title")).toHaveText("That path does not exist.");
		await expect(page.locator("nav.bf-tree .cb-rail-row")).not.toHaveCount(0);
		await expect(page.locator("#cb-view a")).toHaveCount(2);
		await expect(page.locator("#cb-view a").first()).toHaveText("Browse");
		await expect(page.locator("#cb-view a").nth(1)).toContainText("Review");

		// The tree lazily loads a folder and marks a changed child from the last frame.
		await page.goto(real.url, { waitUntil: "load" });
		await page
			.locator('nav.bf-tree li:has(> .cb-rail-row[data-path="docs"]) > .bf-tree__tw--toggle')
			.click();
		const child = page.locator('nav.bf-tree .cb-rail-row[data-path="docs/guide.md"]');
		await expect(child).toBeVisible();
		await expect(child.locator(".browse-change")).toBeVisible();

		// Quick open answers a query and returns focus to its trigger when closed.
		await page.keyboard.press("/");
		const dialog = page.getByRole("dialog", { name: "Quick open a file" });
		await expect(dialog).toBeVisible();
		await expect(page.locator("#quick-open")).toHaveAttribute("aria-expanded", "true");
		await page.keyboard.type("guide");
		await expect(page.locator(".bf-dialog__status")).toHaveText("1 match");
		await expect(page.locator(".bf-dialog__option")).toHaveText(["docs/guide.md"]);
		await page.keyboard.press("Escape");
		await expect(dialog).toBeHidden();
		await expect(page.locator("#quick-open")).toHaveAttribute("aria-expanded", "false");
		await expect(page.locator("#quick-open")).toBeFocused();
		await page.keyboard.press("/");
		await page.keyboard.type("guide");
		await expect(page.locator(".bf-dialog__option")).toHaveText(["docs/guide.md"]);
		await page.keyboard.press("Enter");
		await page.waitForURL(/\/code\/view\/docs\/guide\.md$/, { timeout: 5000 });

		// The key sheet, fold-all and the theme toggle answer and remember.
		await page.goto(real.url, { waitUntil: "load" });
		await page.keyboard.press("?");
		await expect(page.locator("#keys-dialog")).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.locator("#keys-dialog")).toBeHidden();
		await page.locator("#fold-all").click();
		await expect(page.locator("#fold-all")).toHaveText("expand all");
		await page.locator("#fold-all").click();
		await expect(page.locator("#fold-all")).toHaveText("fold all");

		const before = await (page.evaluate(
			() =>
				(
					globalThis as unknown as { document: PageDoc }
				).document.documentElement.getAttribute("data-theme"),
		) as Promise<string | null>);
		await page.locator("#theme-toggle").click();
		const after = await page.evaluate(
			() =>
				(
					globalThis as unknown as { document: PageDoc }
				).document.documentElement.getAttribute("data-theme"),
		);
		expect(after).not.toBe(before);
		expect(await storage(page, "pi-web-theme")).not.toBeNull();
		await page.reload({ waitUntil: "load" });
		expect(
			await page.evaluate(
				() =>
					(
						globalThis as unknown as { document: PageDoc }
					).document.documentElement.getAttribute("data-theme"),
			),
		).toBe(after);

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});

	test("pushes live changes, reloads a moved file page, and crosses to the review at a line", async () => {
		const repo = realRepo();
		repo.write(
			"src/app.ts",
			["export function start(): void {", "  const ready = true;", "  return;", "}", ""].join("\n"),
		);
		repo.write("README.md", "# Demo\n\nA body.\n");
		repo.commit("base");
		const real = await mountRealCode(repo);
		const tab = await openRealTab(real.url);
		const page = tab.page;

		await expect(page.locator("#live-state").first()).toContainText("live", { timeout: 5000 });
		await expect(page.locator("#browse-changes").first()).toBeHidden();

		// A file appearing on disk reaches the tick's chip and reveals the reload for the new row.
		repo.write("notes/new.md", "# New\n");
		await expect(page.locator("#browse-changes").first()).toBeVisible({ timeout: 5000 });
		await expect(page.locator("#browse-changes").first()).toContainText("1 change");
		await expect(page.locator("#reload-hint")).toBeVisible({ timeout: 5000 });
		await page.locator("#reload-hint").click();
		await page.waitForLoadState("load");
		await expect(page.locator('table.browse-listing tr[data-path="notes"] .browse-change')).toBeVisible();
		await expect(page.locator('nav.bf-tree .cb-rail-row[data-path="notes"] .browse-change')).toBeVisible();

		// A file whose bytes moved reveals the reload hint.
		await page.goto(`${real.origin}/code/view/README.md`, { waitUntil: "load" });
		repo.write("README.md", "# Demo\n\nChanged on disk.\n");
		await expect(page.locator("#reload-hint")).toBeVisible({ timeout: 5000 });

		// The changed file's menu crosses to the review, carrying the selected line.
		repo.write(
			"src/app.ts",
			["export function start(): void {", "  const ready = false;", "  return;", "}", ""].join("\n"),
		);
		// The live tick has to read the new worktree before the file page's own server render can
		// name this file as changed (the git readers cache for a short window).
		await expect(page.locator("#browse-changes").first()).toContainText("3 changes", { timeout: 5000 });
		await page.goto(`${real.origin}/code/view/src/app.ts`, { waitUntil: "load" });
		await expect(page.locator("#browse-changes").first()).toBeVisible();
		const lines = page.locator("pre.bf-code .bf-code__line");
		await lines.nth(1).click();
		await page.keyboard.down("Shift");
		await lines.nth(2).click();
		await page.keyboard.up("Shift");
		await page.locator("#file-menu-trigger").click();
		const viewDiff = page.locator("#view-diff");
		await expect(viewDiff).toHaveAttribute("href", /\/code\/review\/new\?file=src%2Fapp\.ts&line=2/);
		await viewDiff.click();
		await page.waitForURL(/\/code\/review\/new\?file=src%2Fapp\.ts&line=2/, { timeout: 5000 });
		await expect(page.locator(".rv-file")).toHaveCount(1);
		await expect(page.locator('.rv-file[data-path="src/app.ts"]')).toBeVisible();

		// The landing re-opens the view the tab read last, and a stored browse view lands on the tree.
		await setStorage(page, "codebase-view", "browse");
		await page.goto(`${real.origin}/code`, { waitUntil: "load" });
		await page.waitForURL(/\/code\/browse$/, { timeout: 5000 });
		await setStorage(page, "codebase-view", "review");
		await page.goto(`${real.origin}/code`, { waitUntil: "load" });
		await page.waitForURL(/\/code\/review#/, { timeout: 5000 });

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});
});

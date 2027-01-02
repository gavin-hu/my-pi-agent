/**
 * The real-repository edges the stubbed suites cannot see: a repository with no detectable base,
 * a conflicted worktree, the caps, a plain non-repository directory, and the responsive layout.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { describe, expect, test, tempDir } from "../../../fixtures/test.ts";
import {
	mountRealCode,
	openRealTab,
	realRepo,
	unexpectedErrors,
	type PageDoc,
} from "../../../fixtures/code-real.ts";

function files(page: Page): Promise<Array<string | null>> {
	return page
		.locator(".rv-file")
		.evaluateAll((sections) => sections.map((section) => section.getAttribute("data-path")));
}

function measure(page: Page) {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: PageDoc }).document;
		const seen = new Set<string>();
		const dups: string[] = [];
		const nodes = doc.querySelectorAll("[id]");
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (node === undefined || node.id === "") continue;
			if (seen.has(node.id)) dups.push(node.id);
			seen.add(node.id);
		}
		const sidebar = doc.querySelector("details.bf-app__sidebar");
		return {
			scrollWidth: doc.documentElement.scrollWidth,
			clientWidth: doc.documentElement.clientWidth,
			dups,
			sidebarOpen: sidebar === null ? null : sidebar.getAttribute("open") !== null,
		};
	});
}

describe("the code pages' real-repository edges", () => {
	test("a repository without main or master still opens the base-free presets and typed pairs", async () => {
		const repo = realRepo();
		repo.git(["checkout", "-b", "trunk"]);
		repo.write("a.txt", "one\n");
		repo.commit("one");
		repo.write("a.txt", "two\n");
		repo.commit("two");
		repo.write("a.txt", "three\n");
		repo.write("b.txt", "b\n");
		repo.git(["add", "b.txt"]);
		const real = await mountRealCode(repo);
		const tab = await openRealTab(`${real.origin}/code/review/new?scope=worktree`);
		const page = tab.page;

		expect(await files(page)).toEqual(["a.txt"]);
		await expect(page.locator("#cb-facts")).toContainText("index → working tree");
		await page.goto(`${real.origin}/code/review/new?scope=staged`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["b.txt"]);
		await page.goto(`${real.origin}/code/review/new?scope=uncommitted`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["a.txt", "b.txt"]);
		await page.goto(`${real.origin}/code/review/new?scope=last`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["a.txt"]);

		const change = await page.goto(`${real.origin}/code/review/new?scope=change`, { waitUntil: "load" });
		expect(change?.status()).toBe(400);
		await expect(page.locator(".bf-empty__title")).toHaveText("No comparison to show");
		await expect(page.locator(".bf-empty__sub").first()).toContainText("no base branch found");
		const branch = await page.goto(`${real.origin}/code/review/new?scope=branch`, { waitUntil: "load" });
		expect(branch?.status()).toBe(400);

		await page.goto(`${real.origin}/code/review/new?from=HEAD~1&to=HEAD`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["a.txt"]);
		await expect(page.locator(".rv-file__head")).toBeVisible();

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});

	test("a conflicted worktree lists its path once, and the file and line caps say what they cut", async () => {
		const conflict = realRepo();
		conflict.write("conflict.txt", "base\n");
		conflict.commit("base");
		conflict.git(["checkout", "-b", "feature"]);
		conflict.write("conflict.txt", "feature\n");
		conflict.commit("feature");
		conflict.git(["checkout", "main"]);
		conflict.write("conflict.txt", "main\n");
		conflict.commit("main change");
		try {
			conflict.git(["merge", "feature"]);
		} catch {
			// The conflict is the fixture this case reads.
		}
		const conflicted = await mountRealCode(conflict);
		const tab = await openRealTab(`${conflicted.origin}/code/review/new?scope=worktree`);
		await expect(tab.page.locator(".rv-file")).toHaveCount(1);
		expect(await files(tab.page)).toEqual(["conflict.txt"]);
		await expect(tab.page.locator(".rv-file__note")).toContainText("This file is unmerged");
		await tab.page.goto(`${conflicted.origin}/code/review/new?scope=staged`, { waitUntil: "load" });
		await expect(tab.page.locator(".rv-file")).toHaveCount(1);
		expect(await files(tab.page)).toEqual(["conflict.txt"]);
		await conflicted.close();
		conflict.close();

		const capped = realRepo();
		capped.write("a.txt", "a\n");
		capped.write("b.txt", "b\n");
		capped.write("c.txt", "c\n");
		capped.commit("base");
		capped.git(["checkout", "-b", "feature"]);
		capped.write("a.txt", "a2\n");
		capped.write("b.txt", "b2\n");
		capped.write("c.txt", Array.from({ length: 30 }, (_, index) => `c${index}`).join("\n"));
		capped.commit("feature");
		const byFiles = await mountRealCode(capped, { maxFiles: 2, base: "main" });
		const filesTab = await openRealTab(`${byFiles.origin}/code/review/new?scope=branch`);
		await expect(filesTab.page.locator(".rv-file")).toHaveCount(2);
		await expect(filesTab.page.locator(".rv-banner")).toContainText("1 more file");
		await byFiles.close();
		const byLines = await mountRealCode(capped, { maxLines: 8, base: "main" });
		const linesTab = await openRealTab(`${byLines.origin}/code/review/new?scope=branch`);
		await expect(linesTab.page.locator('.rv-file[data-path="c.txt"] .rv-file__note')).toContainText(
			"Showing the first",
		);
		expect(unexpectedErrors(filesTab)).toEqual([]);
		expect(unexpectedErrors(linesTab)).toEqual([]);
		await byLines.close();
		capped.close();
	});

	test("outside a repository Browse reads the folder and Review says why it cannot compare", async () => {
		const plain = mkdtempSync(join(tempDir("code-plain"), "plain-"));
		writeFileSync(join(plain, "README.md"), "# Plain\n");
		const real = await mountRealCode({ root: plain }, { config: { live: false } });
		const tab = await openRealTab(`${real.origin}/code/browse/`);
		const page = tab.page;
		await expect(page.locator(".browse-git")).toHaveCount(0);
		await expect(page.locator('table.browse-listing tr[data-path="README.md"]')).toBeVisible();
		const worktree = await page.goto(`${real.origin}/code/review/new?scope=worktree`, { waitUntil: "load" });
		expect(worktree?.status()).toBe(200);
		await expect(page.locator(".bf-empty__title")).toHaveText("No diff to review");
		await expect(page.locator(".bf-empty__sub").first()).toContainText("the working directory is not a git repository");
		const change = await page.goto(`${real.origin}/code/review/new?scope=change`, { waitUntil: "load" });
		expect(change?.status()).toBe(400);
		await expect(page.locator(".bf-empty__title")).toHaveText("No comparison to show");
		await expect(page.locator(".bf-empty__sub").first()).toContainText("the working directory is not a git repository");
		expect(unexpectedErrors(tab)).toEqual([]);
		await real.close();
		rmSync(plain, { recursive: true, force: true });
	});

	test("every page holds 390, 900 and 1280 in both themes without overflow or duplicate ids", async () => {
		const repo = realRepo();
		repo.write("src/long.ts", `${"const value = \"a long line that keeps going\";".repeat(8)}\n`);
		repo.write("README.md", "# Demo\n\nA body.\n");
		repo.commit("base");
		repo.git(["checkout", "-b", "feature"]);
		repo.write("src/long.ts", `${"const changed = \"a long line that keeps going\";".repeat(8)}\n`);
		repo.commit("feature change");
		repo.write("README.md", "# Demo\n\nChanged in the worktree.\n");
		const real = await mountRealCode(repo);
		const paths = [
			{ name: "browse", path: "/code/browse/" },
			{ name: "file", path: "/code/view/src/long.ts" },
			{ name: "review", path: "/code/review/new?scope=change" },
			{ name: "whole", path: "/code/review/new?scope=change&file=src%2Flong.ts&whole=1" },
		] as const;
		for (const width of [390, 900, 1280]) {
			const tab = await openRealTab(real.url, { width, height: 900 });
			const page = tab.page;
			for (const theme of ["light", "dark"] as const) {
				await page.evaluate(
					(value) =>
						(
							globalThis as unknown as { localStorage: { setItem(name: string, text: string): void } }
						).localStorage.setItem("pi-web-theme", value),
					theme,
				);
				for (const entry of paths) {
					await page.goto(`${real.origin}${entry.path}`, { waitUntil: "load" });
					const metrics = await measure(page);
					expect(metrics.scrollWidth, `${entry.name} ${width} ${theme}`).toBeLessThanOrEqual(
						metrics.clientWidth + 1,
					);
					expect(metrics.dups, `${entry.name} ${width} ${theme}`).toEqual([]);
					if (entry.name === "browse") expect(metrics.sidebarOpen).toBe(width > 900);
					if (entry.name === "review") {
						await page.locator("#rv-compare-trigger").click();
						const box = await page.locator("#rv-compare .bf-menu__list").evaluate((node) => {
							const el = node as unknown as { getBoundingClientRect(): { left: number; right: number } };
							const rect = el.getBoundingClientRect();
							return { left: rect.left, right: rect.right };
						});
						expect(box.left).toBeGreaterThanOrEqual(0);
						expect(box.right).toBeLessThanOrEqual(width);
					}
				}
			}
			expect(unexpectedErrors(tab), `width ${width}`).toEqual([]);
			expect(tab.requestsFailed, `width ${width}`).toEqual([]);
			await tab.context.close();
		}
		await real.close();
		repo.close();
	});
});

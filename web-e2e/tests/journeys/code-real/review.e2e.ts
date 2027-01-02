/**
 * The Review page over a real repository: the presets and sides, renamed and deleted whole files,
 * comments/drafts/send across two live tabs, the compare menu, scope refusal, stale writes and a
 * replaced review's stale address.
 */

import type { Page } from "@playwright/test";
import { describe, expect, test } from "../../../fixtures/test.ts";
import { mountRealCode, openRealTab, realRepo, unexpectedErrors } from "../../../fixtures/code-real.ts";

function featureRepo() {
	const repo = realRepo();
	repo.write(
		"src/app.ts",
		["export function start(): void {", "  const ready = true;", "  return;", "}", ""].join("\n"),
	);
	repo.write("docs/guide.md", "# Guide\n\nLine one.\n");
	repo.write("old.txt", "old line 1\nold line 2\n");
	repo.write("deleted.txt", "deleted content\n");
	repo.commit("base");
	repo.git(["checkout", "-b", "feature"]);
	repo.git(["rm", "-q", "deleted.txt"]);
	repo.git(["mv", "old.txt", "new.txt"]);
	repo.write("new.txt", "old line 1\nnew line 2\n");
	repo.git(["add", "new.txt"]);
	repo.commit("rename");
	repo.write(
		"src/app.ts",
		["export function start(): void {", "  const ready = false;", "  return;", "}", ""].join("\n"),
	);
	repo.commit("feature change");
	repo.write("docs/guide.md", "# Guide\n\nLine one changed.\n");
	repo.write("src/staged.ts", "export const staged = 1;\n");
	repo.git(["add", "src/staged.ts"]);
	repo.write("notes/new.md", "# New note\n");
	return repo;
}

function files(page: Page): Promise<Array<string | null>> {
	return page
		.locator(".rv-file")
		.evaluateAll((sections) => sections.map((section) => section.getAttribute("data-path")));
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

describe("the Review page over a real repository", () => {
	test("opens every preset, reads a rename and its old side, and dismisses the compare menu", async () => {
		const repo = featureRepo();
		const real = await mountRealCode(repo);
		const tab = await openRealTab(`${real.origin}/code/review/new?scope=change`);
		const page = tab.page;

		expect(await files(page)).toEqual([
			"deleted.txt",
			"docs/guide.md",
			"new.txt",
			"src/app.ts",
			"src/staged.ts",
			"notes/new.md",
		]);
		await expect(page.locator("#cb-facts")).toContainText("main → working tree");

		await page.goto(`${real.origin}/code/review/new?scope=branch`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["deleted.txt", "new.txt", "src/app.ts"]);
		await expect(page.locator("#cb-facts")).toContainText("→");

		await page.goto(`${real.origin}/code/review/new?scope=last`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["src/app.ts"]);

		await page.goto(`${real.origin}/code/review/new?scope=uncommitted`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["docs/guide.md", "src/staged.ts", "notes/new.md"]);
		await expect(page.locator("#cb-facts")).toContainText("HEAD → working tree");

		await page.goto(`${real.origin}/code/review/new?scope=staged`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["src/staged.ts"]);
		await expect(page.locator("#cb-facts")).toContainText("HEAD → index");

		await page.goto(`${real.origin}/code/review/new?scope=worktree`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["docs/guide.md", "notes/new.md"]);
		await expect(page.locator("#cb-facts")).toContainText("index → working tree");

		// A typed pair is honoured, and a pair that compares nothing refuses in the page.
		await page.goto(`${real.origin}/code/review/new?from=main&to=HEAD`, { waitUntil: "load" });
		expect(await files(page)).toEqual(["deleted.txt", "new.txt", "src/app.ts"]);
		const same = await page.goto(`${real.origin}/code/review/new?from=main&to=main`, { waitUntil: "load" });
		expect(same?.status()).toBe(400);
		await expect(page.locator(".bf-empty__title")).toHaveText("No comparison to show");
		const unknown = await page.goto(`${real.origin}/code/review/new?scope=nope`, { waitUntil: "load" });
		expect(unknown?.status()).toBe(400);
		await expect(page.locator(".bf-empty__title")).toHaveText("No comparison to show");
		await page.goto(`${real.origin}/code/review/new?from=nope&to=HEAD`, { waitUntil: "load" });
		await expect(page.locator(".bf-empty__title")).toHaveText("No diff to review");
		await expect(page.locator(".bf-empty__sub").first()).toContainText(
			'the comparison names "nope", which this repository does not have',
		);

		// A rename draws its real change, and both whole-file sides read their own text.
		await page.goto(`${real.origin}/code/review/new?scope=branch`, { waitUntil: "load" });
		const renamed = page.locator('.rv-file[data-path="new.txt"]');
		await expect(renamed.locator(".rv-file__mark")).toHaveText("R");
		await expect(renamed.locator(".bf-diff-line--del")).toContainText("old line 2");
		await expect(renamed.locator(".bf-diff-line--add")).toContainText("new line 2");
		await renamed.locator('a[data-mode="whole"]').click();
		await page.waitForLoadState("load");
		await expect(page.locator(".rv-file__mode")).toContainText("HEAD");
		await expect(page.locator("pre.bf-code--numbered .bf-code__line")).toHaveCount(2);
		await expect(page.locator("pre.bf-code--numbered")).toContainText("new line 2");
		await page.locator(".rv-file__side-link").click();
		await page.waitForLoadState("load");
		await expect(page.locator(".rv-file__mode")).toContainText("main");
		await expect(page.locator("pre.bf-code--numbered")).toContainText("old line 2");
		await expect(page.locator(".rv-file__note")).toHaveCount(0);
		await page.keyboard.press("v");
		await page.waitForURL(/scope=branch&file=new\.txt(?!.*whole)/, { timeout: 5000 });
		await expect(page.locator(".bf-diff-line--del")).toContainText("old line 2");

		// A deleted file's from side has its text on that side.
		await page.goto(`${real.origin}/code/review/new?scope=branch&file=deleted.txt&whole=1&side=main`, {
			waitUntil: "load",
		});
		await expect(page.locator(".rv-file__mode")).toContainText("main");
		await expect(page.locator("pre.bf-code--numbered")).toContainText("deleted content");

		// The compare menu closes on Escape, an outside click and a preset choice.
		await page.goto(`${real.origin}/code/review/new?scope=branch`, { waitUntil: "load" });
		const menu = page.locator("#rv-compare");
		const trigger = page.locator("#rv-compare-trigger");
		await trigger.click();
		await expect(menu).toHaveAttribute("open", "");
		await page.keyboard.press("Escape");
		await expect(menu).not.toHaveAttribute("open");
		await expect(trigger).toBeFocused();
		await trigger.click();
		await expect(menu).toHaveAttribute("open", "");
		await page.locator(".rv-file__path").first().click();
		await expect(menu).not.toHaveAttribute("open");
		await trigger.click();
		await page.locator("#rv-compare .bf-menu__item", { hasText: "last commit" }).click();
		await page.waitForURL(/scope=last/, { timeout: 5000 });
		expect(await files(page)).toEqual(["src/app.ts"]);

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});

	test("comments, drafts, send, live tabs, scope refusal and a replaced review's stale address", async () => {
		const repo = featureRepo();
		const real = await mountRealCode(repo);
		const tab = await openRealTab(`${real.origin}/code/review/new?scope=branch`);
		const tab2 = await openRealTab(`${real.origin}/code/review/new?scope=branch`);
		const page = tab.page;
		const page2 = tab2.page;

		const app = page.locator('.rv-file[data-path="src/app.ts"]');
		await app.locator(".bf-diff-line--add .browse-diff-no").nth(1).click();
		await expect(page.locator("#rv-selbar")).toHaveAttribute("data-open", "true");
		await expect(page.locator("#rv-selbar-ref")).toHaveText("src/app.ts:2");
		await page.locator("#rv-sel-comment").click();
		await page.locator(".bf-textarea").fill("this line stays true");
		await page.reload({ waitUntil: "load" });
		await expect(page.locator(".rv-compose .bf-textarea")).toHaveValue("this line stays true");
		await page.locator(".rv-compose .bf-btn--primary").click();
		await expect(page.locator(".rv-thread")).toHaveCount(1, { timeout: 5000 });
		await expect(page2.locator(".rv-thread")).toHaveCount(1, { timeout: 5000 });
		const idUrl = page.url();
		expect(idUrl).toMatch(/\/code\/review\/[0-9a-f]+\?scope=branch&token=/);
		await expect(page.locator(".rv-thread")).toContainText("this line stays true");
		await expect(page.locator(".rv-thread")).toHaveAttribute("data-state", "draft");

		// A mark reaches the other tab's progress through the real stream.
		await page.locator("[data-reviewed]").first().check();
		await expect(page.locator("#cb-progress")).toHaveText("1 of 3 reviewed", { timeout: 5000 });
		await expect(page2.locator("#cb-progress")).toHaveText("1 of 3 reviewed", { timeout: 5000 });

		// Send carries the draft to the session's notice and both tabs see it sent.
		await page.locator("#rv-send").click();
		await expect(page.locator("#rv-send-dialog")).toBeVisible();
		await expect(page.locator("#rv-send-title")).toHaveText("Send 1 comment to the session");
		await page.locator("#rv-send-confirm").click();
		await expect.poll(() => real.sent.length, { timeout: 5000 }).toBe(1);
		expect(real.sent[0]?.comments.map((comment) => comment.body)).toEqual(["this line stays true"]);
		await expect(page.locator(".rv-thread")).toHaveAttribute("data-state", "sent");
		await expect(page2.locator(".rv-thread")).toHaveAttribute("data-state", "sent");
		await expect(page.locator("#rv-send")).toBeDisabled();

		// A saved draft holds the scope: the switch refuses and still draws the held page.
		await page.locator(".rv-thread .bf-btn", { hasText: "reply" }).click();
		await page.locator(".bf-textarea").fill("a held draft");
		await page.locator(".rv-compose .bf-btn--primary").click();
		await expect(page.locator(".rv-thread")).toHaveCount(2, { timeout: 5000 });
		const refused = await page.goto(`${real.origin}/code/review/new?scope=change`, { waitUntil: "load" });
		expect(refused?.status()).toBe(409);
		await expect(page.locator(".rv-banner").first()).toContainText("This review has work on this scope");
		expect(await files(page)).toEqual(["deleted.txt", "new.txt", "src/app.ts"]);
		await expect(page.locator(".rv-thread")).toHaveCount(2);

		// Clear the work: send the reply and unmark the file, then switch scope with no work held.
		await page.locator("#rv-send").click();
		await expect(page.locator("#rv-send-dialog")).toBeVisible();
		await page.locator("#rv-send-confirm").click();
		await expect.poll(() => real.sent.length, { timeout: 5000 }).toBe(2);
		await page.locator("[data-reviewed]").first().uncheck();
		await expect(page.locator("#cb-progress")).toHaveText("0 of 3 reviewed", { timeout: 5000 });
		const switched = await page.goto(`${real.origin}/code/review/new?scope=change`, { waitUntil: "load" });
		expect(switched?.status()).toBe(200);
		await expect(page2.locator("#rv-live")).toContainText("review closed", { timeout: 5000 });
		const stale = await page.goto(idUrl, { waitUntil: "load" });
		expect(stale?.status()).toBe(403);
		await expect(page.locator(".bf-empty__title")).toHaveText("No review to show");
		await expect(page.locator(".bf-empty__sub").first()).toContainText("that review is not open on this session");
		await expect(page.locator(".bf-empty__sub a")).toHaveText("Back to the review");

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(unexpectedErrors(tab2)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		expect(tab2.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});

	test("a stale write on a moved branch warns every open tab and keeps the composer text", async () => {
		const repo = realRepo();
		repo.write("src/app.ts", "export const ready = true;\n");
		repo.commit("base");
		repo.git(["checkout", "-b", "feature"]);
		repo.write("src/app.ts", "export const ready = false;\n");
		repo.commit("feature change");
		const real = await mountRealCode(repo);
		const tab = await openRealTab(`${real.origin}/code/review/new?scope=branch`);
		const tab2 = await openRealTab(`${real.origin}/code/review/new?scope=branch`);
		const page = tab.page;
		const page2 = tab2.page;

		await page.locator(".bf-diff-line--add .browse-diff-no").nth(1).click();
		await page.keyboard.press("c");
		await page.locator(".bf-textarea").fill("stale write");
		repo.write("src/app.ts", "export const ready = true;\nexport const moved = 1;\n");
		repo.commit("move the branch");
		await page.locator(".rv-compose .bf-btn--primary").click();
		await expect(page.locator("#rv-toast")).toContainText("the diff moved since this page rendered", {
			timeout: 5000,
		});
		await expect(page.locator("#reload-hint")).toBeVisible({ timeout: 5000 });
		await expect(page2.locator("#reload-hint")).toBeVisible({ timeout: 5000 });
		await expect(page.locator(".rv-compose .bf-textarea")).toHaveValue("stale write");
		await expect(page.locator(".rv-thread")).toHaveCount(0);
		expect(await storage(page, "codebase-view")).toBe("review");

		expect(unexpectedErrors(tab)).toEqual([]);
		expect(unexpectedErrors(tab2)).toEqual([]);
		expect(tab.requestsFailed).toEqual([]);
		expect(tab2.requestsFailed).toEqual([]);
		await real.close();
		repo.close();
	});
});

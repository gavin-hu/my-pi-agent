/**
 * The code review page: locators and actions, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export interface ReviewPlace {
	scroll: number;
	max: number;
	offset: number | null;
	headPinned: boolean;
	headHeight: number;
	headLever: number;
	hunkMargin: number;
	ref: string;
	hash: string;
	toast: string;
	path: string;
	changed: boolean;
}

type RowKind = "ctx" | "add" | "del" | "any";
type Modifier = "Alt" | "Control" | "Meta" | "Shift";
type Mode = "all" | "commented";

/** The review document's nodes a page-side predicate reads, without the DOM lib. */
interface ReviewNode {
	querySelector(selector: string): ReviewNode | null;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): { top: number; bottom: number; left: number; right: number; width: number; height: number };
	textContent: string | null;
	className: string;
	scrollTop: number;
	offsetHeight: number;
	style: { getPropertyValue(name: string): string };
	parentNode: ReviewNode | null;
	nextElementSibling: ReviewNode | null;
	classList: { contains(name: string): boolean };
}

interface ReviewDocument {
	querySelector(selector: string): ReviewNode | null;
	querySelectorAll(selector: string): ArrayLike<ReviewNode>;
	getElementById(id: string): ReviewNode | null;
	activeElement: { id: string; className: string; tagName: string } | null;
	documentElement: { getAttribute(name: string): string | null };
	defaultView: { getComputedStyle(node: ReviewNode): { scrollMarginTop: string; whiteSpace: string } };
	head: { appendChild(node: unknown): void } | null;
	createElement(tag: string): { textContent: string | null };
	fonts?: { ready: Promise<unknown> };
}

export class CodeReviewPage {
	constructor(readonly page: Page) {}

	async open(url: string): Promise<void> {
		await this.page.goto(url, { waitUntil: "load" });
	}

	async reload(): Promise<void> {
		await this.page.reload({ waitUntil: "load" });
		// The diff page paints the filter, the whole-file mode paints the numbered panel; either is the shell.
		await this.page
			.locator("#cb-filter, pre.bf-code--numbered, .rv-file__note")
			.first()
			.waitFor({ state: "attached", timeout: 10_000 });
	}

	async navigateToHash(hash: string): Promise<void> {
		await this.page.evaluate((value) => {
			(globalThis as unknown as { location: { hash: string } }).location.hash = value;
		}, hash);
	}

	async setViewportSize(width: number, height: number): Promise<void> {
		await this.page.setViewportSize({ width, height });
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	async type(text: string): Promise<void> {
		await this.page.keyboard.type(text);
	}

	currentUrl(): string {
		return this.page.url();
	}

	async hash(): Promise<string> {
		return (await this.page.evaluate(
			() => (globalThis as unknown as { location: { hash: string } }).location.hash,
		)) as string;
	}

	async activeElementId(): Promise<string> {
		return (await this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: ReviewDocument }).document;
			return doc.activeElement === null ? "" : doc.activeElement.id;
		})) as string;
	}

	async activeElementClassName(): Promise<string> {
		return (await this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: ReviewDocument }).document;
			return doc.activeElement === null ? "" : doc.activeElement.className;
		})) as string;
	}

	async islandToken(): Promise<string> {
		return (await this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: ReviewDocument }).document;
			const island = doc.getElementById("rv-data");
			if (island === null || island.textContent === null) return "";
			const data = JSON.parse(island.textContent) as { token?: unknown };
			return typeof data.token === "string" ? data.token : "";
		})) as string;
	}

	async storedDrafts(): Promise<Record<string, Record<string, unknown>>> {
		return (await this.page.evaluate(() =>
			JSON.parse(
				(globalThis as unknown as { sessionStorage: { getItem(key: string): string | null } }).sessionStorage.getItem(
					"rv-review-drafts",
				) ?? "{}",
			),
		)) as Record<string, Record<string, unknown>>;
	}

	async seedDrafts(records: unknown): Promise<void> {
		await this.page.evaluate(
			(entry) =>
				(
					globalThis as unknown as { sessionStorage: { setItem(key: string, value: string): void } }
				).sessionStorage.setItem("rv-review-drafts", JSON.stringify(entry)),
			records,
		);
	}

	async disableOverflowAnchor(): Promise<void> {
		await this.page.addInitScript(() => {
			const host = globalThis as unknown as {
				document: ReviewDocument;
				MutationObserver: new (
					callback: () => void,
				) => {
					observe(target: unknown, options: unknown): void;
					disconnect(): void;
				};
			};
			let seen: { observe(target: unknown, options: unknown): void; disconnect(): void };
			seen = new host.MutationObserver(() => {
				if (host.document.head === null) return;
				const style = host.document.createElement("style");
				style.textContent = ".rv-main{overflow-anchor:none}";
				host.document.head.appendChild(style);
				seen.disconnect();
			});
			seen.observe(host.document, { childList: true, subtree: true });
		});
	}

	async scrollFileIntoView(index: number): Promise<void> {
		await this.page.evaluate((value) => {
			const doc = (globalThis as unknown as { document: ReviewDocument }).document;
			const file = doc.querySelectorAll(".rv-file")[value] as unknown as {
				scrollIntoView(options: { block: string }): void;
			};
			file.scrollIntoView({ block: "start" });
		}, index);
	}

	async waitForUrl(url: RegExp, timeout: number): Promise<void> {
		await this.page.waitForURL(url, { timeout });
	}

	async waitForHeadLever(timeout: number): Promise<void> {
		await this.page.waitForFunction(
			() => {
				const doc = (globalThis as unknown as { document: ReviewDocument }).document;
				const side = doc.querySelector("details.bf-app__sidebar");
				if (side !== null && side.getAttribute("open") !== null) return false;
				const section = doc.querySelector(".rv-file");
				const head = section === null ? null : section.querySelector(".rv-file__head");
				if (section === null || head === null) return false;
				return section.style.getPropertyValue("--diff-head-h") === `${head.offsetHeight}px`;
			},
			undefined,
			{ timeout },
		);
	}

	// The filter field is labelled Filter by the rail head's sr-only label.
	filterInput(): Locator {
		return this.page.getByRole("searchbox", { name: "Filter" });
	}

	// The rail's filter mode strip is a group named Filter; its buttons carry their visible labels.
	filterModeGroup(): Locator {
		return this.page.getByRole("group", { name: "Filter" });
	}

	filterMode(mode: Mode): Locator {
		return this.filterModeGroup().getByRole("button", { name: mode === "all" ? "All" : "Commented", exact: true });
	}

	// The rail head's count, progress and facts are plain spans with no role; ids are the shipped hooks.
	count(): Locator {
		return this.page.locator("#cb-count");
	}

	facts(): Locator {
		return this.page.locator("#cb-facts");
	}

	progress(): Locator {
		return this.page.locator("#cb-progress");
	}

	// Empty-filter notices are plain hidden paragraphs/spans with no landmark role; ids are the shipped hooks.
	railEmpty(): Locator {
		return this.page.locator("#rv-rail-empty");
	}

	railEmptyText(): Locator {
		return this.page.locator("#rv-rail-empty-text");
	}

	// The filter note shares role=status with the toast and orphans; its shipped id is the one hook.
	filterNote(): Locator {
		return this.page.locator("#rv-filter-note");
	}

	filterNoteText(): Locator {
		return this.page.locator("#rv-filter-note-text");
	}

	railClear(): Locator {
		return this.page.getByRole("button", { name: "Clear filter", exact: true });
	}

	// The rail is a named navigation landmark; each row is a link.
	rail(): Locator {
		return this.page.getByRole("navigation", { name: "Changed files" });
	}

	railRows(): Locator {
		return this.rail().getByRole("link");
	}

	railRow(index: number): Locator {
		return this.railRows().nth(index);
	}

	// A row's accessible name joins its mark, name and counts; data-path is the shipped identity hook.
	railRowFor(rel: string): Locator {
		return this.rail().locator(`.cb-rail-row[data-path="${rel}"]`);
	}

	// data-state is the shipped row-state hook; the row's accessible name does not expose the state alone.
	railRowsInState(state: string): Locator {
		return this.rail().locator(`.cb-rail-row[data-state="${state}"]`);
	}

	// aria-current is the shipped row hook; the current row is one link in the named rail.
	currentRailRow(): Locator {
		return this.rail().locator('.cb-rail-row[aria-current="true"]');
	}

	// File sections are unnamed <section> elements; data-path is the shipped hook that names their file.
	files(): Locator {
		return this.page.locator(".rv-file");
	}

	file(rel: string): Locator {
		return this.page.locator(`.rv-file[data-path="${rel}"]`);
	}

	// Whole-file panels are <pre> elements with class hooks and no role; the class is the shipped hook.
	wholePanel(): Locator {
		return this.page.locator("pre.bf-code");
	}

	numberedPanel(): Locator {
		return this.page.locator("pre.bf-code--numbered");
	}

	codeLines(): Locator {
		return this.page.locator(".bf-code__line");
	}

	// The diff pre and its row spans have no roles; their shipped classes are the only hooks.
	diff(): Locator {
		return this.page.locator("pre.rv-diff");
	}

	row(kind: RowKind, rowIndex = 0, rel?: string): Locator {
		const selector = kind === "any" ? ".bf-diff-line" : `.bf-diff-line--${kind}`;
		const scope = rel === undefined ? this.page : this.file(rel);
		return scope.locator(selector).nth(rowIndex);
	}

	rowNumbers(kind: RowKind, rowIndex = 0, rel?: string): Locator {
		return this.row(kind, rowIndex, rel).locator(".browse-diff-no");
	}

	// Gutter numbers are aria-hidden and carry no role; the class is the only hook.
	numberInRow(kind: RowKind, rowIndex: number, numberIndex: number, rel?: string): Locator {
		return this.rowNumbers(kind, rowIndex, rel).nth(numberIndex);
	}

	numberedGutter(kind: RowKind, rowIndex = 0, rel?: string): Locator {
		return this.rowNumbers(kind, rowIndex, rel).filter({ hasText: /^\d+$/ }).first();
	}

	// Picked and anchored rows are marked by state attributes on role-less diff nodes.
	pickedRows(): Locator {
		return this.page.locator('[data-picked="true"]');
	}

	anchoredNumbers(): Locator {
		return this.page.locator('[data-anchor="true"]');
	}

	// The reviewed control is a labelled checkbox in each file's head.
	reviewedBox(rel: string): Locator {
		return this.page.getByRole("checkbox", { name: `Mark ${rel} reviewed`, exact: true });
	}

	wrapButton(): Locator {
		return this.page.getByRole("button", { name: "wrap", exact: true });
	}

	selectionBar(): Locator {
		// The bar is display:none while closed, so the accessibility tree drops its toolbar role; the id is the hook.
		return this.page.locator("#rv-selbar");
	}

	// The bar's reference is a plain span inside the named toolbar, with no role of its own.
	selectionRef(): Locator {
		return this.selectionBar().locator("#rv-selbar-ref");
	}

	selectionComment(): Locator {
		return this.selectionBar().getByRole("button", { name: "comment", exact: true });
	}

	selectionClear(): Locator {
		return this.selectionBar().getByRole("button", { name: "×", exact: true });
	}

	// The toast shares role=status with the filter and orphan notices; its shipped id is the one hook.
	toast(): Locator {
		return this.page.locator("#rv-toast");
	}

	reloadHint(): Locator {
		return this.page.getByRole("button", { name: "reload", exact: true });
	}

	// Composer wrappers and heads are plain spans with no role; their shipped classes are the hooks.
	composers(): Locator {
		return this.page.locator(".rv-compose");
	}

	composer(): Locator {
		return this.page.locator(".bf-composer");
	}

	composerFor(text: string): Locator {
		return this.composers().filter({ hasText: text });
	}

	composerHead(): Locator {
		return this.page.locator(".bf-composer__head");
	}

	composerNote(): Locator {
		return this.page.locator(".bf-composer__note");
	}

	composerText(): Locator {
		return this.page.getByRole("textbox", { name: /^(Comment|Reply) on / });
	}

	composerPrimary(): Locator {
		return this.page.getByRole("button", { name: "Save comment", exact: true });
	}

	composerGhost(): Locator {
		return this.page.getByRole("button", { name: "Cancel", exact: true });
	}

	// Thread wrappers and their bodies are plain spans with no role; shipped classes are the hooks.
	threads(): Locator {
		return this.page.locator(".rv-thread");
	}

	thread(index = 0): Locator {
		return this.threads().nth(index);
	}

	threadWithText(text: string): Locator {
		return this.threads().filter({ hasText: text });
	}

	replyThreads(): Locator {
		return this.page.locator(".rv-thread[data-parent]");
	}

	replyThreadBodies(): Locator {
		return this.replyThreads().locator(".bf-comment__body");
	}

	threadBodies(): Locator {
		return this.threads().locator(".bf-comment__body");
	}

	threadQuote(index = 0): Locator {
		return this.thread(index).locator(".bf-comment__quote");
	}

	threadActionButtons(): Locator {
		return this.threads().getByRole("button");
	}

	replyThreadButtons(): Locator {
		return this.replyThreads().getByRole("button");
	}

	replyButton(index = 0): Locator {
		return this.thread(index).getByRole("button", { name: /^Reply to the comment on / });
	}

	deleteButton(index = 0): Locator {
		return this.thread(index).getByRole("button", { name: /^Delete the comment on / });
	}

	replyButtonWithText(text: string): Locator {
		return this.threadWithText(text).getByRole("button", { name: /^Reply to the comment on / });
	}

	sendButton(): Locator {
		return this.page.getByRole("button", { name: /^Send feedback \d+$/ });
	}

	// The send dialog is named by its dynamic heading; this matches every title it can carry.
	sendDialog(): Locator {
		return this.page.getByRole("dialog", { name: /comment|Nothing left to send/ });
	}

	sendTitle(): Locator {
		return this.sendDialog().getByRole("heading", { level: 2 });
	}

	sendConfirm(): Locator {
		return this.sendDialog().getByRole("button", { name: "Send feedback", exact: true });
	}

	sendClose(): Locator {
		return this.sendDialog().getByRole("button", { name: "Close", exact: true });
	}

	sendCancel(): Locator {
		return this.sendDialog().getByRole("button", { name: "Keep editing", exact: true });
	}

	// The dialog's list and its option rows are plain divs and paragraphs; shipped classes are the hooks.
	sendList(): Locator {
		return this.sendDialog().locator("#rv-send-list");
	}

	sendOptions(): Locator {
		return this.sendList().locator(".bf-option");
	}

	sendOptionTexts(): Locator {
		return this.sendList().locator(".bf-option__text");
	}

	sendOptionRef(): Locator {
		return this.sendList().locator(".bf-option__ref");
	}

	// The orphans notice shares role=status with the toast and filter note; its shipped id is the hook.
	orphans(): Locator {
		return this.page.locator("#rv-orphans");
	}

	orphanItems(): Locator {
		return this.orphans().locator(".rv-orphans__item");
	}

	orphanRef(): Locator {
		return this.orphans().locator(".rv-orphans__ref");
	}

	orphanBody(): Locator {
		return this.orphans().locator(".rv-orphans__body");
	}

	orphanButton(): Locator {
		return this.orphans().getByRole("button");
	}

	keysDialog(): Locator {
		return this.page.getByRole("dialog", { name: "Keyboard shortcuts" });
	}

	// The live badge is a plain span with no role; its shipped hook matches either painted shape.
	liveBadge(): Locator {
		return this.page.locator('#rv-live[data-state], .bf-live:has-text("live")');
	}

	// The way back is the rail's one "all N files" link.
	allFilesLink(): Locator {
		return this.page.getByRole("link", { name: /^all \d+ files?$/ });
	}

	modeLink(rel: string): Locator {
		return this.file(rel).getByRole("link", { name: /^(whole file|diff)$/ });
	}

	backLink(rel: string): Locator {
		return this.file(rel).getByRole("link", { name: "diff", exact: true });
	}

	// The file head is an unnamed div; its shipped class is the hook.
	fileHead(rel: string): Locator {
		return this.file(rel).locator(".rv-file__head");
	}

	themeToggle(): Locator {
		// The accessible name says the action for the current appearance, so the shipped id is the stable hook.
		return this.page.locator("#theme-toggle");
	}

	// The html root has no role; it is the document's themed element.
	html(): Locator {
		return this.page.locator("html");
	}

	async fillFilter(text: string): Promise<void> {
		await this.filterInput().fill(text);
	}

	async clickRailClear(): Promise<void> {
		await this.railClear().click();
	}

	async setFilterMode(mode: Mode): Promise<void> {
		await this.filterMode(mode).click();
	}

	async clickRailRow(index: number): Promise<void> {
		await this.railRow(index).click();
	}

	async clickReviewed(rel: string): Promise<void> {
		await this.reviewedBox(rel).click();
	}

	async checkReviewed(rel: string): Promise<void> {
		await this.reviewedBox(rel).check();
	}

	async clickWrap(): Promise<void> {
		await this.wrapButton().click();
	}

	async clickSend(): Promise<void> {
		await this.sendButton().click();
	}

	async clickSendConfirm(): Promise<void> {
		await this.sendConfirm().click();
	}

	async clickSendClose(): Promise<void> {
		await this.sendClose().click();
	}

	async clickSendCancel(): Promise<void> {
		await this.sendCancel().click();
	}

	async clickComposerSave(): Promise<void> {
		await this.composerPrimary().click();
	}

	async clickComposerCancel(): Promise<void> {
		await this.composerGhost().click();
	}

	async clickComposerSaveFor(text: string): Promise<void> {
		await this.composerFor(text).getByRole("button", { name: "Save comment", exact: true }).click();
	}

	async fillComposerText(text: string): Promise<void> {
		await this.composerText().fill(text);
	}

	async fillComposerFor(where: string, text: string): Promise<void> {
		await this.composerFor(where).getByRole("textbox").fill(text);
	}

	async clickSelectionComment(): Promise<void> {
		await this.selectionComment().click();
	}

	async clickSelectionClear(): Promise<void> {
		await this.selectionClear().click();
	}

	async clickLineNumber(
		kind: RowKind,
		rowIndex: number,
		numberIndex: number,
		options: { rel?: string; modifiers?: Modifier[] } = {},
	): Promise<void> {
		await this.numberInRow(kind, rowIndex, numberIndex, options.rel).click(
			options.modifiers === undefined ? {} : { modifiers: options.modifiers },
		);
	}

	async clickNumberedGutter(
		kind: RowKind,
		rowIndex = 0,
		options: { rel?: string; modifiers?: Modifier[] } = {},
	): Promise<void> {
		await this.numberedGutter(kind, rowIndex, options.rel).click(
			options.modifiers === undefined ? {} : { modifiers: options.modifiers },
		);
	}

	async openComposerOnAddedLine(): Promise<void> {
		await this.clickNumberedGutter("add");
		await this.clickSelectionComment();
	}

	async startComment(text: string): Promise<void> {
		await this.openComposerOnAddedLine();
		await this.fillComposerText(text);
	}

	async clickReplyInThread(index = 0): Promise<void> {
		await this.replyButton(index).click();
	}

	async clickReplyInThreadWithText(text: string): Promise<void> {
		await this.replyButtonWithText(text).click();
	}

	async clickDeleteInThread(index = 0): Promise<void> {
		await this.deleteButton(index).click();
	}

	async clickOrphanAction(): Promise<void> {
		await this.orphanButton().click();
	}

	async clickAllFiles(): Promise<void> {
		await this.allFilesLink().click();
	}

	async clickBackLink(rel: string): Promise<void> {
		await this.backLink(rel).click();
	}

	async clickThemeToggle(): Promise<void> {
		await this.themeToggle().click();
	}

	async place(): Promise<ReviewPlace> {
		return (await this.page.evaluate(`(function () {
		var doc = document;
		var main = doc.getElementById("rv-main");
		var box = main.getBoundingClientRect();
		var picked = doc.querySelector('[data-picked="true"]');
		var section = picked ? picked.closest(".rv-file") : null;
		var head = section ? section.querySelector(".rv-file__head") : null;
		var height = head ? head.offsetHeight : 0;
		var lever = section ? section.style.getPropertyValue("--diff-head-h") : "";
		var hunk = section ? section.querySelector(".bf-diff-line--hunk") : null;
		var line = box.top + height + (main.clientHeight - height) / 3;
		var rect = picked ? picked.getBoundingClientRect() : null;
		return {
			scroll: Math.round(main.scrollTop),
			max: Math.round(main.scrollHeight - main.clientHeight),
			offset: rect ? Math.round((rect.top - line) * 10) / 10 : null,
			headPinned: head ? Math.abs(head.getBoundingClientRect().top - box.top) <= 1 : false,
			headHeight: height,
			headLever: parseFloat(lever) || 0,
			hunkMargin: hunk ? parseFloat(doc.defaultView.getComputedStyle(hunk).scrollMarginTop) || 0 : 0,
			ref: doc.getElementById("rv-selbar-ref").textContent,
			hash: location.hash,
			toast: doc.getElementById("rv-toast").textContent,
			path: section ? section.getAttribute("data-path") : "",
			changed: picked ? picked.className.indexOf("bf-diff-line--ctx") < 0 : false
		};
	})()`)) as ReviewPlace;
	}

	async railScrollState(): Promise<{ path: string; inside: boolean; scrolled: boolean }> {
		return (await this.page.evaluate(`(function () {
			var rail = Array.prototype.filter.call(document.querySelectorAll(".cb-rail-row"), function (r) {
				return r.getAttribute("aria-current") === "true";
			})[0];
			var box = document.querySelector(".bf-rail__list");
			var bounds = box.getBoundingClientRect();
			var rect = rail.getBoundingClientRect();
			return {
				path: rail.getAttribute("data-path"),
				inside: rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
				scrolled: box.scrollTop > 0
			};
		})()`)) as { path: string; inside: boolean; scrolled: boolean };
	}

	async firstDiffRowWhiteSpace(): Promise<string> {
		return (await this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: ReviewDocument }).document;
			const row = doc.querySelector(".rv-diff .bf-diff-line");
			if (row === null) return "";
			return doc.defaultView.getComputedStyle(row).whiteSpace;
		})) as string;
	}

	async composerValues(): Promise<string[]> {
		const areas = await this.composerText().all();
		return Promise.all(areas.map((area) => area.inputValue()));
	}

	async threadActionLabels(): Promise<Array<string | null>> {
		return this.threadActionButtons().evaluateAll((buttons) =>
			buttons.map((button) => button.getAttribute("aria-label")),
		);
	}

	async railRowText(index = 0): Promise<string | null> {
		return this.railRow(index).textContent();
	}

	async factsText(): Promise<string | null> {
		return this.facts().textContent();
	}

	async toastText(): Promise<string | null> {
		return this.toast().textContent();
	}

	async modeHref(rel: string): Promise<string | null> {
		return this.modeLink(rel).getAttribute("href");
	}

	async firstNumberedLine(path: string): Promise<{ side: "new" | "old"; line: number } | null> {
		const rows = this.page.locator(`.bf-diff[data-path="${path}"] .bf-diff-line`);
		const count = await rows.count();
		for (let index = 0; index < count; index += 1) {
			const numbers = await rows.nth(index).locator(".browse-diff-no").allTextContents();
			const next = numbers[1] === undefined ? Number.NaN : Number(numbers[1].trim());
			const old = numbers[0] === undefined ? Number.NaN : Number(numbers[0].trim());
			if (next) return { side: "new", line: next };
			if (old) return { side: "old", line: old };
		}
		return null;
	}

	async wholeFileLanding(line: number): Promise<{ marked: boolean; inView: boolean; scrolled: boolean }> {
		return (await this.codeLines()
			.nth(line - 1)
			.evaluate((row) => {
				const node = row as unknown as ReviewNode;
				const box = node.getBoundingClientRect();
				const view = globalThis as unknown as { innerHeight: number; scrollY: number };
				let moved = view.scrollY > 0;
				for (let parent = node.parentNode; parent !== null && !moved; parent = parent.parentNode) {
					moved = parent.scrollTop > 0;
				}
				return {
					marked: node.getAttribute("data-at") === "true",
					inView: box.top >= 0 && box.bottom <= view.innerHeight,
					scrolled: moved,
				};
			})) as { marked: boolean; inView: boolean; scrolled: boolean };
	}

	async wholeFileLineNextClass(line: number): Promise<string> {
		return (await this.codeLines()
			.nth(line - 1)
			.evaluate((row) => {
				const next = (row as unknown as ReviewNode).nextElementSibling;
				return next === null ? "" : next.className;
			})) as string;
	}

	async panelWrapped(): Promise<boolean> {
		return this.wholePanel().evaluate((panel) => panel.classList.contains("bf-code--wrap"));
	}
}

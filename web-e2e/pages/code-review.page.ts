/**
 * The code review page: locators and actions, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export class CodeReviewPage {
	constructor(readonly page: Page) {}

	filterInput(): Locator {
		return this.page.locator("#cb-filter");
	}

	count(): Locator {
		return this.page.locator("#cb-count");
	}

	facts(): Locator {
		return this.page.locator("#cb-facts");
	}

	progress(): Locator {
		return this.page.locator("#cb-progress");
	}

	railEmpty(): Locator {
		return this.page.locator("#rv-rail-empty");
	}

	railEmptyText(): Locator {
		return this.page.locator("#rv-rail-empty-text");
	}

	filterNote(): Locator {
		return this.page.locator("#rv-filter-note");
	}

	filterNoteText(): Locator {
		return this.page.locator("#rv-filter-note-text");
	}

	railClear(): Locator {
		return this.page.locator("#rv-rail-clear");
	}

	filterMode(mode: "all" | "commented"): Locator {
		return this.page.locator(`#cb-filter-mode-${mode}`);
	}

	async setFilterMode(mode: "all" | "commented"): Promise<void> {
		await this.filterMode(mode).click();
	}

	railRows(): Locator {
		return this.page.locator(".cb-rail-row");
	}

	railRow(index: number): Locator {
		return this.railRows().nth(index);
	}

	railRowFor(rel: string): Locator {
		return this.page.locator(`.cb-rail-row[data-path="${rel}"]`);
	}

	files(): Locator {
		return this.page.locator(".rv-file");
	}

	file(rel: string): Locator {
		return this.page.locator(`.rv-file[data-path="${rel}"]`);
	}

	diff(): Locator {
		return this.page.locator("pre.rv-diff");
	}

	diffRows(): Locator {
		return this.page.locator(".rv-diff .bf-diff-line");
	}

	addedRow(): Locator {
		return this.page.locator(".bf-diff-line--add");
	}

	removedRow(): Locator {
		return this.page.locator(".bf-diff-line--del");
	}

	reviewedBox(rel: string): Locator {
		return this.page.locator(`[data-reviewed='${rel}']`);
	}

	wrapButton(): Locator {
		return this.page.locator("#rv-wrap");
	}

	selectionBar(): Locator {
		return this.page.locator("#rv-selbar");
	}

	selectionRef(): Locator {
		return this.page.locator("#rv-selbar-ref");
	}

	selectionComment(): Locator {
		return this.page.locator("#rv-sel-comment");
	}

	selectionClear(): Locator {
		return this.page.locator("#rv-sel-clear");
	}

	toast(): Locator {
		return this.page.locator("#rv-toast");
	}

	reloadHint(): Locator {
		return this.page.locator("#reload-hint");
	}

	composers(): Locator {
		return this.page.locator(".rv-compose");
	}

	composer(): Locator {
		return this.page.locator(".bf-composer");
	}

	composerHead(): Locator {
		return this.page.locator(".bf-composer__head");
	}

	composerNote(): Locator {
		return this.page.locator(".bf-composer__note");
	}

	composerText(): Locator {
		return this.page.locator(".bf-textarea");
	}

	composerPrimary(): Locator {
		return this.page.locator(".bf-composer__row .bf-btn--primary");
	}

	composerGhost(): Locator {
		return this.page.locator(".bf-composer__row .bf-btn--ghost");
	}

	threads(): Locator {
		return this.page.locator(".rv-thread");
	}

	thread(index = 0): Locator {
		return this.threads().nth(index);
	}

	sendButton(): Locator {
		return this.page.locator("#rv-send");
	}

	sendDialog(): Locator {
		return this.page.locator("#rv-send-dialog");
	}

	sendConfirm(): Locator {
		return this.page.locator("#rv-send-confirm");
	}

	sendClose(): Locator {
		return this.page.locator("#rv-send-close");
	}

	sendCancel(): Locator {
		return this.page.locator("#rv-send-cancel");
	}

	sendList(): Locator {
		return this.page.locator("#rv-send-list");
	}

	sendTitle(): Locator {
		return this.page.locator("#rv-send-title");
	}

	orphans(): Locator {
		return this.page.locator("#rv-orphans");
	}

	keysDialog(): Locator {
		return this.page.locator("#keys-dialog");
	}

	liveChip(): Locator {
		return this.page.locator("#rv-live");
	}

	allFilesLink(): Locator {
		return this.page.locator("#rv-all-files");
	}

	fileHead(rel: string): Locator {
		return this.file(rel).locator(".rv-file__head");
	}

	modeLink(rel: string): Locator {
		return this.file(rel).locator(".rv-file__acts a[data-mode]");
	}

	backLink(rel: string): Locator {
		return this.file(rel).locator(`.rv-file__acts a[title="Back to this file's diff"]`);
	}

	diffNo(): Locator {
		return this.page.locator(".browse-diff-no").filter({ hasText: /^\d+$/ });
	}

	async fillFilter(text: string): Promise<void> {
		await this.filterInput().fill(text);
	}

	async markCurrentFile(): Promise<void> {
		await this.page.keyboard.press("m");
	}

	async openSendDialog(): Promise<void> {
		await this.sendButton().click();
	}

	async waitDrawn(): Promise<void> {
		await this.page.waitForSelector("#cb-filter", { timeout: 10_000 });
	}
}

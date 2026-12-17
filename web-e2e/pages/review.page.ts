/**
 * The plan review page: locators and actions, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export class ReviewPage {
	constructor(readonly page: Page) {}

	plan(): Locator {
		return this.page.locator("#plan");
	}

	blocks(): Locator {
		return this.page.locator("#plan .bf-block");
	}

	block(line: number): Locator {
		return this.page.locator(`#plan .bf-block[data-line="${line}"]`);
	}

	addControl(line: number): Locator {
		return this.block(line).locator(".bf-block__add");
	}

	activeBlock(): Locator {
		return this.page.locator("#plan .bf-block--active");
	}

	composer(): Locator {
		return this.page.locator(".bf-composer");
	}

	composerText(): Locator {
		return this.composer().locator("textarea");
	}

	composerPrimary(): Locator {
		return this.composer().locator(".bf-composer__row .bf-btn--primary");
	}

	intents(): Locator {
		return this.composer().locator(".bf-intent");
	}

	notesColumn(): Locator {
		return this.page.locator("#review-notes");
	}

	comments(line?: number): Locator {
		return line === undefined
			? this.page.locator("#review-notes .bf-comment")
			: this.page.locator(`#review-notes .bf-comments[data-line="${line}"] .bf-comment`);
	}

	commentBody(): Locator {
		return this.page.locator("#review-notes .bf-comment__body");
	}

	commentQuote(): Locator {
		return this.page.locator("#review-notes .bf-comment__quote");
	}

	viewSwitch(): Locator {
		return this.page.locator("#review-view");
	}

	viewChoice(value: string): Locator {
		return this.page.locator(`#review-view [data-value="${value}"]`);
	}

	rail(): Locator {
		return this.page.locator(".bf-app__sidebar");
	}

	outline(): Locator {
		return this.page.locator("#outline-list");
	}

	outlineLink(id: string): Locator {
		return this.page.locator(`#outline-list a[href="#${id}"]`);
	}

	status(): Locator {
		return this.page.locator("#status");
	}

	save(): Locator {
		return this.page.locator("#save");
	}

	approve(): Locator {
		return this.page.locator("#approve");
	}

	refine(): Locator {
		return this.page.locator("#refine");
	}

	cancel(): Locator {
		return this.page.locator("#cancel");
	}

	approveDialog(): Locator {
		return this.page.locator("#approve-dialog");
	}

	refineDialog(): Locator {
		return this.page.locator("#refine-dialog");
	}

	keysDialog(): Locator {
		return this.page.locator("#keys-dialog");
	}

	shortcutsToggle(): Locator {
		return this.page.locator("#shortcuts-toggle");
	}

	liveChip(): Locator {
		return this.page.locator(".bf-live");
	}

	async openComposer(line: number): Promise<void> {
		await this.addControl(line).click();
		await this.composer().waitFor();
	}

	async writeNote(text: string): Promise<void> {
		await this.composerText().fill(text);
		await this.composerPrimary().click();
		await this.composer().waitFor({ state: "detached" });
	}

	async showView(value: string): Promise<void> {
		await this.viewChoice(value).click();
	}

	async clickSave(): Promise<void> {
		await this.save().click();
	}
}

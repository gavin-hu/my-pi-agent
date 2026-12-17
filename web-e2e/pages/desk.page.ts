/**
 * The Mails desk: its thread list and the reading pane, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export class DeskPage {
	constructor(readonly page: Page) {}

	/** Open the mails tab and wait for its thread list to draw a row. */
	async open(): Promise<void> {
		await this.page.locator("#board-view-mails").click();
		await this.page.locator("#board-view-panel-mails:not([hidden]) #board-desk-list").waitFor();
	}

	panel(): Locator {
		return this.page.locator("#board-view-panel-mails");
	}

	list(): Locator {
		return this.page.locator("#board-desk-list");
	}

	threads(): Locator {
		return this.list().locator(".board-desk__thread");
	}

	threadRow(index: number): Locator {
		return this.threads().nth(index);
	}

	read(): Locator {
		return this.page.locator("#board-desk-read");
	}
}

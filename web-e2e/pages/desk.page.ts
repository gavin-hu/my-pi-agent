/**
 * The Mails desk: its thread list and the reading pane, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export class DeskPage {
	constructor(readonly page: Page) {}

	/** Open the mails tab and wait for its desk panel to show. */
	async openTab(): Promise<void> {
		await this.page.locator("#board-view-mails").click();
		await this.page.locator("#board-view-panel-mails:not([hidden]) #board-desk-list").waitFor();
	}

	/** Open the mails tab and wait for its first thread row to draw. */
	async open(): Promise<void> {
		await this.openTab();
		await this.threads().first().waitFor();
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

	thread(key: string): Locator {
		return this.list().locator(`.board-desk__thread[data-thread="${key}"]`);
	}

	selectedThread(): Locator {
		return this.list().locator('.board-desk__thread[aria-selected="true"]');
	}

	threadMail(): Locator {
		return this.threads().locator(".board-desk__thread-mail");
	}

	/** The caption count on each section the list draws. */
	captionCounts(): Locator {
		return this.list().locator(".bf-section__cap .bf-section__count");
	}

	/** The sentences under the rows: refused files, the cap, and mail nobody holds. */
	notices(): Locator {
		return this.list().locator(".board-team__empty");
	}

	read(): Locator {
		return this.page.locator("#board-desk-read");
	}

	head(): Locator {
		return this.read().locator(".board-desk__head");
	}

	said(): Locator {
		return this.read().locator(".board-desk__said");
	}

	saidWhole(): Locator {
		return this.said().locator(".board-mail__whole");
	}

	facts(): Locator {
		return this.said().locator(".board-desk__facts");
	}

	paths(): Locator {
		return this.read().locator(".board-desk__paths li");
	}

	debt(): Locator {
		return this.read().locator(".board-mail__debt");
	}

	mailTo(): Locator {
		return this.read().locator(".board-mail__to");
	}

	async showThread(key: string): Promise<void> {
		await this.thread(key).click();
	}

	async threadKeys(): Promise<string[]> {
		return this.threads().evaluateAll((nodes) =>
			Array.from(
				nodes as ArrayLike<{ getAttribute(name: string): string | null }>,
				(node) => node.getAttribute("data-thread") ?? "",
			),
		);
	}
}

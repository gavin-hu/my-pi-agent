/**
 * The Mails desk: its thread list and the reading pane, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

/** A node's box in CSS pixels, read for the desk's two-column geometry. */
export interface DeskBox {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

/** The desk's measured boxes and the count of files its open message names. */
export interface DeskBoxes {
	desk: DeskBox;
	list: DeskBox;
	read: DeskBox;
	cap: DeskBox;
	head: DeskBox;
	body: DeskBox;
	facts: DeskBox;
	paths: number;
}

export class DeskPage {
	constructor(readonly page: Page) {}

	async setViewport(width: number, height: number): Promise<void> {
		await this.page.setViewportSize({ width, height });
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	urlParam(name: string): string | null {
		return new URL(this.page.url()).searchParams.get(name);
	}

	/** Whatever currently has focus; the focus pseudo-selector is the DOM's own definition. */
	focused(): Locator {
		return this.page.locator(":focus");
	}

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

	/** The visible mails panel's list, for a case that switched tabs without opening the desk. */
	visibleList(): Locator {
		// The panel is a tabpanel whose hidden state is the hook; its visible list carries no separate role.
		return this.page.locator("#board-view-panel-mails:not([hidden]) #board-desk-list");
	}

	/** The two-column desk container; a layout wrapper with no role or name, so its shipped id is the hook. */
	desk(): Locator {
		return this.page.locator("#board-desk");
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

	/** One thread row's message count; the count is inline text with no role of its own. */
	threadMailFor(key: string): Locator {
		return this.thread(key).locator(".board-desk__thread-mail");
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

	/** The sender name in the open message; inline text with no role of its own. */
	mailFrom(): Locator {
		return this.read().locator(".board-mail__from");
	}

	/** Every recipient name the open thread prints, trimmed. */
	async mailToNames(): Promise<string[]> {
		return this.mailTo().evaluateAll((nodes) =>
			Array.from(nodes as unknown as ArrayLike<{ textContent: string | null }>, (node) =>
				(node.textContent ?? "").trim(),
			),
		);
	}

	async listText(): Promise<string> {
		return (await this.list().textContent()) ?? "";
	}

	async selectedThreadKey(): Promise<string | null> {
		return this.selectedThread().getAttribute("data-thread");
	}

	async showThread(key: string): Promise<void> {
		await this.thread(key).click();
	}

	/** Open the page's one filter with its keyboard shortcut, fill it, and close it. */
	filterDialog(): Locator {
		return this.page.getByRole("dialog", { name: "Filter the cards, or jump to one", exact: true });
	}

	filterInput(): Locator {
		return this.filterDialog().getByRole("combobox");
	}

	quickOpen(): Locator {
		return this.page.getByRole("button", { name: /^filter/ });
	}

	filterLabel(): Locator {
		return this.quickOpen().getByText(/^filter/);
	}

	async filter(query: string): Promise<void> {
		await this.page.keyboard.press("/");
		const dialog = this.filterDialog();
		await dialog.waitFor({ state: "visible" });
		await this.filterInput().fill(query);
		await this.page.keyboard.press("Escape");
		await dialog.waitFor({ state: "hidden" });
	}

	async boxOf(locator: Locator): Promise<DeskBox> {
		return locator.evaluate((node) => {
			const rect = (
				node as unknown as {
					getBoundingClientRect(): DeskBox;
				}
			).getBoundingClientRect();
			return {
				top: rect.top,
				bottom: rect.bottom,
				left: rect.left,
				right: rect.right,
				width: rect.width,
				height: rect.height,
			};
		});
	}

	async measureBoxes(): Promise<DeskBoxes> {
		return {
			desk: await this.boxOf(this.desk()),
			list: await this.boxOf(this.list()),
			read: await this.boxOf(this.read()),
			cap: await this.boxOf(this.list().locator(".bf-section__cap").first()),
			head: await this.boxOf(this.head()),
			body: await this.boxOf(this.saidWhole().first()),
			facts: await this.boxOf(this.facts().first()),
			paths: await this.paths().count(),
		};
	}

	async listWidth(): Promise<number> {
		return this.list().evaluate((node) =>
			Math.round((node as unknown as { getBoundingClientRect(): { width: number } }).getBoundingClientRect().width),
		);
	}

	/** Where one thread sits in the list's own box, and where the list's scroll is. */
	async threadPlace(key: string): Promise<{ offset: number; scroll: number }> {
		return this.list().evaluate((node, wanted) => {
			const list = node as unknown as {
				getBoundingClientRect(): { top: number };
				scrollTop: number;
			};
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): { getBoundingClientRect(): { top: number } } | null;
				};
			};
			const row = scope.document.querySelector(`#board-desk-list [data-thread="${wanted}"]`);
			if (row === null) throw new Error(`the list drew no row for ${wanted}`);
			return {
				offset: Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top),
				scroll: Math.round(list.scrollTop),
			};
		}, key);
	}

	/** The reading pane's scroll, which is the reader's place in the thread they are reading. */
	async threadScroll(): Promise<number> {
		return this.read().evaluate((node) => Math.round((node as unknown as { scrollTop: number }).scrollTop));
	}

	async scrollThread(top: number): Promise<void> {
		await this.read().evaluate((node, value) => {
			(node as unknown as { scrollTop: number }).scrollTop = value;
		}, top);
	}

	async firstNoticeText(): Promise<string> {
		return this.notices()
			.first()
			.evaluate((node) => ((node as unknown as { textContent: string | null }).textContent ?? "").trim());
	}

	async noticeTexts(): Promise<string[]> {
		return this.notices().evaluateAll((nodes) =>
			Array.from(nodes as unknown as ArrayLike<{ textContent: string | null }>, (node) =>
				(node.textContent ?? "").trim(),
			),
		);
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

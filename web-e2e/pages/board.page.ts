/**
 * The shipped board page: its locators and actions, and no assertions.
 *
 * Tests read these locators with Playwright's web-first expectations; the page object owns the
 * shipped ids and classes the page exposes as its contract.
 */

import type { Locator, Page } from "@playwright/test";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";

export type BoardView = "works" | "mails";

export class BoardPage {
	constructor(readonly page: Page) {}

	async goto(url: string): Promise<void> {
		await this.page.goto(url, { waitUntil: "domcontentloaded" });
	}

	/** One lane's list of rows. */
	lane(lane: Lane): Locator {
		return this.page.locator(`#lane-${lane}`);
	}

	/** One lane's whole section, including its head and empty state. */
	laneSection(lane: Lane): Locator {
		return this.page.locator(`.board-lane[data-lane="${lane}"]`);
	}

	laneHead(lane: Lane): Locator {
		return this.page.locator(`#lane-head-${lane}`);
	}

	/** A card's title button in the works lanes, found by its user-facing name. */
	cardTitle(title: string): Locator {
		return this.lanes().getByRole("button", { name: title, exact: true });
	}

	/** The works lanes container. */
	lanes(): Locator {
		return this.page.locator("#board-lanes");
	}

	/** One card's title inside a named lane. */
	cardInLane(lane: Lane, title: string): Locator {
		return this.lane(lane).getByRole("button", { name: title, exact: true });
	}

	/** The row element holding a named card. */
	cardRow(title: string): Locator {
		return this.page.locator(".bf-row").filter({ has: this.cardTitle(title) });
	}

	async titlesIn(lane: Lane): Promise<string[]> {
		return this.lane(lane).locator(".bf-row__title").allTextContents();
	}

	async openCard(title: string): Promise<void> {
		await this.cardTitle(title).click();
	}

	async closeCard(): Promise<void> {
		await this.page.locator("#card-dialog-close").click();
	}

	dialog(): Locator {
		return this.page.locator("#board-card-dialog");
	}

	dialogTitle(): Locator {
		return this.page.locator("#card-dialog-title");
	}

	/** One labelled fact in the card's record, by the shipped id suffix. */
	dialogField(name: "goal" | "acceptance" | "scope-out" | "verify" | "plan" | "reviewed" | "landed"): Locator {
		return this.page.locator(`#card-dialog-${name}`);
	}

	dialogSign(): Locator {
		return this.page.locator("#card-dialog-sign");
	}

	viewTab(view: BoardView): Locator {
		return this.page.locator(`#board-view-${view}`);
	}

	viewPanel(view: BoardView): Locator {
		return this.page.locator(`#board-view-panel-${view}`);
	}

	async switchView(view: BoardView): Promise<void> {
		await this.viewTab(view).click();
	}

	quickOpen(): Locator {
		return this.page.locator("#board-quick-open");
	}

	filterInput(): Locator {
		return this.page.locator("#board-filter");
	}

	filterClear(): Locator {
		return this.page.locator("#board-filter-clear");
	}

	async filter(text: string): Promise<void> {
		await this.quickOpen().click();
		await this.filterInput().fill(text);
		await this.page.keyboard.press("Escape");
	}

	async clearFilter(): Promise<void> {
		await this.filterClear().click();
	}

	/** The narrow-layout lane picker, and one lane's button in it. */
	picker(): Locator {
		return this.page.locator("#board-picker");
	}

	pickerButton(lane: Lane): Locator {
		return this.page.locator(`#board-picker [data-value="${lane}"]`);
	}

	/** The keys sheet, opened by the header's `?` button. */
	keysOpen(): Locator {
		return this.page.locator("#keys-open");
	}

	keysSheet(): Locator {
		return this.page.locator("#board-keys");
	}

	/** The roster sheet. */
	rosterOpen(): Locator {
		return this.page.locator("#board-roster-open");
	}

	rosterSheet(): Locator {
		return this.page.locator("#board-fleet");
	}

	/** The stream state chip and the reload control a dropped stream offers. */
	status(): Locator {
		return this.page.locator("#board-status");
	}

	reloadHint(): Locator {
		return this.page.locator("#reload-hint");
	}

	/** The footer's store/count line and the done meter. */
	where(): Locator {
		return this.page.locator("#board-where");
	}

	progress(): Locator {
		return this.page.locator("#board-progress");
	}

	/** The repository name and the header. */
	repo(): Locator {
		return this.page.locator("#board-repo");
	}

	/** The card dialog's note list, reason and owner. */
	dialogNotes(): Locator {
		return this.page.locator("#card-dialog-notes");
	}

	dialogReason(): Locator {
		return this.page.locator("#card-dialog-reason");
	}

	dialogOwner(): Locator {
		return this.page.locator("#card-dialog-owner");
	}

	/** The quick-open palette dialog and its status line. */
	filterDialog(): Locator {
		return this.page.locator("#board-filter-dialog");
	}

	filterStatus(): Locator {
		return this.page.locator("#board-filter-status");
	}
}

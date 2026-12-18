/**
 * The browse page: locators and actions, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

export class BrowsePage {
	constructor(readonly page: Page) {}

	treeRow(path: string): Locator {
		return this.page.locator(`nav.bf-tree .cb-rail-row[data-path="${path}"]`);
	}

	treeRows(): Locator {
		return this.page.locator("nav.bf-tree .cb-rail-row");
	}

	treeToggle(folder: string): Locator {
		return this.page.locator(`nav.bf-tree li:has(> .cb-rail-row[data-path="${folder}"]) > .bf-tree__tw--toggle`);
	}

	changeMark(path: string): Locator {
		return this.treeRow(path).locator(".browse-change");
	}

	async expandFolder(folder: string, child: string): Promise<void> {
		await this.treeToggle(folder).click();
		await this.treeRow(child).waitFor({ state: "attached" });
	}

	rail(): Locator {
		return this.page.locator(".bf-rail__list");
	}

	sidebar(): Locator {
		return this.page.locator(".bf-app__sidebar");
	}

	summary(): Locator {
		return this.page.locator(".bf-panel__summary");
	}

	async openBand(): Promise<void> {
		await this.summary().click();
	}

	fileMenuTrigger(): Locator {
		return this.page.locator("#file-menu-trigger");
	}

	fileMenuPanel(): Locator {
		return this.page.locator(".bf-menu__list");
	}

	headActions(): Locator {
		return this.page.locator(".browse-head-actions");
	}

	controlBar(): Locator {
		return this.page.locator(".bf-app__ctl");
	}

	subject(): Locator {
		return this.page.locator(".bf-context--subject");
	}

	liveState(): Locator {
		return this.page.locator("#live-state");
	}

	paletteTrigger(): Locator {
		return this.page.locator("#quick-open");
	}

	paletteInput(): Locator {
		return this.page.locator("#palette-input");
	}

	paletteStatus(): Locator {
		return this.page.locator(".bf-dialog__status");
	}

	async paletteReady(): Promise<void> {
		await expect
			.poll(async () =>
				this.page.evaluate(
					() => typeof (globalThis as unknown as { bfPalette?: { open?: unknown } }).bfPalette?.open === "function",
				),
			)
			.toBe(true);
	}

	async openPalette(): Promise<void> {
		await this.paletteReady();
		await this.page.evaluate(() => {
			(globalThis as unknown as { bfPalette: { open(): void } }).bfPalette.open();
		});
		await this.paletteInput().waitFor();
	}

	async closePalette(): Promise<void> {
		await this.page.evaluate(() => {
			(globalThis as unknown as { bfPalette: { close(): void } }).bfPalette.close();
		});
	}

	async search(query: string): Promise<void> {
		await this.paletteInput().fill(query);
	}
}

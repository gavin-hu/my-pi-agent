/**
 * The browse page: locators and actions, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";
import { BROWSE_PAINT_MS } from "../fixtures/browse.ts";

/** A box a reader sees, in CSS pixels, and how far its content overflows it. */
export interface Box {
	left: number;
	right: number;
	width: number;
	height: number;
	clipped: number;
}

/** Where the current tree row sits in the box that scrolls it. */
export interface Place {
	path: string;
	scroll: number;
	boxHeight: number;
	rowHeight: number;
	inside: boolean;
	open: boolean;
}

/** The palette status line's visible words and geometry. */
export interface StatusReading {
	text: string;
	clipped: boolean;
	height: number;
}

interface Boxed {
	scrollWidth: number;
	clientWidth: number;
	getBoundingClientRect(): { top: number; bottom: number; left: number; right: number; width: number; height: number };
}

interface ScrollBox extends Boxed {
	scrollTop: number;
	querySelector(selector: string): {
		getAttribute(name: string): string | null;
		getBoundingClientRect(): { top: number; bottom: number; height: number };
	} | null;
	closest(selector: string): { open?: boolean } | null;
}

const VIEW_KEY = "codebase-view";

export class BrowsePage {
	constructor(readonly page: Page) {}

	async goto(address: string): Promise<void> {
		await this.page.goto(address, { waitUntil: "load" });
	}

	async close(): Promise<void> {
		await this.page.close();
	}

	async seedStoredView(view: string): Promise<void> {
		await this.page.addInitScript(
			`try { localStorage.setItem(${JSON.stringify(VIEW_KEY)}, ${JSON.stringify(view)}); } catch (e) {}`,
		);
	}

	async waitForPath(path: string): Promise<void> {
		await this.page.waitForURL((url) => url.pathname === path, { timeout: BROWSE_PAINT_MS });
	}

	pathname(): string {
		return new URL(this.page.url()).pathname;
	}

	tree(): Locator {
		// The folded band's tree is outside the accessibility tree but still attached for reveal checks.
		return this.page.getByRole("navigation", { name: "File tree", includeHidden: true });
	}

	/** The row's shipped data-path names the full path; its link name merges the row's cells. */
	treeRow(path: string): Locator {
		return this.tree().locator(`[data-path="${path}"]`);
	}

	treeRows(): Locator {
		return this.tree().locator(".cb-rail-row");
	}

	async treeCount(): Promise<number> {
		return this.tree().count();
	}

	/** The twisty is aria-hidden and has no accessible name; its folder row names it. */
	treeToggle(folder: string): Locator {
		return this.tree().locator(`li:has(> .cb-rail-row[data-path="${folder}"]) > .bf-tree__tw--toggle`);
	}

	treeCurrentRow(): Locator {
		return this.tree().locator('[aria-current="true"]');
	}

	/** The changed dot is a glyph span with no accessible role; the shipped class marks it. */
	changeMark(path: string): Locator {
		return this.treeRow(path).locator(".browse-change");
	}

	async expandFolder(folder: string, child: string): Promise<void> {
		await this.treeToggle(folder).click();
		await this.treeRow(child).waitFor({ state: "attached" });
	}

	/** The scroll box has no accessible role; the shipped class is the box that scrolls. */
	rail(): Locator {
		return this.page.locator(".bf-rail__list");
	}

	/** The disclosure has no named role locator; its open state and scrollTop are read here. */
	sidebar(): Locator {
		return this.page.locator("details.bf-app__sidebar");
	}

	summary(): Locator {
		return this.sidebar().getByText("Files", { exact: true });
	}

	async openBand(): Promise<void> {
		await this.summary().click();
	}

	async sidebarScrollTop(): Promise<number> {
		return this.sidebar().evaluate((node) => (node as unknown as { scrollTop: number }).scrollTop);
	}

	async place(box: "rail" | "sidebar"): Promise<Place> {
		const target = box === "rail" ? this.rail() : this.sidebar();
		return target.evaluate((node) => {
			const at = 1;
			const scrollBox = node as unknown as ScrollBox;
			const row = scrollBox.querySelector("nav.bf-tree .cb-rail-row[aria-current]");
			if (row === null) throw new Error("the page drew no current row in the box");
			const outer = scrollBox.getBoundingClientRect();
			const inner = row.getBoundingClientRect();
			const panel = scrollBox.closest("details.bf-app__sidebar");
			return {
				path: row.getAttribute("data-path") || "",
				scroll: scrollBox.scrollTop,
				boxHeight: outer.height,
				rowHeight: inner.height,
				inside: inner.top >= outer.top - at && inner.bottom <= outer.bottom + at,
				open: !!(panel && panel.open),
			};
		});
	}

	/** The menu trigger's accessible name is its aria-label; the glyph itself is unnamed. */
	fileMenuTrigger(): Locator {
		return this.page.getByLabel("More file actions");
	}

	/** The panel is a plain div with no accessible role; the shipped class names its list. */
	fileMenuPanel(): Locator {
		return this.page.locator(".bf-menu__list");
	}

	/** The head action row is a layout container with no accessible role. */
	headActions(): Locator {
		return this.page.locator(".browse-head-actions");
	}

	/** The control bar is a layout container with no accessible role. */
	controlBar(): Locator {
		return this.page.locator(".bf-app__ctl");
	}

	private async boxOf(locator: Locator): Promise<Box> {
		return locator.evaluate((node) => {
			const element = node as unknown as Boxed;
			const box = element.getBoundingClientRect();
			return {
				left: box.left,
				right: box.right,
				width: box.width,
				height: box.height,
				clipped: element.scrollWidth - element.clientWidth,
			};
		});
	}

	async fileMenuPanelBox(): Promise<Box> {
		return this.boxOf(this.fileMenuPanel());
	}

	async headActionsBox(): Promise<Box> {
		return this.boxOf(this.headActions());
	}

	async controlBarBox(): Promise<Box> {
		return this.boxOf(this.controlBar());
	}

	async focusFileMenuTrigger(): Promise<void> {
		await this.fileMenuTrigger().focus();
	}

	async pressKey(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	async focusedId(): Promise<string> {
		return this.page.evaluate(
			() =>
				(
					globalThis as unknown as { document: { activeElement: { getAttribute(name: string): string | null } | null } }
				).document.activeElement?.getAttribute("id") ?? "",
		);
	}

	async fileMenuPanelVisible(): Promise<boolean> {
		return this.fileMenuPanel().isVisible();
	}

	/** The live chip has no accessible role and the client binds to its shipped id. */
	liveState(): Locator {
		return this.page.locator("#live-state");
	}

	paletteTrigger(): Locator {
		return this.page.getByRole("button", { name: "quick open" });
	}

	paletteDialog(): Locator {
		return this.page.getByRole("dialog", { name: "Quick open a file" });
	}

	paletteInput(): Locator {
		return this.paletteDialog().getByRole("combobox", { name: "Quick open a file" });
	}

	paletteStatus(): Locator {
		return this.paletteDialog().getByRole("status");
	}

	async paletteReady(): Promise<void> {
		await this.page.waitForFunction(
			() => typeof (globalThis as unknown as { bfPalette?: { open?: unknown } }).bfPalette?.open === "function",
		);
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

	async paletteExpanded(): Promise<string | null> {
		return this.paletteTrigger().getAttribute("aria-expanded");
	}

	async paletteStatusText(): Promise<string> {
		return this.paletteStatus().evaluate((node) => (node.textContent ?? "").trim());
	}

	async paletteStatusReading(): Promise<StatusReading> {
		return this.paletteStatus().evaluate((node) => {
			const element = node as unknown as Boxed & { textContent: string | null };
			const box = element.getBoundingClientRect();
			return {
				text: (element.textContent ?? "").trim(),
				clipped: element.scrollWidth - element.clientWidth > 1,
				height: Math.round(box.height),
			};
		});
	}

	/** Code lines have no accessible role; the shipped class marks each folded row. */
	codeLine(): Locator {
		return this.page.locator("pre.bf-code .bf-code__line").first();
	}

	async codeLineLefts(): Promise<number[]> {
		return this.codeLine().evaluate((node) => {
			const element = node as unknown as {
				ownerDocument: {
					createRange(): {
						selectNodeContents(node: unknown): void;
						getClientRects(): ArrayLike<{ left: number; top: number }>;
					};
				};
			};
			const range = element.ownerDocument.createRange();
			range.selectNodeContents(element);
			const rows = new Map<number, number>();
			Array.prototype.forEach.call(range.getClientRects(), (rect: { left: number; top: number }) => {
				const top = Math.round(rect.top);
				const left = rows.get(top);
				if (left === undefined || rect.left < left) rows.set(top, rect.left);
			});
			return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
		});
	}
}

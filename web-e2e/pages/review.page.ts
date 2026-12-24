/**
 * The plan review page: locators, actions and DOM reads, with no assertions.
 *
 * Selectors reach a control by its role and accessible name where the markup has one; the
 * remaining hooks are ids or classes the page's contract owns and are commented where they sit.
 */

import type { Locator, Page } from "@playwright/test";

/** The switch's values and the words a reader sees on them. */
const VIEW_LABELS: Readonly<Record<string, string>> = {
	all: "All",
	changed: "Changed",
	comments: "Comments",
};

/** What one case reads off the served page's narrow band. */
export interface BandShape {
	sectionsOpen: boolean;
	planTop: number;
	docTop: number;
	bandHeight: number;
	headerBottom: number;
	summaryTop: number;
	summaryHeight: number;
	headVisible: boolean;
	chips: { view: string; steps: string; comments: string };
	linkTops: number[];
	linkHeights: number[];
	linkPads: string[];
	listDisplay: string;
	bandScrolls: number;
}

/** The narrow review's fold, More menu, and close control as boxes. */
export interface SkinShape {
	sectionsOpen: boolean;
	moreOpen: boolean;
	planTop: number;
	viewTop: number;
	viewInSection: boolean;
	noteInSection: boolean;
	closeTop: number;
	closeVisible: boolean;
	rowTop: number;
	rowBottom: number;
}

/** The notes column's scroll state beside the plan. */
export interface ColumnState {
	planScroll: number;
	columnScroll: number;
	overflow: string;
	threads: Array<{ line: number; cardTop: number; blockTop: number; pad: number }>;
}

/** The filtered page's scroll state and every thread's line. */
export interface FilterState {
	planScroll: number;
	columnScroll: number;
	threads: Array<{ line: number; hidden: boolean; cardTop: number; blockTop: number; pad: number }>;
}

/** The open card's position against its words and the layer's edge. */
export interface CardState {
	cardTop: number;
	blockTop: number;
	paneTop: number;
	pinned: string | null;
	line: string;
}

/** The finger-sized controls, measured as a touch context meets them. */
export interface FingerShape {
	add: { h: number; up: boolean };
	actions: number;
	note: number;
	more: number;
	switchItem: number;
	help: { w: number; h: number };
	theme: { w: number; h: number };
}

/** Every old half in the document, and whether the page is showing it. */
export interface Halves {
	drawn: number;
	shown: number;
	struck: boolean;
	text: string;
}

/** The facts one narrow-review case reads, measured in the page. */
export interface ReadingSectionState {
	label: string;
	title: string;
	maxWidth: string;
	nowrap: string;
	ellipsis: string;
	actionVisible: boolean;
	insideTheRow: boolean;
}

interface FocusElement {
	id?: string;
	tagName?: string;
	contains?(node: unknown): boolean;
	getAttribute(name: string): string | null;
}

interface FocusDocument {
	activeElement: FocusElement | null;
	documentElement: { getAttribute(name: string): string | null };
	getElementById(id: string): FocusElement | null;
}

export class ReviewPage {
	constructor(readonly page: Page) {}

	// ---- lifetime and global actions ----

	async open(url: string): Promise<this> {
		await this.page.goto(url, { waitUntil: "load" });
		await this.plan().waitFor({ state: "visible" });
		await this.blocks().first().waitFor({ state: "attached" });
		return this;
	}

	async park(): Promise<void> {
		await this.page.goto("about:blank");
	}

	async close(): Promise<void> {
		await this.page.close().catch(() => undefined);
	}

	async reload(): Promise<void> {
		await this.page.reload({ waitUntil: "load" });
	}

	/** Start collecting page errors and console errors into one list a case can read. */
	watchErrors(): string[] {
		const errors: string[] = [];
		this.page.on("pageerror", (error) => errors.push(String(error)));
		this.page.on("console", (message) => {
			if (message.type() === "error") errors.push(message.text());
		});
		return errors;
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	async setViewport(width: number, height: number): Promise<void> {
		await this.page.setViewportSize({ width, height });
	}

	async clockFastForward(ms: number): Promise<void> {
		await this.page.clock.fastForward(ms);
	}

	async emulatePrint(): Promise<void> {
		await this.page.emulateMedia({ media: "print" });
	}

	async resetMedia(): Promise<void> {
		await this.page.emulateMedia({ media: null });
	}

	async dispatchWindowEvent(name: string): Promise<void> {
		await this.page.evaluate((event) => {
			const win = globalThis as unknown as {
				dispatchEvent(event: unknown): void;
				Event: new (name: string) => unknown;
			};
			win.dispatchEvent(new win.Event(event));
		}, name);
	}

	async blurActive(): Promise<void> {
		await this.page.evaluate(() => {
			(
				globalThis as unknown as { document: { activeElement: { blur?: () => void } | null } }
			).document.activeElement?.blur?.();
		});
	}

	/** Select `chars` characters of a block's text and return what the browser selected. */
	async selectBlockText(line: number, chars: number): Promise<string> {
		return this.page.evaluate(
			({ line: at, chars: count }) => {
				interface TextShape {
					data: { length: number };
				}
				const scope = globalThis as unknown as {
					document: {
						querySelector(selector: string): unknown;
						createTreeWalker(root: unknown, what: number, filter: null): { nextNode(): TextShape | null };
						createRange(): {
							setStart(node: TextShape, offset: number): void;
							setEnd(node: TextShape, offset: number): void;
						};
					};
					NodeFilter: { SHOW_TEXT: number };
					window: {
						getSelection(): {
							removeAllRanges(): void;
							addRange(range: unknown): void;
							toString(): string;
						};
					};
				};
				const wrap = scope.document.querySelector(`#plan .bf-block[data-line="${at}"]`);
				const walker = scope.document.createTreeWalker(wrap, scope.NodeFilter.SHOW_TEXT, null);
				const node = walker.nextNode();
				if (node === null) throw new Error("the block has no text to select");
				const range = scope.document.createRange();
				range.setStart(node, 0);
				range.setEnd(node, Math.min(count, node.data.length));
				const selection = scope.window.getSelection();
				selection.removeAllRanges();
				selection.addRange(range);
				return selection.toString();
			},
			{ line, chars },
		);
	}

	// ---- header, state and doors ----

	/** The subject label is a plain span whose id is the page's contract; it has no role. */
	title(): Locator {
		return this.page.locator("#plan-title");
	}

	/** The status line is a plain span with no ARIA role; its id is the page's contract. */
	status(): Locator {
		return this.page.locator("#status");
	}

	announce(): Locator {
		return this.page.getByRole("status");
	}

	/** The state chip has no role; its shipped id names the chip's busy/state state. */
	liveChip(): Locator {
		return this.page.locator("#review-state");
	}

	/** The chip's text half carries the state word and has no role of its own. */
	liveText(): Locator {
		return this.liveChip().locator(".bf-live__text");
	}

	/** The reload control the header reveals once the stream is dead. */
	reloadHint(): Locator {
		return this.page.locator("#reload-hint");
	}

	async ringState(): Promise<{ animation: string; on: boolean }> {
		return this.page.evaluate(() => {
			const node = (
				globalThis as unknown as { document: { querySelector(selector: string): unknown } }
			).document.querySelector(".bf-live .bf-spin") as {
				classList: { contains(name: string): boolean };
			};
			const animation = (
				globalThis as unknown as { getComputedStyle(node: unknown): { animationName: string } }
			).getComputedStyle(node).animationName;
			return { animation, on: node.classList.contains("bf-spin--on") };
		});
	}

	/** The header action row has no accessible name; the shipped class is its contract. */
	actions(): Locator {
		return this.page.locator(".bf-app__actions");
	}

	approve(): Locator {
		return this.actions().getByRole("button", { name: "Approve & run" });
	}

	refine(): Locator {
		return this.actions().getByRole("button", { name: "Refine" });
	}

	/** The door's word becomes the tick on confirmation, so no stable accessible name selects it. */
	save(): Locator {
		return this.actions().getByRole("button", { name: /Save feedback|\u2713/ });
	}

	cancel(): Locator {
		return this.actions().getByRole("button", { name: "Back to Pi" });
	}

	/** The native summary disclosure has no role locator; its id is the fold's contract. */
	moreToggle(): Locator {
		return this.page.locator("#review-more > summary");
	}

	/** The confirmation word is swapped to a tick by the client; this hook names the word slot. */
	saveWord(): Locator {
		return this.page.locator("#save .review-door__word");
	}

	/** The unsaved mark is aria-hidden and has no accessible role. */
	saveDot(): Locator {
		return this.page.locator("#save .review-save__dot");
	}

	async saveDotHidden(): Promise<boolean> {
		return this.page.evaluate(() => {
			const node = (
				globalThis as unknown as { document: { querySelector(selector: string): unknown } }
			).document.querySelector("#save .review-save__dot") as { hidden: boolean } | null;
			return node?.hidden ?? true;
		});
	}

	async approveShortcut(): Promise<string | null> {
		return this.approve().getAttribute("aria-keyshortcuts");
	}

	async actionGaps(): Promise<Array<number | null>> {
		return this.page.evaluate(() => {
			const nodes = Array.from(
				(
					globalThis as unknown as {
						document: {
							querySelectorAll(selector: string): ArrayLike<{
								getBoundingClientRect(): { left: number; right: number };
							}>;
						};
					}
				).document.querySelectorAll("#approve, #refine, #save, #cancel"),
			);
			return nodes.slice(1).map((node, index) => {
				const before = nodes[index];
				return before === undefined
					? null
					: Math.round(node.getBoundingClientRect().left - before.getBoundingClientRect().right);
			});
		});
	}

	confirmDialog(): Locator {
		return this.page.getByRole("dialog", { name: /Save and send\?|Leave without saving\?/ });
	}

	confirmHeading(): Locator {
		return this.confirmDialog().getByRole("heading");
	}

	confirmCancel(): Locator {
		return this.confirmDialog().getByRole("button", { name: "Keep reviewing" });
	}

	confirmAccept(): Locator {
		return this.confirmDialog().getByRole("button", { name: /Save and send|Leave without saving/ });
	}

	approveDialog(): Locator {
		return this.page.getByRole("dialog", { name: "Approve and run the plan?" });
	}

	approveCancel(): Locator {
		return this.approveDialog().getByRole("button", { name: "Cancel" });
	}

	approveConfirm(): Locator {
		return this.approveDialog().getByRole("button", { name: "Approve & run" });
	}

	refineDialog(): Locator {
		return this.page.getByRole("dialog", { name: "Refine the plan?" });
	}

	refineText(): Locator {
		return this.refineDialog().getByLabel("What should change?");
	}

	refineCancel(): Locator {
		return this.refineDialog().getByRole("button", { name: "Cancel" });
	}

	refineSend(): Locator {
		return this.refineDialog().getByRole("button", { name: "Refine" });
	}

	keysSheet(): Locator {
		return this.page.getByRole("dialog", { name: "Keyboard shortcuts" });
	}

	keysButton(): Locator {
		return this.page.getByRole("button", { name: "?", exact: true });
	}

	keysClose(): Locator {
		return this.keysSheet().getByRole("button", { name: "Close" });
	}

	/** The sheet's list is a dl with no accessible role name; the class is the kit's contract. */
	keysList(): Locator {
		return this.keysSheet().locator(".bf-keys");
	}

	shortcutsToggle(): Locator {
		return this.keysSheet().getByRole("checkbox", { name: "Keyboard shortcuts" });
	}

	async confirmDialogTag(): Promise<string | null> {
		return this.confirmDialog().evaluate((node) => node.tagName);
	}

	async keysSheetTag(): Promise<string | null> {
		return this.keysSheet().evaluate((node) => node.tagName);
	}

	async modality(): Promise<string | null> {
		return this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			return doc.documentElement.getAttribute("data-modality");
		});
	}

	async activeId(): Promise<string | null> {
		return this.page.evaluate(() => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			const active = doc.activeElement;
			const id = active?.getAttribute("id") ?? null;
			return id === "" ? null : id;
		});
	}

	async activeInside(dialogId: string): Promise<boolean> {
		return this.page.evaluate((id) => {
			const doc = (globalThis as unknown as { document: FocusDocument }).document;
			const dialog = doc.getElementById(id);
			const active = doc.activeElement;
			return !!(dialog && active && (active === dialog || dialog.contains?.(active)));
		}, dialogId);
	}

	async ringOfActive(): Promise<{ style: string; width: string }> {
		return this.page.evaluate(() => {
			const view = globalThis as unknown as {
				document: FocusDocument;
				getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string };
			};
			const style = view.getComputedStyle(view.document.activeElement);
			return { style: style.outlineStyle, width: style.outlineWidth };
		});
	}

	async sessionDraft(): Promise<string | null> {
		return this.page.evaluate(() =>
			(globalThis as unknown as { sessionStorage: { getItem(key: string): string | null } }).sessionStorage.getItem(
				"bf-review-draft",
			),
		);
	}

	// ---- view switch, facts, rail and outline ----

	viewSwitch(): Locator {
		return this.page.getByRole("group", { name: "Show in the plan" });
	}

	viewChoice(value: string): Locator {
		return this.viewSwitch().getByRole("button", { name: VIEW_LABELS[value] ?? value });
	}

	async showView(value: string): Promise<void> {
		await this.viewChoice(value).click();
	}

	async pressedViewValue(): Promise<string> {
		const pressed = this.viewSwitch().getByRole("button", { pressed: true });
		return (await pressed.getAttribute("data-value")) ?? "";
	}

	/** The view sentence is a plain paragraph with no role; its id is the page's contract. */
	viewNote(): Locator {
		return this.page.locator("#review-note");
	}

	/** The switch's caption is a paragraph with no ARIA role; its id is the page's contract. */
	viewCaption(): Locator {
		return this.page.locator("#review-view-label");
	}

	outline(): Locator {
		return this.page.getByRole("navigation", { name: "Sections" });
	}

	outlineLinks(): Locator {
		return this.outline().getByRole("link");
	}

	/** A link's accessible name merges its section name and facts; its href names the section anchor. */
	outlineLink(id: string): Locator {
		return this.page.locator(`#outline-list a[href="#${id}"]`);
	}

	/** The current state is an attribute on the link; no role locator narrows to the marked row. */
	outlineCurrent(): Locator {
		return this.outline().locator('[aria-current="true"]');
	}

	/** A resting outline row: the current row keeps its selected paper, so hover is read on another. */
	restingOutlineLink(): Locator {
		return this.page.locator('#outline-list a:not([aria-current="true"])').first();
	}

	async restingOutlinePaint(): Promise<{ colour: string; background: string }> {
		return this.restingOutlineLink().evaluate((node) => {
			const paint = (
				globalThis as unknown as {
					getComputedStyle(element: unknown): { color: string; backgroundColor: string };
				}
			).getComputedStyle(node);
			return { colour: paint.color, background: paint.backgroundColor };
		});
	}

	/** The link's accessible name merges its label with the facts beside it; the class names the label. */
	outlineLabel(id: string): Locator {
		return this.outlineLink(id).locator(".bf-outline__label");
	}

	/** The count badge is a span named by aria-label; the class is its shipped hook. */
	outlineCount(id: string): Locator {
		return this.outlineLink(id).locator(".review-outline__count");
	}

	async outlineRows(): Promise<Array<{ height: number; size: string; current: boolean }>> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { querySelectorAll(selector: string): ArrayLike<Shape> };
			};
			interface Shape {
				getBoundingClientRect(): { height: number };
				getAttribute(name: string): string | null;
				querySelector(selector: string): Shape | null;
				textContent: string | null;
			}
			const nodes = doc.document.querySelectorAll("#outline-list li");
			const out: Array<{ height: number; size: string; current: boolean }> = [];
			for (let index = 0; index < nodes.length; index += 1) {
				const node = nodes[index];
				if (node === undefined) continue;
				const link = node.querySelector("a");
				out.push({
					height: Math.round(node.getBoundingClientRect().height),
					size: link?.querySelector(".review-outline__size")?.textContent ?? "",
					current: link?.getAttribute("aria-current") === "true",
				});
			}
			return out;
		});
	}

	/** The reading-line section label is a plain span with no role; its id is the page's contract. */
	readingSection(): Locator {
		return this.page.locator("#reading-section");
	}

	async readingSectionState(): Promise<ReadingSectionState> {
		return this.page.evaluate(() => {
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): unknown;
					getElementById(id: string): unknown;
				};
				window: { getComputedStyle(node: unknown): { maxWidth: string; whiteSpace: string; textOverflow: string } };
			};
			const current = scope.document.querySelector("#outline-list a[aria-current='true']") as {
				getAttribute(name: string): string | null;
			} | null;
			const label = scope.document.getElementById("reading-section") as {
				textContent: string;
				getBoundingClientRect(): { right: number };
			};
			const style = scope.window.getComputedStyle(label);
			const action = scope.document.querySelector(".bf-app__actions .bf-btn") as {
				getBoundingClientRect(): { width: number };
			} | null;
			const labelBox = label.getBoundingClientRect();
			const actionBox = action ? action.getBoundingClientRect() : null;
			const group = (
				scope.document.querySelector(".review-where") as { getBoundingClientRect(): { right: number } }
			).getBoundingClientRect();
			return {
				label: label.textContent,
				title: current ? (current.getAttribute("data-title") ?? "") : "",
				maxWidth: style.maxWidth,
				nowrap: style.whiteSpace,
				ellipsis: style.textOverflow,
				actionVisible: actionBox ? actionBox.width > 0 : false,
				insideTheRow: Math.round(labelBox.right) <= Math.round(group.right) + 1,
			};
		});
	}

	/** The band's chips are plain spans named by their contract ids, with no ARIA role. */
	bandView(): Locator {
		return this.page.locator("#band-view");
	}

	bandSteps(): Locator {
		return this.page.locator("#band-steps");
	}

	bandComments(): Locator {
		return this.page.locator("#band-comments");
	}

	async bandChips(): Promise<{ view: string; steps: string; comments: string }> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { getElementById(id: string): { textContent: string | null } | null };
			};
			const text = (id: string): string => (doc.document.getElementById(id)?.textContent ?? "").trim();
			return { view: text("band-view"), steps: text("band-steps"), comments: text("band-comments") };
		});
	}

	/** The rail facts are plain spans with contract ids and no ARIA role. */
	factProof(): Locator {
		return this.page.locator("#fact-proof");
	}

	factSize(): Locator {
		return this.page.locator("#fact-size");
	}

	commentTotal(): Locator {
		return this.page.locator("#comment-total");
	}

	notesCount(): Locator {
		return this.page.locator("#notes-count");
	}

	notesOpen(): Locator {
		return this.page.locator("#notes-open");
	}

	/** The finish sentence is a paragraph with no role; its class is the page's contract. */
	finish(): Locator {
		return this.page.locator(".review-finish");
	}

	/** The role chip is a plain span with no role; its class is the page's contract. */
	roleChip(): Locator {
		return this.page.locator(".review-where__role");
	}

	// ---- the plan document ----

	/** The document box has no ARIA role; its shipped id is the scroll and content contract. */
	plan(): Locator {
		return this.page.locator("#plan");
	}

	/** Rendered block wrappers carry a source line and no ARIA role; the class is the contract. */
	blocks(): Locator {
		return this.plan().locator(".bf-block");
	}

	/** A block wrapper has no role; the shipped data-line names the source line it anchors. */
	block(line: number): Locator {
		return this.plan().locator(`.bf-block[data-line="${line}"]`);
	}

	/** A heading block's anchor id has no role; the id is the section anchor contract. */
	headingBlock(id: string): Locator {
		return this.plan().locator(`.bf-block[id="${id}"]`);
	}

	visibleBlocks(): Locator {
		return this.plan().locator(".bf-block:not([hidden])");
	}

	async visibleBlockLines(): Promise<string[]> {
		return this.visibleBlocks().evaluateAll((nodes) =>
			nodes.map(
				(node) => (node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-line") ?? "",
			),
		);
	}

	/** The active block is a state class on a wrapper with no role. */
	activeBlock(): Locator {
		return this.plan().locator(".bf-block--active");
	}

	async activeLine(): Promise<string | null> {
		return this.activeBlock().getAttribute("data-line");
	}

	async focusedBlockLine(): Promise<string | null> {
		return this.page.locator("#plan .bf-block:focus").getAttribute("data-line");
	}

	/** The block's comment control carries the block's name in its aria-label. */
	addControls(): Locator {
		return this.page.getByRole("button", { name: /^Note on / });
	}

	addControl(line: number): Locator {
		return this.block(line).getByRole("button", { name: /^Note on / });
	}

	async addControlLabels(): Promise<Array<string | null>> {
		return this.addControls().evaluateAll((nodes) =>
			nodes.map((node) =>
				(node as unknown as { getAttribute(name: string): string | null }).getAttribute("aria-label"),
			),
		);
	}

	async addControlBox(line: number): Promise<{ width: number; height: number }> {
		return this.addControl(line).evaluate((node) => {
			const box = node.getBoundingClientRect();
			return { width: Math.round(box.width), height: Math.round(box.height) };
		});
	}

	/** The count badge is an image named by its aria-label. */
	badge(): Locator {
		return this.page.getByRole("img", { name: /^\d+ notes?$/ }).first();
	}

	async badgeShape(): Promise<{ role: string | null; label: string | null; text: string | null }> {
		return this.badge().evaluate((node) => ({
			role: node.getAttribute("role"),
			label: node.getAttribute("aria-label"),
			text: node.textContent,
		}));
	}

	/** Comments drawn inside the document have no role target; the class marks their absence. */
	planComments(): Locator {
		return this.plan().locator(".bf-comment");
	}

	planListItems(): Locator {
		return this.plan().locator("li");
	}

	resolvedCommentBody(): Locator {
		return this.resolvedComments().locator(".bf-comment__body");
	}

	/** The list run's blocks, items and margins, read off the rendered frame. */
	async listRunShape(): Promise<
		Array<{
			runEnd: boolean;
			items: number;
			text: string;
			top: number;
			bottom: number;
			listMargin: string | null;
		}>
	> {
		return this.page.evaluate(`(function () {
			var nodes = Array.prototype.slice.call(document.querySelectorAll("#plan .bf-block"));
			return nodes.filter(function (node) { return node.getAttribute("data-kind") === "list"; }).map(function (node) {
				var box = node.getBoundingClientRect();
				var list = node.querySelector(":scope > ul, :scope > ol");
				return {
					runEnd: node.getAttribute("data-run-end") === "1",
					items: node.querySelectorAll(":scope > ul > li, :scope > ol > li").length,
					text: (node.textContent || "").trim(),
					top: box.top,
					bottom: box.bottom,
					listMargin: list === null ? null : getComputedStyle(list).marginBottom
				};
			});
		})()`) as Promise<
			Array<{
				runEnd: boolean;
				items: number;
				text: string;
				top: number;
				bottom: number;
				listMargin: string | null;
			}>
		>;
	}

	async planOverflowX(): Promise<number> {
		return this.page.evaluate(() => {
			const root = (
				globalThis as unknown as {
					document: { documentElement: { scrollWidth: number; clientWidth: number } };
				}
			).document.documentElement;
			return root.scrollWidth - root.clientWidth;
		});
	}

	async planScrollTop(): Promise<number> {
		return this.plan().evaluate((node) => Math.round((node as unknown as { scrollTop: number }).scrollTop));
	}

	async setPlanScrollTop(top: number): Promise<void> {
		await this.plan().evaluate((node, value) => {
			(node as unknown as { scrollTop: number }).scrollTop = value;
		}, top);
	}

	async scrollPlanToTop(): Promise<void> {
		await this.setPlanScrollTop(0);
	}

	async scrollPlanToEnd(): Promise<void> {
		await this.plan().evaluate((node) => {
			const pane = node as unknown as { scrollTop: number; scrollHeight: number };
			pane.scrollTop = pane.scrollHeight;
		});
	}

	async scrollBlockIntoView(id: string): Promise<void> {
		await this.headingBlock(id).evaluate((node) => {
			(node as unknown as { scrollIntoView(options?: unknown): void }).scrollIntoView({ block: "start" });
		});
	}

	async suppressFocus(): Promise<void> {
		await this.page.evaluate(() => {
			const win = globalThis as unknown as {
				HTMLElement: { prototype: { focus: (this: unknown, options?: unknown) => void } };
				__focusCalls: Array<{ id: string; preventScroll: boolean }>;
			};
			win.__focusCalls = [];
			win.HTMLElement.prototype.focus = function (this: unknown, options?: unknown): void {
				const node = this as { id: string };
				win.__focusCalls.push({
					id: node.id,
					preventScroll: (options as { preventScroll?: boolean } | undefined)?.preventScroll === true,
				});
			};
		});
	}

	async focusCalls(): Promise<Array<{ id: string; preventScroll: boolean }>> {
		return this.page.evaluate(
			() => (globalThis as unknown as { __focusCalls: Array<{ id: string; preventScroll: boolean }> }).__focusCalls,
		);
	}

	// ---- the notes column and its cards ----

	notesColumn(): Locator {
		return this.page.getByRole("complementary", { name: "Notes" });
	}

	/** A thread is a named list; its data-line is the block anchor, which has no accessible name. */
	noteThread(line: number): Locator {
		return this.notesColumn().locator(`.bf-comments[data-line="${line}"]`);
	}

	/** Threads are named lists; data-line names the block they hang beside. */
	noteThreads(): Locator {
		return this.notesColumn().locator(".bf-comments[data-line]");
	}

	threadCards(line: number): Locator {
		return this.noteThread(line).getByRole("listitem");
	}

	async threadCardAttrs(line: number): Promise<Array<{ role: string | null; tabindex: string | null }>> {
		return this.threadCards(line).evaluateAll((nodes) =>
			nodes.map((node) => {
				const item = node as unknown as { getAttribute(name: string): string | null };
				return { role: item.getAttribute("role"), tabindex: item.getAttribute("tabindex") };
			}),
		);
	}

	comments(): Locator {
		return this.notesColumn().getByRole("listitem");
	}

	commentCard(index = 0): Locator {
		return this.comments().nth(index);
	}

	/** A card's body is a div with no ARIA role; the class is the card's shipped contract. */
	commentBody(): Locator {
		return this.notesColumn().locator(".bf-comment__body");
	}

	/** The first card body inside one block's thread; the body has no role of its own. */
	threadBody(line: number): Locator {
		return this.noteThread(line).locator(".bf-comment__body").first();
	}

	/** The quote line has no role; the class is the comment card's contract. */
	commentQuote(): Locator {
		return this.notesColumn().locator(".bf-comment__quote");
	}

	/** The author label is a span with no role; the class is the card's contract. */
	commentLabel(): Locator {
		return this.notesColumn().locator(".bf-comment__label");
	}

	/** The intent chip is a span with no role; the class is the note contract. */
	commentIntent(): Locator {
		return this.notesColumn().locator(".bf-note__intent");
	}

	/** The outcome line is a div with no role; the class is the note contract. */
	commentOutcome(): Locator {
		return this.notesColumn().locator(".bf-note__outcome");
	}

	/** An outcome state is a data attribute on a card with no distinguishing role. */
	outcomeCards(state: string): Locator {
		return this.notesColumn().locator(`.bf-note[data-outcome="${state}"]`);
	}

	/** The action row is a div with no accessible name; buttons inside it carry the names. */
	commentActions(): Locator {
		return this.notesColumn().locator(".bf-comment__actions");
	}

	async commentActionHeights(index = 0): Promise<number[]> {
		return this.commentCard(index)
			.getByRole("button")
			.evaluateAll((nodes) =>
				nodes.map((node) =>
					Math.round(
						(node as unknown as { getBoundingClientRect(): { height: number } }).getBoundingClientRect().height,
					),
				),
			);
	}

	resolveButton(index = 0): Locator {
		return this.commentCard(index).getByRole("button", { name: /^(Resolve|Reopen)$/ });
	}

	editButton(index = 0): Locator {
		return this.commentCard(index).getByRole("button", { name: "Edit" });
	}

	deleteButton(index = 0): Locator {
		return this.commentCard(index).getByRole("button", { name: "Delete" });
	}

	saveEditButton(index = 0): Locator {
		return this.commentCard(index).getByRole("button", { name: "Save" });
	}

	cancelEditButton(index = 0): Locator {
		return this.commentCard(index).getByRole("button", { name: "Cancel" });
	}

	editTextarea(): Locator {
		return this.page.getByRole("textbox", { name: "Edit note" });
	}

	/** Resolved state is a class on a card with no distinct role. */
	resolvedComments(): Locator {
		return this.notesColumn().locator(".bf-comment--resolved");
	}

	async focusedCardText(): Promise<string> {
		return this.page.evaluate(() => {
			const active = (
				globalThis as unknown as {
					document: {
						activeElement: { classList?: { contains(name: string): boolean }; textContent?: string | null } | null;
					};
				}
			).document.activeElement;
			if (!active || !active.classList?.contains("bf-comment")) return "";
			return active.textContent ?? "";
		});
	}

	/** The old moved flag is a class assertion against a retired marker. */
	movedComments(): Locator {
		return this.notesColumn().locator(".bf-comment__moved");
	}

	orphans(): Locator {
		return this.notesColumn().getByRole("list", { name: "Notes on a section this plan no longer has" });
	}

	/** The orphan list's head is a plain paragraph under its named list. */
	orphanHead(): Locator {
		return this.orphans().locator("p").first();
	}

	orphanBody(): Locator {
		return this.orphans().locator(".bf-comment__body");
	}

	/** The column head row is a paragraph with no role; its class is the column contract. */
	notesTitle(): Locator {
		return this.notesColumn().locator(".review-notes__title");
	}

	noteAdd(): Locator {
		return this.notesColumn().getByRole("button", { name: "+ note" });
	}

	/** The alignment spacer is aria-hidden and has no role. */
	notePad(): Locator {
		return this.notesColumn().locator(".bf-notes__pad");
	}

	async notePadHeight(): Promise<number> {
		return this.page.evaluate(() => {
			const node = (
				globalThis as unknown as {
					document: { querySelector(selector: string): { style?: { height?: string } } | null };
				}
			).document.querySelector("#review-notes .bf-notes__pad");
			return Number.parseFloat(node?.style?.height || "0");
		});
	}

	/** The tether arm is aria-hidden decoration with no role. */
	noteTether(line: number): Locator {
		return this.noteThread(line).locator(".bf-note__tether");
	}

	/** Printed thread copies carry the print marker attribute and no role. */
	printedComments(): Locator {
		return this.plan().locator('[data-printed="1"] .bf-comment__body');
	}

	printedThreads(): Locator {
		return this.page.locator('[data-printed="1"]');
	}

	async columnHeadShape(): Promise<{
		aside: { left: number };
		head: { left: number; height: number };
		title: { left: number; height: number };
		card: { left: number };
		pad: number;
		count: string;
	}> {
		return this.page.evaluate(() => {
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): {
						getBoundingClientRect(): { left: number; height: number };
					};
					getElementById(id: string): { textContent: string | null } | null;
				};
				getComputedStyle(node: unknown): { paddingLeft: string };
			};
			const box = (selector: string): { left: number; height: number } => {
				const rect = scope.document.querySelector(selector).getBoundingClientRect();
				return { left: Math.round(rect.left), height: Math.round(rect.height) };
			};
			return {
				aside: box("#review-notes"),
				head: box("#review-notes .bf-aside__head"),
				title: box("#review-notes .review-notes__title"),
				card: box("#review-notes .bf-comment"),
				pad: Number.parseFloat(
					scope.getComputedStyle(scope.document.querySelector("#review-notes .review-notes__title")).paddingLeft,
				),
				count: scope.document.getElementById("notes-count")?.textContent ?? "",
			};
		});
	}

	// ---- composer, intent row and the open card ----

	/** The floating card has no ARIA role; the shipped class is its contract. */
	composer(): Locator {
		return this.page.locator(".bf-composer");
	}

	/** The layer is a positioning div with no role; its class is the card layer's contract. */
	layer(): Locator {
		return this.page.locator(".bf-layer");
	}

	layerComposer(): Locator {
		return this.layer().locator(".bf-composer");
	}

	/** The card's anchor attributes have no accessible role; the attrs name its placement contract. */
	anchoredLayerComposer(): Locator {
		return this.layer().locator(".bf-composer[data-line][data-flip]");
	}

	composerText(): Locator {
		return this.composer().getByRole("textbox");
	}

	composerPrimary(): Locator {
		return this.composer().getByRole("button", { name: /^Add / });
	}

	composerCancel(): Locator {
		return this.composer().getByRole("button", { name: "Cancel" });
	}

	/** The gloss paragraph has no role; the class is the intent row's contract. */
	composerGloss(): Locator {
		return this.composer().locator(".bf-intents__gloss");
	}

	/** The quote chip is a div with no role; the class is the composer's contract. */
	composerQuoteChip(): Locator {
		return this.composer().locator(".bf-quote-chip");
	}

	/** The pin sentence is a paragraph with no role; the class is the card's contract. */
	composerPin(): Locator {
		return this.composer().locator(".bf-composer__pin");
	}

	intents(): Locator {
		return this.composer().getByRole("radiogroup", { name: "What this note is" });
	}

	intent(value: string): Locator {
		const name = value === "note" ? "Note" : value === "ask" ? "Ask" : value;
		return this.intents().getByRole("radio", { name });
	}

	async intentValues(): Promise<string[]> {
		return this.intents()
			.getByRole("radio")
			.evaluateAll((nodes) =>
				nodes.map(
					(node) =>
						(node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-intent") ?? "",
				),
			);
	}

	/** The kind row inside an open card editor, drawn from the same row as the composer's. */
	editIntents(): Locator {
		return this.comments().getByRole("radiogroup", { name: "What this note is" });
	}

	async editIntentValues(): Promise<string[]> {
		return this.editIntents()
			.getByRole("radio")
			.evaluateAll((nodes) =>
				nodes.map(
					(node) =>
						(node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-intent") ?? "",
				),
			);
	}

	async checkedIntentValues(): Promise<string[]> {
		return this.intents()
			.getByRole("radio")
			.evaluateAll((nodes) =>
				nodes
					.filter(
						(node) =>
							(node as unknown as { getAttribute(name: string): string | null }).getAttribute("aria-checked") ===
							"true",
					)
					.map(
						(node) =>
							(node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-intent") ?? "",
					),
			);
	}

	async tabStopIntentValues(): Promise<string[]> {
		return this.intents()
			.getByRole("radio")
			.evaluateAll((nodes) =>
				nodes
					.filter(
						(node) =>
							(node as unknown as { getAttribute(name: string): string | null }).getAttribute("tabindex") === "0",
					)
					.map(
						(node) =>
							(node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-intent") ?? "",
					),
			);
	}

	async focusedIntent(): Promise<string> {
		return this.page.evaluate(
			() =>
				(
					globalThis as unknown as {
						document: { activeElement: { getAttribute(name: string): string | null } | null };
					}
				).document.activeElement?.getAttribute("data-intent") ?? "",
		);
	}

	async intentRowGeometry(): Promise<{ sameLine: boolean; glossBelow: boolean }> {
		return this.page.evaluate(() => {
			const doc = (
				globalThis as unknown as {
					document: {
						querySelector(selector: string): {
							querySelectorAll(selector: string): ArrayLike<{ getBoundingClientRect(): { top: number } }>;
							getBoundingClientRect(): { top: number };
						};
					};
				}
			).document;
			const row = doc.querySelector(".bf-composer .bf-intents__row");
			const pills = row.querySelectorAll(".bf-intent");
			const tops: number[] = [];
			for (let i = 0; i < pills.length; i += 1) {
				const pill = pills[i];
				if (pill !== undefined) tops.push(Math.round(pill.getBoundingClientRect().top));
			}
			const gloss = doc.querySelector(".bf-composer .bf-intents__gloss").getBoundingClientRect();
			return {
				sameLine: tops.every((top) => top === tops[0]),
				glossBelow: gloss.top > row.getBoundingClientRect().top,
			};
		});
	}

	/** The retired scope chip has no successor role; the class asserts it is gone. */
	scopes(): Locator {
		return this.page.locator(".bf-scope");
	}

	async layerComposerOffset(): Promise<string | null> {
		return this.layerComposer().getAttribute("data-offset");
	}

	async layerComposerLine(): Promise<number> {
		const line = await this.layerComposer().getAttribute("data-line");
		return Number(line);
	}

	async cardState(): Promise<CardState> {
		return this.page.evaluate(() => {
			const doc = (
				globalThis as unknown as {
					document: { querySelector(selector: string): unknown };
				}
			).document;
			const card = doc.querySelector(".bf-layer .bf-composer") as {
				getBoundingClientRect(): { top: number };
				getAttribute(name: string): string | null;
				querySelector(selector: string): { textContent: string | null } | null;
			};
			const block = doc.querySelector('#plan .bf-block[data-line="12"]') as {
				getBoundingClientRect(): { top: number };
			};
			const pane = doc.querySelector(".bf-layer") as { getBoundingClientRect(): { top: number } };
			const box = card.getBoundingClientRect();
			const line = card.querySelector(".bf-composer__pin");
			return {
				cardTop: Math.round(box.top),
				blockTop: Math.round(block.getBoundingClientRect().top),
				paneTop: Math.round(pane.getBoundingClientRect().top),
				pinned: card.getAttribute("data-pinned"),
				line: line ? (line.textContent ?? "") : "",
			};
		});
	}

	async openComposerAt(line: number): Promise<void> {
		await this.addControl(line).click();
		await this.composer().waitFor();
	}

	async clickAdd(line: number): Promise<void> {
		await this.addControl(line).click();
	}

	async clickIntent(value: string): Promise<void> {
		await this.intent(value).click();
	}

	async focusIntent(value: string): Promise<void> {
		await this.intent(value).focus();
	}

	async blockViewportTop(line: number): Promise<number> {
		return this.block(line).evaluate((node) => Math.round(node.getBoundingClientRect().top));
	}

	planComposer(): Locator {
		return this.plan().locator(".bf-composer");
	}

	offsetLayerComposer(): Locator {
		return this.layer().locator(".bf-composer[data-offset]");
	}

	async fillComposer(text: string): Promise<void> {
		await this.composerText().fill(text);
	}

	async composerTextValue(): Promise<string> {
		return this.composerText().inputValue();
	}

	async fillEdit(text: string): Promise<void> {
		await this.editTextarea().fill(text);
	}

	async editTextValue(): Promise<string> {
		return this.editTextarea().inputValue();
	}

	async writeNote(text: string): Promise<void> {
		await this.composerText().fill(text);
		await this.composerPrimary().click();
		await this.composer().waitFor({ state: "detached" });
	}

	async submitComposer(): Promise<void> {
		await this.composerPrimary().click();
	}

	async cancelComposer(): Promise<void> {
		await this.composerCancel().click();
	}

	async clickApprove(): Promise<void> {
		await this.approve().click();
	}

	async clickApproveConfirm(): Promise<void> {
		await this.approveConfirm().click();
	}

	async clickApproveCancel(): Promise<void> {
		await this.approveCancel().click();
	}

	async clickRefine(): Promise<void> {
		await this.refine().click();
	}

	async clickRefineCancel(): Promise<void> {
		await this.refineCancel().click();
	}

	async clickRefineSend(): Promise<void> {
		await this.refineSend().click();
	}

	async fillRefine(text: string): Promise<void> {
		await this.refineText().fill(text);
	}

	async refineTextValue(): Promise<string> {
		return this.refineText().inputValue();
	}

	async clickSave(): Promise<void> {
		await this.save().click();
	}

	async clickCancel(): Promise<void> {
		await this.cancel().click();
	}

	async clickConfirmCancel(): Promise<void> {
		await this.confirmCancel().click();
	}

	async clickConfirmAccept(): Promise<void> {
		await this.confirmAccept().click();
	}

	async clickConfirmBody(): Promise<void> {
		await this.confirmDialog().locator("#confirm-body").click();
	}

	async clickOutline(index: number): Promise<void> {
		await this.outlineLinks().nth(index).click();
	}

	async clickResolve(index = 0): Promise<void> {
		await this.resolveButton(index).click();
	}

	async clickEdit(index = 0): Promise<void> {
		await this.editButton(index).click();
	}

	async clickDelete(index = 0): Promise<void> {
		await this.deleteButton(index).click();
	}

	async clickSaveEdit(index = 0): Promise<void> {
		await this.saveEditButton(index).click();
	}

	async clickCancelEdit(index = 0): Promise<void> {
		await this.cancelEditButton(index).click();
	}

	async clickKeysOpen(): Promise<void> {
		await this.keysButton().click();
	}

	async clickKeysClose(): Promise<void> {
		await this.keysClose().click();
	}

	async toggleShortcuts(on: boolean): Promise<void> {
		if (on) await this.shortcutsToggle().check();
		else await this.shortcutsToggle().uncheck();
	}

	async clickMore(): Promise<void> {
		await this.moreToggle().click();
	}

	async clickNoteAdd(): Promise<void> {
		await this.noteAdd().click();
	}

	async clickView(value: string): Promise<void> {
		await this.viewChoice(value).click();
	}

	async fillComposerEdit(index: number, text: string): Promise<void> {
		await this.commentCard(index).getByRole("textbox", { name: "Edit note" }).fill(text);
	}

	async hoverBlocksFirst(): Promise<void> {
		await this.blocks().first().hover();
	}

	// ---- the narrow band, folds and header geometry ----

	/** The fold is a details element with no explicit role; its id is the page's contract. */
	sectionsFold(): Locator {
		return this.page.locator("#review-sections");
	}

	/** The summary is a native disclosure with no stable role locator; the fold owns it. */
	foldSummary(): Locator {
		return this.sectionsFold().locator(":scope > summary");
	}

	async toggleFold(): Promise<void> {
		await this.foldSummary().click();
	}

	async toggleFoldAndWait(): Promise<void> {
		const toggled = this.sectionsFold().evaluate(
			(node) =>
				new Promise<void>((resolve) => {
					(
						node as unknown as {
							addEventListener(type: string, listener: () => void, options: { once: boolean }): void;
						}
					).addEventListener("toggle", () => resolve(), { once: true });
				}),
		);
		await this.foldSummary().click();
		await toggled;
	}

	async foldOpen(): Promise<boolean> {
		return this.sectionsFold().evaluate((node) => (node as unknown as { open: boolean }).open);
	}

	async scrollSidebarToEnd(): Promise<void> {
		await this.page.evaluate(() => {
			const sidebar = (
				globalThis as unknown as { document: { querySelector(selector: string): unknown } }
			).document.querySelector(".bf-app__sidebar") as { scrollTop: number; scrollHeight: number };
			sidebar.scrollTop = sidebar.scrollHeight;
		});
	}

	async bandShape(): Promise<BandShape> {
		return this.page.evaluate(() => {
			const scope = globalThis as unknown as {
				document: {
					getElementById(id: string): unknown;
					querySelector(selector: string): unknown;
					querySelectorAll(selector: string): Iterable<unknown>;
				};
				getComputedStyle(node: unknown): { display: string; paddingLeft: string };
			};
			const doc = scope.document;
			const styled = scope.getComputedStyle;
			const box = (node: unknown): { top: number; bottom: number; height: number } => {
				const rect = (
					node as { getBoundingClientRect(): { top: number; bottom: number; height: number } }
				).getBoundingClientRect();
				return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
			};
			const text = (id: string): string =>
				((doc.getElementById(id) as { textContent: string | null } | null)?.textContent ?? "").trim();
			const sections = doc.getElementById("review-sections") as { open: boolean };
			const summary = doc.querySelector(".bf-app__sidebar .bf-panel__summary");
			const head = doc.querySelector(".review-panel--head") as { checkVisibility(): boolean };
			const sidebar = doc.querySelector(".bf-app__sidebar") as { scrollHeight: number; clientHeight: number };
			const links = [...doc.querySelectorAll("#outline-list a")] as unknown as {
				getBoundingClientRect(): { top: number; height: number };
			}[];
			return {
				sectionsOpen: sections.open,
				planTop: box(doc.getElementById("plan")).top,
				docTop: box(doc.querySelector("#plan .bf-block")).top,
				bandHeight: box(sidebar).height,
				headerBottom: box(doc.querySelector(".bf-app__head")).bottom,
				summaryTop: box(summary).top,
				summaryHeight: box(summary).height,
				headVisible: head.checkVisibility(),
				chips: { view: text("band-view"), steps: text("band-steps"), comments: text("band-comments") },
				linkTops: links.map((link) => Math.round(link.getBoundingClientRect().top)),
				linkHeights: links.map((link) => Math.round(link.getBoundingClientRect().height)),
				linkPads: links.map((link) => styled(link).paddingLeft),
				listDisplay: styled(doc.getElementById("outline-list")).display,
				bandScrolls: Math.round(sidebar.scrollHeight - sidebar.clientHeight),
			};
		});
	}

	async stripShape(): Promise<{ tops: number[]; width: number }> {
		return this.page.evaluate(() => {
			const doc = (
				globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): ArrayLike<{ getBoundingClientRect(): { top: number } }>;
						getElementById(id: string): { getBoundingClientRect(): { width: number } };
					};
				}
			).document;
			const items = Array.from(doc.querySelectorAll("#review-view .bf-tabs__item"));
			return {
				tops: items.map((node) => Math.round(node.getBoundingClientRect().top)),
				width: Math.round(doc.getElementById("review-view").getBoundingClientRect().width),
			};
		});
	}

	async bandReachabilityShut(): Promise<{ hit: string; asideTop: number; summaryBottom: number }> {
		return this.page.evaluate(`(function () {
			var chip = document.getElementById("band-view");
			var rect = chip.getBoundingClientRect();
			var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			var aside = document.getElementById("review-notes").getBoundingClientRect();
			var summary = document.querySelector("#review-sections > summary").getBoundingClientRect();
			return { hit: hit.id, asideTop: Math.round(aside.top), summaryBottom: Math.round(summary.bottom) };
		})()`) as Promise<{ hit: string; asideTop: number; summaryBottom: number }>;
	}

	async bandReachabilityOpen(): Promise<{ hit: string | null; drawer: string }> {
		return this.page.evaluate(`(function () {
			var item = document.querySelector('#review-view [data-value="comments"]');
			var rect = item.getBoundingClientRect();
			var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return { hit: hit.getAttribute("data-value"), drawer: getComputedStyle(document.getElementById("review-notes")).display };
		})()`) as Promise<{ hit: string | null; drawer: string }>;
	}

	async hitAtCancel(): Promise<string> {
		return this.page.evaluate(() => {
			const doc = (
				globalThis as unknown as {
					document: {
						getElementById(id: string): {
							getBoundingClientRect(): { left: number; top: number; width: number; height: number };
						};
						elementFromPoint(x: number, y: number): { id: string; className: string } | null;
					};
				}
			).document;
			const rect = doc.getElementById("cancel").getBoundingClientRect();
			const node = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
			return node === null ? "" : node.id || node.className;
		});
	}

	async skinShape(): Promise<SkinShape> {
		return this.page.evaluate(() => {
			const { document: doc } = globalThis as unknown as {
				document: {
					getElementById(id: string): DomNode | null;
					querySelector(selector: string): DomNode | null;
				};
			};
			interface DomRect {
				top: number;
				bottom: number;
				height: number;
			}
			interface DomNode {
				open: boolean;
				getBoundingClientRect(): DomRect;
				contains(other: DomNode | null): boolean;
			}
			const present = (node: DomNode | null): DomNode => {
				if (node === null) throw new Error("the page drew no node to measure");
				return node;
			};
			const box = (node: DomNode): DomRect => {
				const rect = node.getBoundingClientRect();
				return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
			};
			const sections = doc.getElementById("review-sections");
			const view = doc.getElementById("review-view");
			const note = doc.getElementById("review-note");
			const close = doc.getElementById("cancel");
			const row = doc.querySelector(".bf-app__actions");
			const top = (node: DomNode | null): number => box(present(node)).top;
			const heightOf = (node: DomNode | null): number => box(present(node)).height;
			return {
				sectionsOpen: sections ? sections.open : false,
				moreOpen: doc.getElementById("review-more")?.open ?? false,
				planTop: top(doc.getElementById("plan")),
				viewTop: view ? top(view) : -1,
				viewInSection: view ? present(sections).contains(view) : true,
				noteInSection: note ? present(sections).contains(note) : true,
				closeTop: close ? top(close) : -1,
				closeVisible: close ? heightOf(close) > 0 : false,
				rowTop: top(row),
				rowBottom: box(present(row)).bottom,
			};
		});
	}

	// ---- pointer, touch and scroll measurements ----

	async fingerTargets(): Promise<FingerShape> {
		return this.page.evaluate(`(function () {
			function box(selector) { var n = document.querySelector(selector); if (!n) return { w: 0, h: 0 }; var r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }
			var add = box(".bf-block__add");
			var node = document.querySelector(".bf-block__add");
			var up = false;
			if (node) { var r = node.getBoundingClientRect(); var at = document.elementFromPoint(r.left - 8, r.top + r.height / 2); up = !!(at && at.closest && at.closest(".bf-block__add")); }
			return { add: { h: add.h, up: up }, actions: box(".bf-comment__actions .bf-btn").h, note: box("#note-add").h, more: box("#review-more > summary").h, switchItem: box("#review-view .bf-tabs__item").h, help: box("#keys-open"), theme: box(".bf-app__chrome .bf-btn") };
		})()`) as Promise<FingerShape>;
	}

	/** The column's scroll box has no accessible role; the class is the column's contract. */
	columnList(): Locator {
		return this.notesColumn().locator(".bf-aside__list");
	}

	async columnState(): Promise<ColumnState> {
		return this.page.evaluate(`(function () {
		var plan = document.getElementById("plan");
		var list = document.querySelector("#review-notes .bf-aside__list");
		var threads = [].map.call(document.querySelectorAll("#review-notes .bf-comments[data-line]"), function (box) {
			var line = box.getAttribute("data-line");
			var block = document.querySelector('#plan .bf-block[data-line="' + line + '"]');
			var pad = box.previousElementSibling;
			return {
				line: Number(line),
				cardTop: Math.round(box.getBoundingClientRect().top),
				blockTop: block ? Math.round(block.getBoundingClientRect().top) : -1,
				pad: pad ? Math.round(pad.getBoundingClientRect().height) : 0
			};
		});
		return {
			planScroll: Math.round(plan.scrollTop),
			columnScroll: Math.round(list.scrollTop),
			overflow: getComputedStyle(list).overflowY,
			threads: threads
		};
	})()`) as Promise<ColumnState>;
	}

	async filteredState(): Promise<FilterState> {
		return this.page.evaluate(`(function () {
		var plan = document.getElementById("plan");
		var list = document.querySelector("#review-notes .bf-aside__list");
		return {
			planScroll: Math.round(plan.scrollTop),
			columnScroll: Math.round(list.scrollTop),
			threads: [].map.call(document.querySelectorAll("#review-notes .bf-comments[data-line]"), function (box) {
				var block = document.querySelector('#plan .bf-block[data-line="' + box.getAttribute("data-line") + '"]');
				var pad = box.previousElementSibling;
				return {
					line: Number(box.getAttribute("data-line")),
					hidden: box.hidden,
					cardTop: Math.round(box.getBoundingClientRect().top),
					blockTop: block ? Math.round(block.getBoundingClientRect().top) : -1,
					pad: pad ? Math.round(pad.getBoundingClientRect().height) : 0
				};
			})
		};
	})()`) as Promise<FilterState>;
	}

	async readScrolls(): Promise<{ planScroll: number; columnScroll: number }> {
		return this.page.evaluate(`(function () {
		var plan = document.getElementById("plan");
		var list = document.querySelector("#review-notes .bf-aside__list");
		return { planScroll: Math.round(plan.scrollTop), columnScroll: Math.round(list.scrollTop) };
	})()`) as Promise<{ planScroll: number; columnScroll: number }>;
	}

	async columnMaxScroll(): Promise<number> {
		return this.columnList().evaluate((node) => {
			const box = node as unknown as { scrollHeight: number; clientHeight: number };
			return Math.max(0, Math.round(box.scrollHeight - box.clientHeight));
		});
	}

	async setColumnAndPlanScroll(columnTop: number, planTop: number): Promise<void> {
		await this.page.evaluate(
			({ columnTop: column, planTop: plan }) => {
				const doc = (
					globalThis as unknown as {
						document: {
							getElementById(id: string): { scrollTop: number };
							querySelector(selector: string): { scrollTop: number };
						};
					}
				).document;
				doc.querySelector("#review-notes .bf-aside__list").scrollTop = column;
				doc.getElementById("plan").scrollTop = plan;
			},
			{ columnTop, planTop },
		);
	}

	async pointAtColumn(): Promise<void> {
		const box = await this.columnList().boundingBox();
		if (box === null) throw new Error("the notes column is not drawn");
		await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	}

	async wheelOverColumn(dy: number): Promise<void> {
		await this.pointAtColumn();
		await this.page.mouse.wheel(0, dy);
	}

	async wheelEventOverColumn(deltaY: number, deltaMode: number): Promise<{ prevented: boolean; planScroll: number }> {
		return this.page.evaluate(
			({ dy, mode }) => {
				const doc = globalThis as unknown as {
					document: {
						getElementById(id: string): { scrollTop: number };
						querySelector(selector: string): { dispatchEvent(event: unknown): boolean };
					};
					WheelEvent: new (
						type: string,
						init: { deltaY: number; deltaMode: number; bubbles: boolean; cancelable: boolean },
					) => {
						defaultPrevented: boolean;
					};
				};
				const plan = doc.document.getElementById("plan");
				const list = doc.document.querySelector("#review-notes .bf-aside__list");
				const event = new doc.WheelEvent("wheel", { deltaY: dy, deltaMode: mode, bubbles: true, cancelable: true });
				list.dispatchEvent(event);
				return { prevented: event.defaultPrevented, planScroll: Math.round(plan.scrollTop) };
			},
			{ dy: deltaY, mode: deltaMode },
		);
	}

	// ---- code panels and diff halves ----

	/** Code panels are drawn inside rendered blocks with no ARIA role; their order names them. */
	panel(at: number): Promise<{ scrollWidth: number; clientWidth: number; textContent: string | null }> {
		return this.page.evaluate((index) => {
			const nodes = (
				globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): ArrayLike<{
							scrollWidth: number;
							clientWidth: number;
							textContent: string | null;
						}>;
					};
				}
			).document.querySelectorAll("#plan .bf-block pre");
			const node = Array.from(nodes)[index];
			if (node === undefined) throw new Error(`the page drew no code panel at ${index}`);
			return { scrollWidth: node.scrollWidth, clientWidth: node.clientWidth, textContent: node.textContent };
		}, at);
	}

	async panelOutgrows(at: number): Promise<boolean> {
		return this.page.evaluate((index) => {
			const nodes = (
				globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): ArrayLike<{ scrollWidth: number; clientWidth: number }>;
					};
				}
			).document.querySelectorAll("#plan .bf-block pre");
			const node = Array.from(nodes)[index];
			if (node === undefined) return false;
			return node.scrollWidth > node.clientWidth;
		}, at);
	}

	async viewportWidth(): Promise<number> {
		return this.page.viewportSize()?.width ?? 0;
	}

	async codeRows(): Promise<Array<{ rows: number; text: string }>> {
		return this.page.evaluate(() => {
			const doc = (
				globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): ArrayLike<{ textContent: string | null }>;
						createRange(): { selectNodeContents(node: unknown): void; getClientRects(): ArrayLike<unknown> };
					};
				}
			).document;
			return Array.from(doc.querySelectorAll("#plan .bf-block pre code"))
				.slice(0, 2)
				.map((node) => {
					const range = doc.createRange();
					range.selectNodeContents(node);
					return { rows: Array.from(range.getClientRects()).length, text: node.textContent ?? "" };
				});
		});
	}

	/** The old half is a plain div with no role; the class is the diff's contract. */
	oldHalf(): Locator {
		return this.page.locator(".bf-diff--old").first();
	}

	async oldHalfState(): Promise<Halves> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: {
					querySelectorAll(selector: string): ArrayLike<HalfNode>;
				};
				getComputedStyle(node: HalfNode): { textDecorationLine: string };
			};
			interface HalfNode {
				hidden: boolean;
				textContent: string | null;
				querySelector(selector: string): HalfNode | null;
				firstElementChild: HalfNode | null;
			}
			const nodes = doc.document.querySelectorAll(".bf-diff--old");
			let shown = 0;
			let struck = false;
			let text = "";
			for (let index = 0; index < nodes.length; index += 1) {
				const node = nodes[index];
				if (node === undefined) continue;
				if (!node.hidden) shown += 1;
				const body = node.querySelector(".bf-diff__body");
				if (body !== null) {
					text += body.textContent ?? "";
					const ink = body.firstElementChild ?? body;
					if (doc.getComputedStyle(ink).textDecorationLine.includes("line-through")) struck = true;
				}
			}
			return { drawn: nodes.length, shown, struck, text };
		});
	}

	/** The changed mark is a data attribute on a block with no distinguishing role. */
	changedBlocks(): Locator {
		return this.page.locator('.bf-block[data-changed="1"]');
	}
}

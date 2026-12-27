/**
 * The shipped board page: its locators and actions, and no assertions.
 *
 * Tests read these locators with Playwright's web-first expectations; the page object owns the
 * shipped ids and classes the page exposes as its contract, and reaches for roles and labels
 * first wherever the markup gives them one.
 */

import type { Locator, Page } from "@playwright/test";
import type { Lane } from "@gavin-hu/pi-bytefly-team/extensions/team/board/lane.ts";
import { LANE_WORDS } from "@gavin-hu/pi-bytefly-team/extensions/team/card/tone.ts";

export type BoardView = "works" | "mails";

/** The card record's fact cells and labels, by the shipped id suffix. */
export type CardDialogField =
	| "id"
	| "kind"
	| "owner"
	| "priority"
	| "state"
	| "state-label"
	| "since"
	| "reason"
	| "sign"
	| "where"
	| "goal"
	| "goal-label"
	| "acceptance"
	| "acceptance-label"
	| "scope-out"
	| "scope-out-label"
	| "verify"
	| "verify-label"
	| "authority"
	| "authority-label"
	| "deps"
	| "deps-label"
	| "tests"
	| "tests-label"
	| "contract-paths"
	| "contract-paths-label"
	| "plan"
	| "plan-label"
	| "paths"
	| "paths-label"
	| "depends"
	| "depends-label"
	| "dependents"
	| "dependents-label"
	| "updated"
	| "updated-label"
	| "reviewed"
	| "reviewed-label"
	| "landed"
	| "landed-label"
	| "lane";

/** The card dialog's sections, named by their visible headings. */
export type CardDialogSection = "contract" | "start" | "links" | "record" | "notes";

/** A node's box in CSS pixels, read by the board's geometry cases. */
export interface BoardBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** One box in the dialog-head measurement. */
export interface HeadBox {
	clientWidth: number;
	scrollWidth: number;
	left: number;
	right: number;
}

/** The title's box and the panel's corner, read in the page. */
export interface DialogHeadBoxes {
	title: HeadBox;
	close: HeadBox;
	panel: HeadBox;
	head: HeadBox;
	content: number;
}

/** What the lane-head case measures, and the pane's own scroll. */
export interface LaneScrollReading {
	paneTop: number;
	scrolled: number;
	scrollable: number;
	lanes: Array<{ lane: string; height: number; headTop: number; listOverflow: number }>;
	headFill: string;
}

/** One span a lane head draws, with its hidden state. */
export interface LaneClause {
	text: string;
	hidden: boolean;
}

/** One lane's head facts after a round injection. */
export interface RoundLaneReading {
	key: string;
	split: LaneClause | null;
	sweep: LaneClause | null;
	label: string;
}

/** The injected round's group counts and the lane heads it drew. */
export interface InjectedRoundReading {
	hasUnassigned: boolean;
	ready: number;
	shelved: number;
	archivable: number;
	lanes: RoundLaneReading[];
}

/** One face as a reader sees it: its box, and whether the content it holds fits inside it. */
export interface CardFace {
	height: number;
	scroll: number;
	client: number;
}

/** One card's state row, as the face suites read it. */
export interface ReasonFace {
	height: number;
	prose: string;
	hover: string;
	innerWidth: number;
	scroll: number;
	client: number;
	tone: string;
}

/** One hint chip as the page drew it: the path, the tone, the hover, and the sentence beside it. */
export interface DrawnHint {
	text: string;
	className: string;
	title: string;
	note: string;
}

/** One card's ring as the face suite reads it. */
export interface CardRing {
	lane: string | null;
	working: string | null;
	spin: boolean;
	on: boolean;
	text: string;
}

/** A card row's title and rank type sizes, and how far its content overflows. */
export interface RowTypography {
	title: { size: number; weight: number } | null;
	rank: { size: number; weight: number } | null;
	overflow: number;
}

/** The lane and note ages a card's meta line carries. */
export interface CardMetaFacts {
	at: number;
	wording: string;
	notes: string;
	noteWording: string;
}

/** One card row's computed ring and paper, read for the ring case. */
export interface RingStyle {
	background: string;
	outline: string;
	outlineColor: string;
	outlineStyle: string;
	offset: string;
}

/** One lane head's box, typography and rule facts. */
export interface LaneHeadFact {
	height: number;
	font: string;
	color: string;
	countColor: string;
	gap: string;
	padding: string;
	ruleWidth: string;
	mark: string;
	markWidth: number;
}

export class BoardPage {
	constructor(readonly page: Page) {}

	async goto(url: string): Promise<void> {
		await this.page.goto(url, { waitUntil: "domcontentloaded" });
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	async setViewport(width: number, height: number): Promise<void> {
		await this.page.setViewportSize({ width, height });
	}

	async documentTitle(): Promise<string> {
		return this.page.title();
	}

	/** Whether a global name exists in the page's realm. */
	async globalDefined(name: string): Promise<boolean> {
		return this.page.evaluate(
			(key) => typeof (globalThis as unknown as Record<string, unknown>)[key] !== "undefined",
			name,
		);
	}

	/** Set a document marker and read it back, proving a later read came from the same document. */
	async markDocument(name: string): Promise<boolean> {
		return this.page.evaluate((key) => {
			const view = globalThis as unknown as Record<string, unknown>;
			view[key] = true;
			return view[key] === true;
		}, name);
	}

	async documentMarked(name: string): Promise<boolean> {
		return this.page.evaluate((key) => (globalThis as unknown as Record<string, unknown>)[key] === true, name);
	}

	/** Whatever currently has focus, for the focus assertions a dialog or tab strip makes. */
	focused(): Locator {
		// The focus pseudo-selector has no role hook; it is the DOM's own definition of focus.
		return this.page.locator(":focus");
	}

	currentUrl(): string {
		return this.page.url();
	}

	urlParam(name: string): string | null {
		return new URL(this.page.url()).searchParams.get(name);
	}

	async reload(): Promise<void> {
		await this.page.reload({ waitUntil: "load" });
	}

	async addStyle(content: string): Promise<void> {
		await this.page.addStyleTag({ content });
	}

	async clockFastForward(ms: number): Promise<void> {
		await this.page.clock.fastForward(ms);
	}

	/** The board's scrolling content area; the page's one main landmark. */
	mainPane(): Locator {
		return this.page.getByRole("main");
	}

	/** The toolbar's control row; a layout strip with no role or name, so its shipped class is the hook. */
	toolbar(): Locator {
		return this.page.locator(".board-bar");
	}

	/** One group of controls in the toolbar row; the wrapper has no role of its own. */
	toolbarGroup(): Locator {
		return this.toolbar().locator(".bf-app__group");
	}

	/** The view tab strip, named by its group label. */
	viewStrip(): Locator {
		return this.page.getByRole("tablist", { name: "View", exact: true });
	}

	themeToggle(): Locator {
		return this.page.getByRole("button", { name: "Toggle light and dark theme", exact: true });
	}

	async boxOf(locator: Locator): Promise<BoardBox> {
		return locator.evaluate((node) => {
			const rect = (
				node as unknown as {
					getBoundingClientRect(): BoardBox;
				}
			).getBoundingClientRect();
			return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
		});
	}

	/** The title's box and the dialog panel's corner, read for the head's wide and narrow cases. */
	async dialogHeadBoxes(): Promise<DialogHeadBoxes> {
		return this.page.evaluate(() => {
			interface Measured {
				clientWidth: number;
				scrollWidth: number;
				getBoundingClientRect(): { left: number; right: number };
			}
			const doc = globalThis as unknown as {
				document: { querySelector(selector: string): Measured | null };
				getComputedStyle(node: Measured): { paddingLeft: string; paddingRight: string };
			};
			const nodeOf = (selector: string): Measured => {
				const node = doc.document.querySelector(selector);
				if (node === null) throw new Error(`no ${selector} to measure`);
				return node;
			};
			const box = (selector: string): HeadBox => {
				const node = nodeOf(selector);
				const rect = node.getBoundingClientRect();
				return {
					clientWidth: node.clientWidth,
					scrollWidth: node.scrollWidth,
					left: rect.left,
					right: rect.right,
				};
			};
			const head = nodeOf(".board-dialog__head");
			const style = doc.getComputedStyle(head);
			return {
				title: box("#card-dialog-title"),
				close: box("#card-dialog-close"),
				panel: box(".board-dialog__panel"),
				head: box(".board-dialog__head"),
				content: head.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
			};
		});
	}

	/** Open the quick open with its slash shortcut, type a query, and close it keeping the query. */
	async typeFilter(text: string): Promise<void> {
		const open = await this.page.evaluate(() => {
			const board = (globalThis as unknown as { bfBoard?: { paletteOpen?: () => boolean } }).bfBoard;
			return board?.paletteOpen?.() ?? false;
		});
		if (!open) await this.quickOpen().click();
		await this.filterInput().fill(text);
		await this.press("Escape");
	}

	/** Raise the focused control's document marker, for a frame that keeps or rebuilds the node. */
	async markFocused(): Promise<void> {
		await this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { activeElement: { __held?: boolean } | null };
			};
			if (doc.document.activeElement !== null) doc.document.activeElement.__held = true;
		});
	}

	async focusedStillHeld(): Promise<boolean> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { activeElement: { __held?: boolean } | null };
			};
			return doc.document.activeElement?.__held === true;
		});
	}

	async focusedDataValue(): Promise<string | null> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { activeElement: { getAttribute(name: string): string | null } | null };
			};
			return doc.document.activeElement?.getAttribute("data-value") ?? null;
		});
	}

	async focusedId(): Promise<string> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { activeElement: { getAttribute(name: string): string | null } | null };
			};
			return doc.document.activeElement?.getAttribute("id") ?? "";
		});
	}

	// ---- lanes and cards -------------------------------------------------------

	/** One lane's list of rows. The ordered list has no accessible name; its shipped id is the hook. */
	lane(lane: Lane): Locator {
		return this.page.locator(`#lane-${lane}`);
	}

	/** One lane's whole section. A lane section has no role or accessible name of its own. */
	laneSection(lane: Lane): Locator {
		return this.page.locator(`.board-lane[data-lane="${lane}"]`);
	}

	/** A lane's head toggle; its accessible name carries the lane count and fold state, so the shipped id names it. */
	laneHead(lane: Lane): Locator {
		return this.page.locator(`#lane-head-${lane}`);
	}

	/** A lane's heading, whose aria-label speaks its count in words. */
	laneHeading(lane: Lane): Locator {
		return this.laneSection(lane).getByRole("heading", { level: 2 });
	}

	/** A lane's count pill. The count is plain text inside the head, with no role of its own. */
	laneCount(lane: Lane): Locator {
		return this.laneSection(lane).locator(".bf-lane__count");
	}

	/** The card rows of one lane: direct list children, so nested path lists cannot match. */
	rows(lane: Lane): Locator {
		return this.lane(lane).locator(":scope > li");
	}

	/** The title buttons of one lane's rows, in drawn order. */
	rowTitles(lane: Lane): Locator {
		return this.rows(lane).getByRole("button");
	}

	/** A card's title button anywhere in the works lanes, found by its user-facing name. */
	cardTitle(title: string): Locator {
		return this.lanes().getByRole("button", { name: title, exact: true });
	}

	/** The works lanes container. The container has no role or accessible name; its shipped id names it. */
	lanes(): Locator {
		return this.page.locator("#board-lanes");
	}

	/** One card's title inside a named lane. */
	cardInLane(lane: Lane, title: string): Locator {
		return this.lane(lane).getByRole("button", { name: title, exact: true });
	}

	/** The row element holding a named card. */
	cardRow(title: string): Locator {
		return this.lanes()
			.locator("li")
			.filter({ has: this.page.getByRole("button", { name: title, exact: true }) });
	}

	/** One card's row by the card id the page keys it with; a row has no accessible name. */
	cardRowById(id: string): Locator {
		return this.page.locator(`#board-lanes .bf-row[data-card="${id}"]`);
	}

	/** One card's title button by id. */
	cardTitleById(id: string): Locator {
		return this.cardRowById(id).getByRole("button");
	}

	/** One card's paths list (a list role inside the row). */
	cardPathList(title: string): Locator {
		return this.cardRow(title).getByRole("list");
	}

	/** One card's paths list by id. */
	cardPathListById(id: string): Locator {
		return this.cardRowById(id).getByRole("list");
	}

	/** The +N marker past the shown hints; it is aria-hidden, so it carries no accessible role. */
	cardMoreChipById(id: string): Locator {
		return this.cardPathListById(id).locator('.bf-tag[aria-hidden="true"]');
	}

	/** The visually hidden hint items behind the +N chip; they have no rendered role. */
	cardHiddenHintsById(id: string): Locator {
		return this.cardPathListById(id).locator("li.sr-only");
	}

	/** A card's kind label, priority word and holder: inline text with no ARIA role of its own. */
	cardKind(title: string): Locator {
		return this.cardRow(title).locator(".bf-row__kind");
	}

	cardPriority(title: string): Locator {
		return this.cardRow(title).locator(".board-row__priority");
	}

	cardOwner(title: string): Locator {
		return this.cardRow(title).locator(".board-row__owner");
	}

	/** A card's reason line: the row's state sentence, with no role of its own. */
	cardReasonById(id: string): Locator {
		return this.cardRowById(id).locator(".bf-row__reason");
	}

	/** A card's notes chip: a count and optional last-note stamp with no role of its own. */
	cardNotesChipById(id: string): Locator {
		return this.cardRowById(id).locator(".board-row__notes");
	}

	/** The last-note stamp inside a card's notes chip, keyed by the shipped data-at hook. */
	cardNotesStampById(id: string): Locator {
		return this.cardNotesChipById(id).locator("[data-at]");
	}

	/** A card's meta stamp (the lane or updated age), keyed by the shipped data-at hook. */
	cardMetaStampById(id: string): Locator {
		return this.cardRowById(id).locator(".bf-row__meta [data-at]").first();
	}

	async cardMetaAgeText(id: string): Promise<string> {
		return (await this.cardMetaStampById(id).textContent()) ?? "";
	}

	async cardNotesText(id: string): Promise<string> {
		return (await this.cardNotesChipById(id).textContent()) ?? "";
	}

	/** The first card age stamp drawn in a lane. */
	firstAgeIn(lane: Lane): Locator {
		return this.rows(lane).first().locator(".bf-row__meta [data-at]").first();
	}

	/** The id of the first card row in a lane, for the cases that search for a card by face. */
	async firstCardIdIn(lane: Lane): Promise<string> {
		return (await this.rows(lane).first().getAttribute("data-card")) ?? "";
	}

	async titlesIn(lane: Lane): Promise<string[]> {
		return this.rowTitles(lane).allTextContents();
	}

	async openCard(title: string): Promise<void> {
		await this.cardTitle(title).click();
	}

	async openCardById(id: string): Promise<void> {
		await this.cardTitleById(id).click();
	}

	async openFirstCardIn(lane: Lane): Promise<void> {
		await this.rows(lane).first().getByRole("button").click();
	}

	async focusCardTitleById(id: string): Promise<void> {
		await this.cardTitleById(id).focus();
	}

	async closeCard(): Promise<void> {
		await this.dialogClose().click();
	}

	async toggleLane(lane: Lane): Promise<void> {
		await this.laneHead(lane).click();
	}

	/** Click a card's meta line, which is inside the card and not its title. */
	async clickCardMeta(id: string): Promise<void> {
		await this.cardRowById(id).locator(".bf-row__meta").click();
	}

	/** Select text across the execute card's meta line, ending in a click that must not open the card. */
	async dragAcrossMetaLine(): Promise<void> {
		const line = this.rows("execute").first().locator(".bf-row__meta");
		const box = await line.boundingBox();
		if (box === undefined || box === null) throw new Error("the meta line has no box to drag across");
		await this.page.mouse.move(box.x + 2, box.y + box.height / 2);
		await this.page.mouse.down();
		await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
		await this.page.mouse.up();
	}

	/** The pens a lane waits on; a plain span with no role of its own. */
	laneSigns(lane: Lane): Locator {
		return this.laneSection(lane).locator(".board-lane__signs");
	}

	/** The pool's ready/shelved split; a plain span with no role of its own. */
	laneSplit(lane: Lane): Locator {
		return this.laneSection(lane).locator(".board-lane__split");
	}

	/** What a sweep can take from the lane; a plain span with no role of its own. */
	laneSweep(lane: Lane): Locator {
		return this.laneSection(lane).locator(".board-lane__sweep");
	}

	/** The lane's judgement line; a paragraph with no role of its own. */
	laneFoot(lane: Lane): Locator {
		return this.laneSection(lane).locator(".board-lane__foot");
	}

	/** The number inside a lane's foot; a plain span with no role of its own. */
	laneFootCount(lane: Lane): Locator {
		return this.laneFoot(lane).locator(".board-lane__foot-count");
	}

	/** The lane head's glyph; aria-hidden, so it carries no accessible role. */
	laneMark(lane: Lane): Locator {
		return this.laneSection(lane).locator(".bf-lane__dot");
	}

	/** Healthy lanes' hidden foot paragraphs; hidden is the state hook and the element has no role. */
	hiddenLaneFeet(): Locator {
		return this.page.locator(".board-lane__foot[hidden]");
	}

	/** The ink of the lane foot's count beside the sentence it sits in. */
	async footColours(): Promise<{ count: string; foot: string } | null> {
		return this.page.evaluate(() => {
			interface Styled {
				getAttribute(name: string): string | null;
			}
			const dom = globalThis as unknown as {
				document: { querySelector(selector: string): Styled | null };
				getComputedStyle(node: unknown): { color: string };
			};
			const count = dom.document.querySelector(".board-lane__foot .board-lane__foot-count");
			const foot = dom.document.querySelector(".board-lane__foot:not([hidden])");
			if (count === null || foot === null) return null;
			return { count: dom.getComputedStyle(count).color, foot: dom.getComputedStyle(foot).color };
		});
	}

	/** The x the execute foot's words start at, against the card body's edge. */
	async footEdge(): Promise<{ foot: number; card: number } | null> {
		return this.page.evaluate(() => {
			interface Boxed {
				querySelector(selector: string): Boxed | null;
				getBoundingClientRect(): { left: number };
			}
			const dom = globalThis as unknown as {
				document: { querySelector(selector: string): Boxed | null };
				getComputedStyle(node: unknown): { paddingLeft: string };
			};
			const lane = dom.document.querySelector('.bf-lane.board-lane[data-lane="execute"]');
			const foot = lane?.querySelector(".board-lane__foot") ?? null;
			const body = lane?.querySelector(".board-row__body") ?? null;
			if (foot === null || body === null) return null;
			return {
				foot: Math.round(foot.getBoundingClientRect().left + Number.parseFloat(dom.getComputedStyle(foot).paddingLeft)),
				card: Math.round(body.getBoundingClientRect().left),
			};
		});
	}

	/** The board as the page draws it, after scrolling the pane to a fraction of its end. */
	async laneScrollGeometry(fraction: number): Promise<LaneScrollReading> {
		return this.page.evaluate((part) => {
			interface Boxed {
				querySelector(selector: string): Boxed | null;
				getAttribute(name: string): string | null;
				getBoundingClientRect(): { top: number; height: number };
				scrollTop: number;
				scrollHeight: number;
				clientHeight: number;
			}
			const dom = globalThis as unknown as {
				document: {
					querySelector(selector: string): Boxed | null;
					querySelectorAll(selector: string): ArrayLike<Boxed>;
				};
				getComputedStyle(node: Boxed): { backgroundColor: string; overflowY: string };
			};
			const pane = dom.document.querySelector(".bf-app__main");
			if (pane === null) throw new Error("no pane");
			pane.scrollTop = Math.round((pane.scrollHeight - pane.clientHeight) * part);
			const lanes = Array.from(dom.document.querySelectorAll(".bf-lane.board-lane"), (lane) => {
				const head = lane.querySelector(".bf-lane__head");
				const list = lane.querySelector(".bf-lane__list");
				return {
					lane: lane.getAttribute("data-lane") ?? "",
					height: Math.round(lane.getBoundingClientRect().height),
					headTop: Math.round((head?.getBoundingClientRect().top ?? 0) * 100) / 100,
					listOverflow: list === null ? 0 : list.scrollHeight - list.clientHeight,
				};
			});
			const firstHead = dom.document.querySelector(".bf-lane.board-lane .bf-lane__head");
			return {
				paneTop: Math.round(pane.getBoundingClientRect().top),
				scrolled: Math.round(pane.scrollTop),
				scrollable: Math.round(pane.scrollHeight - pane.clientHeight),
				lanes,
				headFill: firstHead === null ? "" : dom.getComputedStyle(firstHead).backgroundColor,
			};
		}, fraction);
	}

	/** Inject a round with the three group sizes and read the lane heads it painted. */
	async injectRound(groups: { ready: number; shelved: number; archivable: number }): Promise<InjectedRoundReading> {
		return this.page.evaluate((counts) => {
			interface Span {
				textContent: string | null;
				getAttribute(name: string): string | null;
			}
			interface LaneNode {
				getAttribute(name: string): string | null;
				querySelector(selector: string): Span | null;
			}
			const dom = globalThis as unknown as {
				document: { querySelectorAll(selector: string): ArrayLike<unknown> };
				bfBoard?: { view?: Record<string, unknown>; render?: (view: unknown) => void };
			};
			const board = dom.bfBoard;
			const view = board?.view;
			if (board === undefined || view === undefined) throw new Error("no board to paint");
			const make = (count: number): unknown[] => Array.from({ length: count }, () => ({}));
			const current = (view.round as Record<string, unknown> | undefined) ?? {};
			const round = {
				...current,
				ready: make(counts.ready),
				shelved: make(counts.shelved),
				archivable: make(counts.archivable),
			};
			view.round = round;
			board.render?.(view);
			const painted = (view.round as Record<string, unknown> | undefined) ?? {};
			const lanes = Array.from(dom.document.querySelectorAll(".bf-lane.board-lane"), (node) => {
				const lane = node as unknown as LaneNode;
				const span = (selector: string): { text: string; hidden: boolean } | null => {
					const found = lane.querySelector(selector);
					if (found === null) return null;
					return {
						text: (found.textContent ?? "").trim(),
						hidden: found.getAttribute("hidden") !== null,
					};
				};
				return {
					key: lane.getAttribute("data-lane") ?? "",
					split: span(".board-lane__split"),
					sweep: span(".board-lane__sweep"),
					label: lane.querySelector(".bf-lane__head")?.getAttribute("aria-label") ?? "",
				};
			});
			const countOf = (key: string): number => (Array.isArray(painted[key]) ? (painted[key] as unknown[]).length : 0);
			return {
				hasUnassigned: Object.prototype.hasOwnProperty.call(round, "unassigned"),
				ready: countOf("ready"),
				shelved: countOf("shelved"),
				archivable: countOf("archivable"),
				lanes,
			};
		}, groups);
	}

	/** Every lane head's box, inks, mark and rule, read in one pass. */
	async laneHeadStyles(): Promise<LaneHeadFact[]> {
		return this.page.locator(".board-lane .bf-lane__head").evaluateAll((nodes) => {
			interface HeadNode {
				textContent: string | null;
				getBoundingClientRect(): { y: number; bottom: number; width: number; height: number };
				querySelector(selector: string): HeadNode | null;
			}
			const computed = (
				globalThis as unknown as {
					getComputedStyle(node: unknown): {
						color: string;
						gap: string;
						padding: string;
						borderBottomWidth: string;
						font: string;
					};
				}
			).getComputedStyle;
			return Array.from(nodes as unknown as ArrayLike<HeadNode>, (head) => {
				const style = computed(head);
				const mark = head.querySelector(".bf-lane__dot");
				const count = head.querySelector(".bf-lane__count, .bf-section__count");
				return {
					height: head.getBoundingClientRect().height,
					font: style.font,
					color: style.color,
					countColor: count === null ? "" : computed(count).color,
					gap: style.gap,
					padding: style.padding,
					ruleWidth: style.borderBottomWidth,
					mark: mark?.textContent ?? "",
					markWidth: Math.round((mark?.getBoundingClientRect().width ?? 0) * 10) / 10,
				};
			});
		});
	}

	/** The vertical gap below one lane's head to the next element. */
	async laneHeadGap(lane: Lane): Promise<number> {
		return this.page.locator(`.board-lane[data-lane="${lane}"] .bf-lane__head`).evaluate((head) => {
			const node = head as unknown as {
				nextElementSibling: { getBoundingClientRect(): { y: number } } | null;
				getBoundingClientRect(): { bottom: number };
			};
			const next = node.nextElementSibling;
			if (next === null) throw new Error("nothing under the lane head");
			return Math.round((next.getBoundingClientRect().y - node.getBoundingClientRect().bottom) * 10) / 10;
		});
	}

	// ---- views, picker and filter ---------------------------------------------

	viewTab(view: BoardView): Locator {
		const label = view === "mails" ? "Mails" : "Works";
		return this.page.getByRole("tab", { name: label, exact: true });
	}

	viewPanel(view: BoardView): Locator {
		const label = view === "mails" ? "Mails" : "Works";
		return this.page.getByRole("tabpanel", { name: label, exact: true, includeHidden: true });
	}

	async switchView(view: BoardView): Promise<void> {
		await this.viewTab(view).click();
	}

	async focusViewTab(view: BoardView): Promise<void> {
		await this.viewTab(view).focus();
	}

	/** The narrow-layout lane picker, named by its group label. */
	picker(): Locator {
		return this.page.getByRole("group", { name: "Lane", exact: true });
	}

	pickerButtons(): Locator {
		return this.picker().getByRole("button");
	}

	/** One lane's button in the narrow picker, found by its lane word. */
	pickerButton(lane: Lane): Locator {
		return this.picker().getByRole("button", { name: LANE_WORDS[lane].label });
	}

	async pickLane(lane: Lane): Promise<void> {
		await this.pickerButton(lane).click();
	}

	async focusPickerLane(lane: Lane): Promise<void> {
		await this.pickerButton(lane).focus();
	}

	/** One picker button's count slot; the count is plain text inside the button with no role of its own. */
	pickerLaneCount(lane: Lane): Locator {
		return this.pickerButton(lane).locator(".bf-tabs__count");
	}

	quickOpen(): Locator {
		return this.page.getByRole("button", { name: /^filter/ });
	}

	filterLabel(): Locator {
		return this.quickOpen().getByText(/^filter/);
	}

	filterInput(): Locator {
		return this.filterDialog().getByRole("combobox", { includeHidden: true });
	}

	filterClear(): Locator {
		return this.page.getByRole("button", { name: "Clear the filter", exact: true, includeHidden: true });
	}

	/** Open the quick-open palette, optionally typing a query and leaving it up. */
	async openPalette(text = ""): Promise<void> {
		await this.quickOpen().click();
		if (text !== "") await this.filterInput().fill(text);
	}

	async fillFilter(text: string): Promise<void> {
		await this.filterInput().fill(text);
	}

	/** Open the palette, type a query, and close it, keeping the query applied to the board. */
	async filter(text: string): Promise<void> {
		await this.quickOpen().click();
		await this.filterInput().fill(text);
		await this.press("Escape");
	}

	async clearFilter(): Promise<void> {
		await this.filterClear().click();
	}

	/** The quick-open palette dialog and its ranked list, options and status line. */
	filterDialog(): Locator {
		return this.page.getByRole("dialog", {
			name: "Filter the cards, or jump to one",
			exact: true,
			includeHidden: true,
		});
	}

	filterOptions(): Locator {
		return this.filterDialog().getByRole("option");
	}

	filterOption(index: number): Locator {
		return this.filterOptions().nth(index);
	}

	/** The option's ref span; the option carries the role, the ref has no role of its own. */
	filterOptionRefs(): Locator {
		return this.filterOptions().locator(".bf-option__ref");
	}

	filterStatus(): Locator {
		return this.filterDialog().getByRole("status");
	}

	/** The empty state that replaces the lanes when nothing matches. The block has no role or name. */
	noCards(): Locator {
		return this.page.locator("#board-no-cards");
	}

	noCardsTitle(): Locator {
		return this.noCards().getByText(/^No cards?/);
	}

	noMatchClear(): Locator {
		return this.noCards().getByRole("button", { name: "Clear filter", exact: true });
	}

	async clearNoMatch(): Promise<void> {
		await this.noMatchClear().click();
	}

	/** The desk's thread list; the mails panel is hidden on the works tab, so the shipped id is the stable hook. */
	deskList(): Locator {
		return this.page.locator("#board-desk-list");
	}

	// ---- the card dialog -------------------------------------------------------

	/** The card record dialog; its shipped id separates it from the page's other native dialogs. */
	dialog(): Locator {
		// Four dialogs share the dialog role; none has a stable accessible name while closed.
		return this.page.locator("#board-card-dialog");
	}

	dialogTitle(): Locator {
		return this.dialog().getByRole("heading", { level: 2 });
	}

	async dialogTitleText(): Promise<string> {
		return (await this.dialogTitle().textContent()) ?? "";
	}

	dialogClose(): Locator {
		return this.dialog().getByRole("button", { name: "Close", exact: true });
	}

	/** One fact cell or label in the record; dt/dd pairs have no ARIA association, so the id suffix is the hook. */
	dialogField(name: CardDialogField): Locator {
		return this.dialog().locator(`#card-dialog-${name}`);
	}

	/** One record section; its heading includes a dynamic note count, so the shipped id suffix is the hook. */
	dialogSection(section: CardDialogSection): Locator {
		return this.dialog().locator(`#card-dialog-${section}-section`);
	}

	dialogSign(): Locator {
		return this.dialogField("sign");
	}

	dialogReason(): Locator {
		return this.dialogField("reason");
	}

	dialogOwner(): Locator {
		return this.dialogField("owner");
	}

	/** The record's note list; the slot carries its shipped id. */
	dialogNotes(): Locator {
		return this.dialog().locator("#card-dialog-notes");
	}

	dialogNoteRows(): Locator {
		return this.dialogNotes().locator(":scope > li");
	}

	/** Each note's prose and footnote; both are plain blocks with no ARIA role of their own. */
	dialogNoteTexts(): Locator {
		return this.dialogNotes().locator(".board-dialog__note-text");
	}

	dialogFirstNoteText(): Locator {
		return this.dialogNoteTexts().first();
	}

	dialogNoteFoots(): Locator {
		return this.dialogNotes().locator(".board-dialog__note-foot");
	}

	dialogNoteCount(): Locator {
		return this.dialog().locator("#card-dialog-note-count");
	}

	dialogNoteCode(): Locator {
		return this.dialogFirstNoteText().locator("code");
	}

	dialogNoteStrong(): Locator {
		return this.dialogFirstNoteText().locator("strong");
	}

	dialogNoteLinks(): Locator {
		return this.dialogFirstNoteText().getByRole("link");
	}

	dialogNoteJavascriptLinks(): Locator {
		return this.dialogFirstNoteText().locator('[href^="javascript:"]');
	}

	dialogPathList(): Locator {
		return this.dialogSection("start").getByRole("list");
	}

	dialogPathItems(): Locator {
		return this.dialogPathList().getByRole("listitem");
	}

	dialogWhere(): Locator {
		return this.dialogField("where");
	}

	async dialogWhereText(): Promise<string> {
		return (await this.dialogWhere().textContent()) ?? "";
	}

	async clickDialogTitle(): Promise<void> {
		await this.dialogTitle().click();
	}

	// ---- chrome, keys and footer ----------------------------------------------

	/** The keys sheet, named by its heading. */
	keysOpen(): Locator {
		return this.page.locator("#keys-open");
	}

	keysSheet(): Locator {
		return this.page.getByRole("dialog", { name: "Keyboard shortcuts", exact: true, includeHidden: true });
	}

	/** The roster trigger's label is a live count, so its shipped id is the hook. */
	rosterOpen(): Locator {
		return this.page.locator("#board-presence");
	}

	/** The roster sheet dialog, named by its heading. */
	rosterSheet(): Locator {
		return this.page.getByRole("dialog", { name: "here", exact: true, includeHidden: true });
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

	async whereTitle(): Promise<string | null> {
		return this.where().getAttribute("title");
	}

	/** The footer's one-line key hint. */
	keysHint(): Locator {
		return this.page.locator("#board-keys-hint");
	}

	progress(): Locator {
		return this.page.locator("#board-progress");
	}

	/** The repository name and the header. */
	repo(): Locator {
		return this.page.locator("#board-repo");
	}

	/** The document's favicon links; a link rel has no role hook, so its rel attribute is the selector. */
	icons(): Locator {
		return this.page.locator('link[rel="icon"]');
	}

	async iconHrefs(): Promise<string[]> {
		return this.icons().evaluateAll((nodes) =>
			Array.from(
				nodes as ArrayLike<{ getAttribute(name: string): string | null }>,
				(node) => node.getAttribute("href") ?? "",
			),
		);
	}

	/** The natural width the browser draws the first favicon at under the page's CSP. */
	async drawnIconWidth(): Promise<number> {
		const href = (await this.icons().first().getAttribute("href")) ?? "";
		return this.page.evaluate((src) => {
			return new Promise<number>((resolve) => {
				const doc = globalThis as unknown as {
					Image: new () => {
						naturalWidth: number;
						src: string;
						onload: (() => void) | null;
						onerror: (() => void) | null;
					};
				};
				const image = new doc.Image();
				image.onload = () => resolve(image.naturalWidth);
				image.onerror = () => resolve(0);
				image.src = src;
			});
		}, href);
	}

	/** Every section caption's spoken aria-label, for the counts the band and desk draw. */
	async sectionCaptions(): Promise<string[]> {
		return this.page
			.locator(".bf-section__cap")
			.evaluateAll((nodes) =>
				Array.from(
					nodes as ArrayLike<{ getAttribute(name: string): string | null }>,
					(node) => node.getAttribute("aria-label") ?? "",
				),
			);
	}

	/** Every dialog section heading's spoken aria-label: the roster's Agents section is one of them. */
	async sectionHeadingLabels(): Promise<string[]> {
		return this.page
			.locator(".board-dialog__heading")
			.evaluateAll((nodes) =>
				Array.from(
					nodes as ArrayLike<{ getAttribute(name: string): string | null }>,
					(node) => node.getAttribute("aria-label") ?? "",
				),
			);
	}

	// ---- card faces, marks and readings ---------------------------------------

	/** Every card row in the lanes, drawn or hidden by a fold; rows are list items with no accessible name. */
	allRows(): Locator {
		return this.page.locator("#board-lanes .board-row");
	}

	/** The holder words of one lane's rows; inline text with no role of its own. */
	laneOwners(lane: Lane): Locator {
		return this.rows(lane).locator(".board-row__owner");
	}

	cardOwnerById(id: string): Locator {
		return this.cardRowById(id).locator(".board-row__owner");
	}

	async cardOwnerTextById(id: string): Promise<string> {
		return (await this.cardOwnerById(id).textContent()) ?? "";
	}

	async cardReasonTextById(id: string): Promise<string> {
		return (await this.cardReasonById(id).textContent()) ?? "";
	}

	async cardOwnerAndReasonById(id: string): Promise<{ owner: string; reason: string }> {
		return { owner: await this.cardOwnerTextById(id), reason: await this.cardReasonTextById(id) };
	}

	cardKindById(id: string): Locator {
		return this.cardRowById(id).locator(".bf-row__kind");
	}

	/** The age stamp inside a card's reason line; keyed by the shipped data-at hook. */
	cardReasonStampById(id: string): Locator {
		return this.cardReasonById(id).locator("[data-at]");
	}

	/** One card reason line's age stamp attributes and drawn sentence. */
	async cardReasonStampFactsById(
		id: string,
	): Promise<{ at: string | null; wording: string | null; sentence: string | null; text: string }> {
		return this.cardReasonStampById(id).evaluate((node) => {
			const element = node as unknown as {
				getAttribute(name: string): string | null;
				textContent: string | null;
			};
			return {
				at: element.getAttribute("data-at"),
				wording: element.getAttribute("data-at-title"),
				sentence: element.getAttribute("data-at-sentence"),
				text: element.textContent ?? "",
			};
		});
	}

	/** One card's lane-age stamp and last-note stamp, with their spoken wordings. */
	async cardMetaFactsById(id: string): Promise<CardMetaFacts> {
		return this.cardRowById(id).evaluate((node) => {
			interface Span {
				textContent: string | null;
				getAttribute(name: string): string | null;
			}
			interface CardNode {
				querySelector(selector: string): Span | null;
			}
			const card = node as unknown as CardNode;
			const stamp = card.querySelector(".bf-row__meta [data-at]");
			return {
				at: Number(stamp?.getAttribute("data-at") ?? "0"),
				wording: stamp?.getAttribute("data-at-title") ?? "",
				notes: card.querySelector(".board-row__notes")?.textContent ?? "",
				noteWording: card.querySelector(".board-row__notes [data-at]")?.getAttribute("data-at-title") ?? "",
			};
		});
	}

	/** One card's face box and content fit, by the card id. */
	async cardFaceById(id: string): Promise<CardFace> {
		return this.page.locator(`.board-row[data-card="${id}"]`).evaluate((node) => {
			const card = node as unknown as {
				getBoundingClientRect(): { height: number };
				scrollHeight: number;
				clientHeight: number;
			};
			return {
				height: Math.round(card.getBoundingClientRect().height),
				scroll: card.scrollHeight,
				client: card.clientHeight,
			};
		});
	}

	/** Every visible card face; folded lanes' hidden rows measure zero and are left out. */
	async visibleCardFaces(): Promise<CardFace[]> {
		return this.page.locator(".board-row").evaluateAll((nodes) => {
			interface Boxed {
				getBoundingClientRect(): { height: number };
				scrollHeight: number;
				clientHeight: number;
			}
			return Array.from(nodes as unknown as ArrayLike<Boxed>, (node) => ({
				height: Math.round(node.getBoundingClientRect().height * 10) / 10,
				scroll: node.scrollHeight,
				client: node.clientHeight,
			})).filter((face) => face.height > 0);
		});
	}

	/** The visible faces whose content does not fit the card that draws it. */
	async clippedCardFaces(): Promise<CardFace[]> {
		return (await this.visibleCardFaces()).filter((face) => face.scroll > face.client + 1);
	}

	/** One card's state row: its box, words, hover, inner width, overflow and tone. */
	async reasonFaceById(id: string): Promise<ReasonFace> {
		return this.page.locator(`.board-row[data-card="${id}"] .bf-row__reason`).evaluate((node) => {
			interface Line {
				textContent: string | null;
				getAttribute(name: string): string | null;
				getBoundingClientRect(): { height: number };
				firstElementChild: { getBoundingClientRect(): { width: number } } | null;
				scrollWidth: number;
				clientWidth: number;
			}
			const line = node as unknown as Line;
			const frame = line.getBoundingClientRect();
			const inner = line.firstElementChild;
			return {
				height: Math.round(frame.height),
				prose: line.textContent ?? "",
				hover: line.getAttribute("title") ?? "",
				innerWidth: inner === null ? 0 : Math.round(inner.getBoundingClientRect().width),
				scroll: Math.round(line.scrollWidth),
				client: Math.round(line.clientWidth),
				tone: line.getAttribute("data-tone") ?? "",
			};
		});
	}

	/** The title button's aria-describedby list, by card id. */
	async cardDescribedBy(id: string): Promise<string> {
		return this.page
			.locator(`.bf-row[data-card="${id}"] .bf-row__title`)
			.evaluate(
				(node) =>
					(node as unknown as { getAttribute(name: string): string | null }).getAttribute("aria-describedby") ?? "",
			);
	}

	/** One card's hint chips, in the order the face drew them; list text items carry no chip. */
	async cardHints(id: string): Promise<DrawnHint[]> {
		return this.page.locator(`#board-lanes .bf-row[data-card="${id}"] .board-row__paths li`).evaluateAll((items) => {
			interface HintItem {
				querySelector(selector: string): {
					textContent: string | null;
					getAttribute(name: string): string | null;
				} | null;
			}
			const hints = Array.from(items as unknown as ArrayLike<HintItem>, (item) => {
				const chip = item.querySelector(".bf-tag");
				return {
					text: chip?.textContent ?? "",
					className: chip?.getAttribute("class") ?? "",
					title: chip?.getAttribute("title") ?? "",
					note: item.querySelector(".sr-only")?.textContent ?? "",
				};
			});
			return hints.filter((hint) => hint.className !== "");
		});
	}

	/** Every lane's cards, with their ring attribute, spin class and ornament presence. */
	async cardRings(): Promise<CardRing[]> {
		return this.page.locator(".board-row").evaluateAll((nodes) => {
			interface Boxed {
				getAttribute(name: string): string | null;
				querySelector(selector: string): {
					textContent: string | null;
					classList: { contains(name: string): boolean };
				} | null;
			}
			return Array.from(nodes as unknown as ArrayLike<Boxed>, (node) => {
				const spin = node.querySelector(".bf-spin");
				return {
					lane: node.getAttribute("data-lane"),
					working: node.getAttribute("data-working"),
					spin: spin !== null,
					on: spin?.classList.contains("bf-spin--on") === true,
					text: spin?.textContent ?? "",
				};
			});
		});
	}

	/** The visually hidden turn description on a working card; its id prefix is the per-card contract. */
	workingNote(): Locator {
		return this.page.locator('[id^="card-working-"]').first();
	}

	async workingNoteText(): Promise<string> {
		return (
			(await this.workingNote().evaluate((node) => (node as unknown as { textContent: string | null }).textContent)) ??
			""
		);
	}

	async workingNoteId(): Promise<string> {
		return (await this.workingNote().getAttribute("id")) ?? "";
	}

	/** The first card marked as held inside a turn; data-working is the face's own mark. */
	workingRow(): Locator {
		return this.page.locator(".board-row[data-working]").first();
	}

	/** The kit's on-state ring on working cards; the class is the kit component's own state hook. */
	workingSpinMarks(): Locator {
		return this.page.locator(".board-row[data-working] .bf-spin--on");
	}

	async workingRowDescribedBy(): Promise<string> {
		return this.workingRow().evaluate((node) => {
			interface Row {
				querySelector(selector: string): { getAttribute(name: string): string | null } | null;
				getAttribute(name: string): string | null;
			}
			const row = node as unknown as Row;
			return (row.querySelector("[aria-describedby]") ?? row).getAttribute("aria-describedby") ?? "";
		});
	}

	/** The first card's kind label in a lane; the label is inline text with no role. */
	laneKind(lane: Lane): Locator {
		return this.laneSection(lane).locator(".board-row__top .bf-row__kind").first();
	}

	async kindTextTransform(lane: Lane): Promise<string> {
		return this.laneKind(lane).evaluate((node) => {
			const computed = (globalThis as unknown as { getComputedStyle(n: unknown): { textTransform: string } })
				.getComputedStyle;
			return computed(node).textTransform;
		});
	}

	/** The first row's title and rank type steps, and how far its content overflows. */
	async firstRowTypography(lane: Lane): Promise<RowTypography> {
		return this.rows(lane)
			.first()
			.evaluate((node) => {
				interface Measured {
					getBoundingClientRect(): { width: number };
					textContent: string | null;
				}
				const card = node as unknown as {
					querySelector(selector: string): Measured | null;
					scrollHeight: number;
					clientHeight: number;
				};
				const computed = (globalThis as unknown as { getComputedStyle(n: unknown): Record<string, string | undefined> })
					.getComputedStyle;
				const step = (selector: string): { size: number; weight: number } | null => {
					const found = card.querySelector(selector);
					if (found === null) return null;
					const style = computed(found);
					return {
						size: Number.parseFloat(style.fontSize ?? "0"),
						weight: Number.parseInt(style.fontWeight ?? "0", 10),
					};
				};
				return {
					title: step(".bf-row__title"),
					rank: step(".board-row__priority"),
					overflow: card.scrollHeight - card.clientHeight,
				};
			});
	}

	/** One card row's computed ring and paper, by card id. */
	async cardStyleById(id: string): Promise<RingStyle> {
		return this.page.locator(`.board-row[data-card="${id}"]`).evaluate((node) => {
			const style = (
				globalThis as unknown as {
					getComputedStyle(node: unknown): {
						backgroundColor: string;
						outlineColor: string;
						outlineStyle: string;
						outlineWidth: string;
						outlineOffset: string;
					};
				}
			).getComputedStyle(node);
			return {
				background: style.backgroundColor,
				outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
				outlineColor: style.outlineColor,
				outlineStyle: style.outlineStyle,
				offset: style.outlineOffset,
			};
		});
	}

	/** The cards wearing the arrival mark; data-changed has no role of its own. */
	changedRows(): Locator {
		return this.page.locator("#board-lanes [data-changed]");
	}

	async changedCardIds(): Promise<string[]> {
		return this.changedRows().evaluateAll((nodes) =>
			Array.from(
				nodes as unknown as ArrayLike<{ getAttribute(name: string): string | null }>,
				(node) => node.getAttribute("data-card") ?? "",
			).filter((id) => id !== ""),
		);
	}

	/** Mark every drawn card title node, so a later read can tell whether the node survived a frame. */
	async markCardTitles(): Promise<void> {
		await this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { querySelectorAll(selector: string): ArrayLike<{ __held?: boolean }> };
			};
			const titles = doc.document.querySelectorAll(".board-row .bf-row__title");
			for (let index = 0; index < titles.length; index += 1) titles[index].__held = true;
		});
	}

	async titleStillHeld(id: string): Promise<boolean> {
		return this.page.evaluate((card) => {
			const doc = globalThis as unknown as {
				document: { querySelector(selector: string): { __held?: boolean } | null };
			};
			return doc.document.querySelector(`[data-card="${card}"] .bf-row__title`)?.__held === true;
		}, id);
	}

	async selectTitle(id: string): Promise<void> {
		await this.page.evaluate((card) => {
			interface HoldNode {
				__held?: boolean;
			}
			const doc = globalThis as unknown as {
				document: {
					querySelector(selector: string): HoldNode | null;
					getSelection(): {
						removeAllRanges(): void;
						addRange(range: unknown): void;
					} | null;
					createRange(): { selectNodeContents(node: HoldNode): void };
				};
			};
			const title = doc.document.querySelector(`[data-card="${card}"] .bf-row__title`);
			const selection = doc.document.getSelection();
			if (title === null || selection === null) throw new Error("no title to select");
			const range = doc.document.createRange();
			range.selectNodeContents(title);
			selection.removeAllRanges();
			selection.addRange(range);
		}, id);
	}

	async selectedText(): Promise<string> {
		return this.page.evaluate(() => {
			const doc = globalThis as unknown as {
				document: { getSelection(): { toString(): string } | null };
			};
			return doc.document.getSelection()?.toString() ?? "";
		});
	}

	/** Every age stamp in the open record; data-at has no role of its own. */
	dialogAgeStamps(): Locator {
		return this.dialog().locator("[data-at]");
	}

	/** The spoken wording of each age stamp in the open record. */
	async dialogAgeTitles(): Promise<string[]> {
		return this.dialogAgeStamps().evaluateAll((nodes) =>
			Array.from(
				nodes as unknown as ArrayLike<{ getAttribute(name: string): string | null }>,
				(node) => node.getAttribute("data-at-title") ?? "",
			),
		);
	}

	/** Every age stamp in the open record's notes; data-at has no role of its own. */
	dialogNoteStamps(): Locator {
		return this.dialogNotes().locator("[data-at]");
	}

	/** The titleed address span inside the owner cell; inline span with no role of its own. */
	dialogOwnerAddress(): Locator {
		return this.dialogOwner().locator("[title]").first();
	}

	/** Mark and select one record field's text, returning what the browser selected. */
	async selectDialogField(field: CardDialogField): Promise<string> {
		return this.dialogField(field).evaluate((node) => {
			interface HoldNode {
				__held?: boolean;
			}
			const doc = globalThis as unknown as {
				document: {
					getSelection(): {
						removeAllRanges(): void;
						addRange(range: unknown): void;
						toString(): string;
					} | null;
					createRange(): { selectNodeContents(node: unknown): void };
				};
			};
			const element = node as unknown as HoldNode;
			const selection = doc.document.getSelection();
			if (selection === null) throw new Error("no selection to read");
			element.__held = true;
			const range = doc.document.createRange();
			range.selectNodeContents(element);
			selection.removeAllRanges();
			selection.addRange(range);
			return selection.toString();
		});
	}

	async dialogFieldHeld(field: CardDialogField): Promise<boolean> {
		return this.dialogField(field).evaluate((node) => (node as unknown as { __held?: boolean }).__held === true);
	}

	/** Whether the header's repository label still carries the kit's rtl isolate. */
	async repoIsolate(): Promise<boolean> {
		return this.repo().evaluate((node) => {
			const repo = node as unknown as { querySelector(selector: string): unknown };
			return repo.querySelector("bdi") !== null;
		});
	}

	async repoText(): Promise<string> {
		return (await this.repo().textContent()) ?? "";
	}
}

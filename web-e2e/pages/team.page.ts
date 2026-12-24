/**
 * The Team tab's round: the band (agents and queue), the roster sheet, and the ask rows.
 *
 * Locators and actions only; tests read them with Playwright's web-first expectations.
 */

import type { Locator, Page } from "@playwright/test";

/** One ask row's facts, read once. */
export interface AskRowFacts {
	card: string;
	pill: string;
	said: string;
	hover: string;
	stamp: string;
	tone: string;
	dot: string;
}

/** One queue row's box, reason box and font sizes, read once. */
export interface QueueRowFact {
	card: string;
	row: { w: number; h: number };
	why: { x: number; w: number; h: number } | null;
	sizes: { pill: string; kind: string; why: string; owner: string; stamp: string };
}

/** The Team tab's borderless census: any bottom or left borders drawn, and the rows in each family. */
export interface SurfaceCensus {
	bottoms: string[];
	lefts: string[];
	rows: Record<string, number>;
}

/** The shared ground a queue row and its lane card paint, and the pill it wears. */
export interface QueuePaperFacts {
	row: { card: string; paper: string } | null;
	card: { card: string | null; paper: string } | null;
	pill: { text: string; classes: string };
}

/** One column head's box, inks, mark and rule. */
export interface TeamHeadFact {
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

/** One mission row's lane and parked sentence. */
export interface MissionLine {
	lane: string | null;
	why: string;
}

/** One agent state pill's drawn word, spoken label, stamp and tooltip. */
export interface AgentPill {
	text: string;
	label: string | null;
	at: string | null;
	title: string | null;
}

/** One agent card's name and the two attributes its state lives in. */
export interface AgentCardFacts {
	name: string;
	state: string | null;
	working: string | null;
}

/** One agent card's name and painted outline. */
export interface AgentOutline {
	name: string;
	outline: { style: string; width: string; offset: string };
}

/** One agent name's drawn word and hover address. */
export interface AgentNaming {
	name: string | null;
	title: string | null;
}

/** One owner cell in the band, with its state dot, spoken name and tooltip. */
export interface OwnerCell {
	label: string;
	state: string;
	dotHidden: string;
	title: string;
	name: string;
}

/** One agent pill as the owner-state case reads it. */
export interface AgentStateCell {
	who: string;
	state: string;
	word: string;
}

/** The published state words plus both columns that draw them. */
export interface OwnerStateReading {
	word: Record<string, string>;
	cells: OwnerCell[];
	pills: AgentStateCell[];
}

/** One ask row's lane word, its lane head's label, and the two colours. */
export interface LaneWordFact {
	word: string;
	label: string;
	wordColour: string;
	dotColour: string;
	focusable: boolean;
}

/** One ask row's description id and the sentence it points at. */
export interface AskDescription {
	row: string;
	id: string;
	said: string;
}

/** One vacancy row's state pill and lease-end stamp. */
export interface VacantPill {
	text: string;
	at: string | null;
}

export class TeamPage {
	constructor(readonly page: Page) {}

	/** The Team tab's band, above the lanes on the Works tab. */
	band(): Locator {
		return this.page.locator("#board-band");
	}

	/** The chrome button that opens the roster sheet. */
	presence(): Locator {
		return this.page.locator("#board-presence");
	}

	/** The roster sheet dialog. */
	rosterSheet(): Locator {
		return this.page.locator("#board-roster-sheet");
	}

	rosterClose(): Locator {
		return this.page.locator("#board-roster-close");
	}

	/** The roster sheet's body, where the Agents column is drawn. */
	fleet(): Locator {
		return this.page.locator("#board-fleet");
	}

	/** The Agents section's heading. */
	agentsCaption(): Locator {
		return this.fleet().locator('[data-column="agents"] > .board-dialog__heading');
	}

	/** The roster sheet's Agents column. */
	agentsColumn(): Locator {
		return this.fleet().locator('[data-column="agents"]');
	}

	/** One card per session on the bus. */
	agents(): Locator {
		return this.fleet().locator(".board-agent");
	}

	agent(name: string): Locator {
		return this.agents().filter({
			has: this.page.locator(".board-agent__name", { hasText: name }),
		});
	}

	/** The line under the roster naming machines no session row stands on. */
	rosterElsewhere(): Locator {
		return this.fleet().locator(".board-team__elsewhere");
	}

	/** The Needs you / Waiting column's ask list. */
	asks(): Locator {
		return this.page.locator("#team-asks");
	}

	queueRows(): Locator {
		return this.asks().locator(".board-queue__row");
	}

	/** The one ask row about a card, tied by the description its title points at. */
	askRow(cardId: string): Locator {
		return this.queueRows().filter({
			has: this.page.locator(`.bf-row__title[aria-describedby="team-why-${cardId}"]`),
		});
	}

	/** The active column in the band. */
	queueColumn(): Locator {
		return this.band().locator('[data-column="active"]');
	}

	queueCaption(): Locator {
		return this.band().locator('[data-column="active"] > .bf-section__cap');
	}

	/** The queue pane, present even when it says there is nothing to sign. */
	queuePane(): Locator {
		return this.band().locator('[data-pane="needs-you"]');
	}

	/** The fold control past the queue's row limit. */
	queueFold(): Locator {
		return this.band().locator('[data-fold="needs-you"]');
	}

	/** The one sentence an empty queue draws. */
	queueEmpty(): Locator {
		return this.band().locator(".board-queue > .board-team__empty");
	}

	async openRoster(): Promise<void> {
		await this.presence().click();
	}

	async closeRoster(): Promise<void> {
		await this.rosterClose().click();
	}

	async setViewport(width: number, height: number): Promise<void> {
		await this.page.setViewportSize({ width, height });
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
	}

	/** The roster sheet's count beside its heading; a plain span with no role of its own. */
	rosterCount(): Locator {
		return this.page.locator("#board-roster-count");
	}

	/** Agent names in the roster; plain spans with no role of their own. */
	agentNames(): Locator {
		return this.fleet().locator(".board-agent__name");
	}

	/** One agent's first mail chip; the count is inline text with no role of its own. */
	agentMail(name: string): Locator {
		return this.agent(name).locator(".board-agent__mail").first();
	}

	/** Every mail, overdue and unreadable chip on one agent row. */
	agentMailChips(name: string): Locator {
		return this.agent(name).locator(".board-agent__mail");
	}

	/** Every chip on one agent row, including unreadable-file and overdue chips. */
	agentChips(name: string): Locator {
		return this.agent(name).locator(".board-agent__chips");
	}

	/** Every mail chip not on the named agent's row. */
	agentMailChipsExcept(name: string): Locator {
		return this.fleet()
			.locator(".board-agent")
			.filter({ hasNot: this.page.locator(".board-agent__name", { hasText: name }) })
			.locator(".board-agent__mail");
	}

	/** The running total on one agent's mail chip, or 0 when it carries none. */
	async agentMailCount(name: string): Promise<number> {
		const text = await this.agentMail(name).textContent();
		const counted = /^(\d+)/.exec(text ?? "");
		return counted === null ? 0 : Number(counted[1]);
	}

	/** The unreadable-file word on one agent row, or "" when it carries none. */
	async agentRefusedText(name: string): Promise<string> {
		const chips = (await this.agentChips(name).textContent()) ?? "";
		const refused = /(\d+ unreadable files?)/.exec(chips);
		return refused === null ? "" : refused[1];
	}

	/** Every agent name's drawn word and hover address. */
	async agentNaming(): Promise<AgentNaming[]> {
		return this.agentNames().evaluateAll((nodes) =>
			Array.from(
				nodes as unknown as ArrayLike<{
					textContent: string | null;
					getAttribute(name: string): string | null;
				}>,
				(node) => ({
					name: node.textContent,
					title: node.getAttribute("title"),
				}),
			),
		);
	}

	/** The roster's one state pill per session; inline spans with no role of their own. */
	statePills(): Locator {
		return this.fleet().locator(".board-agent__state");
	}

	/** The age stamps inside state pills; keyed by the shipped data-at hook. */
	stateStamps(): Locator {
		return this.statePills().locator("[data-at]");
	}

	/** One named agent's state pill. */
	agentState(name: string): Locator {
		return this.agent(name).locator(".board-agent__state");
	}

	/** Every state pill's words, spoken label, stamp and tooltip. */
	async stateReadings(): Promise<AgentPill[]> {
		return this.statePills().evaluateAll((nodes) => {
			interface Pill {
				textContent: string | null;
				getAttribute(name: string): string | null;
				querySelector(selector: string): { getAttribute(name: string): string | null } | null;
			}
			return Array.from(nodes as unknown as ArrayLike<Pill>, (node) => ({
				text: node.textContent ?? "",
				label: node.getAttribute("aria-label"),
				at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
				title: node.getAttribute("title"),
			}));
		});
	}

	/** Every tag chip in the roster; tags are spans with no role of their own. */
	fleetTags(): Locator {
		return this.fleet().locator(".bf-tag");
	}

	/** The roster's path-overlap tags, keyed by their title prefix; no role identifies them. */
	overlapTags(): Locator {
		return this.fleet().locator('.bf-tag[title^="Another session here holds"]');
	}

	/** The overlap hovers the roster sheet draws. */
	async overlapTitles(): Promise<string[]> {
		return this.fleetTags().evaluateAll((nodes) =>
			Array.from(
				nodes as unknown as ArrayLike<{ getAttribute(name: string): string | null }>,
				(node) => node.getAttribute("title") ?? "",
			).filter((title) => title.indexOf("Another session here holds") === 0),
		);
	}

	/** The roster's parked-mission sentences; plain spans with no role of their own. */
	missionWhy(): Locator {
		return this.fleet().locator(".board-team__mission-why");
	}

	missionRows(): Locator {
		return this.fleet().locator(".board-team__mission");
	}

	async missionLines(): Promise<MissionLine[]> {
		return this.missionRows().evaluateAll((nodes) =>
			Array.from(
				nodes as unknown as ArrayLike<{
					getAttribute(name: string): string | null;
					querySelector(selector: string): { textContent: string | null } | null;
				}>,
				(node) => ({
					lane: node.getAttribute("data-lane"),
					why: node.querySelector(".board-team__mission-why")?.textContent ?? "",
				}),
			),
		);
	}

	/** Machine rows under the roster; data-host is the bus's hook and they carry no role. */
	hostRows(): Locator {
		return this.page.locator("li[data-host]");
	}

	/** Every agent card's name, presence state and turn attribute. */
	async agentCards(): Promise<AgentCardFacts[]> {
		return this.agents().evaluateAll((nodes) => {
			interface Card {
				getAttribute(name: string): string | null;
				querySelector(selector: string): { textContent: string | null } | null;
			}
			return Array.from(nodes as unknown as ArrayLike<Card>, (node) => ({
				name: node.querySelector(".board-agent__name")?.textContent ?? "",
				state: node.getAttribute("data-state"),
				working: node.getAttribute("data-working"),
			}));
		});
	}

	/** Every agent card's painted outline. */
	async agentOutlines(): Promise<AgentOutline[]> {
		return this.agents().evaluateAll((nodes) => {
			interface Card {
				querySelector(selector: string): { textContent: string | null } | null;
			}
			const style = (
				globalThis as unknown as {
					getComputedStyle(node: unknown): { outlineStyle: string; outlineWidth: string; outlineOffset: string };
				}
			).getComputedStyle;
			return Array.from(nodes as unknown as ArrayLike<Card>, (node) => {
				const look = style(node);
				return {
					name: node.querySelector(".board-agent__name")?.textContent ?? "",
					outline: { style: look.outlineStyle, width: look.outlineWidth, offset: look.outlineOffset },
				};
			});
		});
	}

	/** The Agents column's repaint signature. */
	async agentsSignature(): Promise<string | null> {
		return this.agentsColumn().evaluate((node) =>
			(node as unknown as { getAttribute(name: string): string | null }).getAttribute("data-sig"),
		);
	}

	/** Move the working session's stamp `byMs` back, then let the ticker repaint its age. */
	async rewindWorkingAge(byMs: number): Promise<void> {
		await this.page.evaluate((delta) => {
			interface Stamp {
				getAttribute(name: string): string | null;
				setAttribute(name: string, value: string): void;
			}
			interface StateNode {
				textContent: string | null;
				querySelector(selector: string): Stamp | null;
			}
			const scope = globalThis as unknown as {
				document: { querySelectorAll(selector: string): ArrayLike<StateNode> };
			};
			const states = Array.from(scope.document.querySelectorAll("#board-fleet .board-agent__state"));
			const working = states.find((state) => (state.textContent ?? "").startsWith("working"));
			const stamp = working?.querySelector("[data-at]") ?? null;
			stamp?.setAttribute("data-at", String(Number(stamp.getAttribute("data-at")) - delta));
		}, byMs);
	}

	/** The vacancy row that takes the lead's place when the seat is free. */
	vacantSeat(): Locator {
		return this.fleet().locator('[data-seat="vacant"]');
	}

	vacantName(): Locator {
		return this.vacantSeat().locator(".board-agent__name");
	}

	leadAgents(): Locator {
		return this.fleet().locator('[data-lead="1"]');
	}

	/** The roster's direct list rows, cards and vacancy both. */
	agentRows(): Locator {
		return this.fleet().locator(".board-team__agents > li");
	}

	/** Each roster row's data-seat value, in drawn order. */
	async agentRowSeats(): Promise<Array<string | null>> {
		return this.agentRows().evaluateAll((nodes) =>
			Array.from(nodes as unknown as ArrayLike<{ getAttribute(name: string): string | null }>, (node) =>
				node.getAttribute("data-seat"),
			),
		);
	}

	/** Agent cards keyed with a data-seat; the vacancy row is not one. */
	seatAgents(): Locator {
		return this.fleet().locator(".board-agent[data-seat]");
	}

	vacantState(): Locator {
		return this.vacantSeat().locator(".board-agent__state");
	}

	async vacantStateReadings(): Promise<VacantPill[]> {
		return this.vacantState().evaluateAll((nodes) => {
			interface Pill {
				textContent: string | null;
				querySelector(selector: string): { getAttribute(name: string): string | null } | null;
			}
			return Array.from(nodes as unknown as ArrayLike<Pill>, (node) => ({
				text: node.textContent ?? "",
				at: node.querySelector("[data-at]")?.getAttribute("data-at") ?? null,
			}));
		});
	}

	askPill(cardId: string): Locator {
		return this.askRow(cardId).locator(".bf-tag");
	}

	askWhy(cardId: string): Locator {
		return this.askRow(cardId).locator(".board-queue__why");
	}

	askStamp(cardId: string): Locator {
		return this.askRow(cardId).locator(".board-stamp");
	}

	/** Every ask row on the page, tied to its card the way the page ties it. */
	async readAsks(): Promise<AskRowFacts[]> {
		return this.queueRows().evaluateAll((nodes) => {
			interface AskNode {
				getAttribute(name: string): string | null;
				querySelector(selector: string): {
					textContent: string | null;
					getAttribute(name: string): string | null;
				} | null;
			}
			return Array.from(nodes as unknown as ArrayLike<AskNode>, (row) => {
				const described = row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
				const why = row.querySelector(".board-queue__why");
				return {
					card: described.replace("team-why-", ""),
					pill: row.querySelector(".bf-tag")?.textContent ?? "",
					said: why?.textContent ?? "",
					hover: why?.getAttribute("title") ?? "",
					stamp: row.querySelector(".board-stamp")?.textContent ?? "",
					tone: row.getAttribute("data-tone") ?? "",
					dot: row.querySelector(".board-dot")?.getAttribute("data-state") ?? "",
				};
			});
		});
	}

	async queueWhyTexts(): Promise<string[]> {
		return this.asks()
			.locator(".board-queue__why")
			.evaluateAll((nodes) =>
				Array.from(nodes as unknown as ArrayLike<{ textContent: string | null }>, (node) => node.textContent ?? ""),
			);
	}

	async queueKindLabels(): Promise<string[]> {
		return this.band()
			.locator(".board-queue__row .bf-row__kind")
			.evaluateAll((nodes) =>
				Array.from(nodes as unknown as ArrayLike<{ textContent: string | null }>, (node) => node.textContent ?? ""),
			);
	}

	/** Each ask row's description id and the sentence behind it. */
	async askDescriptions(): Promise<AskDescription[]> {
		return this.queueRows().evaluateAll((nodes) => {
			interface AskNode {
				querySelector(selector: string): { getAttribute(name: string): string | null } | null;
			}
			const scope = globalThis as unknown as {
				document: { getElementById(id: string): { textContent: string | null } | null };
			};
			return Array.from(nodes as unknown as ArrayLike<AskNode>, (row) => {
				const id = row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
				return {
					row: id.replace("team-why-", ""),
					id,
					said: scope.document.getElementById(id)?.textContent ?? "",
				};
			});
		});
	}

	/** Queue rows in the whole band (the asks list lives inside it). */
	bandQueueRows(): Locator {
		return this.band().locator(".board-queue__row");
	}

	/** Every band queue row's trimmed text, in drawn order. */
	async bandQueueRowTexts(): Promise<string[]> {
		return this.bandQueueRows().evaluateAll((nodes) =>
			Array.from(nodes as unknown as ArrayLike<{ textContent: string | null }>, (node) =>
				(node.textContent ?? "").trim(),
			),
		);
	}

	/** Owner cells in the band's queue rows; inline spans with no role. */
	queueOwners(): Locator {
		return this.band().locator(".board-owner");
	}

	/** The lane word each ask row prints; an inline span with no role of its own. */
	laneWords(): Locator {
		return this.bandQueueRows().locator(".board-lane-word");
	}

	/** Every band queue row's box, reason box and font sizes. */
	async queueRowFacts(): Promise<QueueRowFact[]> {
		return this.bandQueueRows().evaluateAll((nodes) => {
			interface Boxed {
				getBoundingClientRect(): { x: number; top: number; width: number; height: number };
				querySelector(selector: string): Boxed | null;
				textContent: string | null;
				getAttribute(name: string): string | null;
			}
			const style = (globalThis as unknown as { getComputedStyle(n: unknown): { fontSize: string } }).getComputedStyle;
			const box = (node: Boxed) => node.getBoundingClientRect();
			const round = (value: number) => Math.round(value * 10) / 10;
			return Array.from(nodes as unknown as ArrayLike<Boxed>, (row) => {
				const why = row.querySelector(".board-queue__why");
				const size = (selector: string): string => {
					const found = row.querySelector(selector);
					return found === null ? "" : style(found).fontSize;
				};
				return {
					card: (row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "").replace("team-why-", ""),
					row: { w: round(box(row).width), h: round(box(row).height) },
					why:
						why === null
							? null
							: { x: Math.round(box(why).x), w: Math.round(box(why).width), h: round(box(why).height) },
					sizes: {
						pill: size(".bf-tag"),
						kind: size(".bf-row__kind"),
						why: size(".board-queue__why"),
						owner: size(".board-owner"),
						stamp: size(".board-stamp"),
					},
				};
			});
		});
	}

	/** Every border bottom and left drawn in the band, roster and desk, and the rows in each family. */
	async surfaceCensus(): Promise<SurfaceCensus> {
		return this.page.evaluate(() => {
			interface Styled {
				borderBottomStyle: string;
				borderBottomWidth: string;
				borderLeftStyle: string;
				borderLeftWidth: string;
			}
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): {
						querySelectorAll(selector: string): ArrayLike<{
							tagName: string;
							className: string;
						}>;
					} | null;
					querySelectorAll(selector: string): ArrayLike<unknown>;
				};
				getComputedStyle(node: unknown): Styled;
			};
			const computed = scope.getComputedStyle;
			const bottoms: string[] = [];
			const lefts: string[] = [];
			for (const host of ["#board-band", "#board-fleet", "#board-desk"]) {
				const root = scope.document.querySelector(host);
				if (root === null) throw new Error(`the round has no ${host}`);
				for (const node of Array.from(root.querySelectorAll("*"))) {
					const element = node as unknown as { tagName: string; className: string };
					const name = `${element.tagName.toLowerCase()}${element.className ? "." + String(element.className).trim().split(/\s+/).join(".") : ""}`;
					const style = computed(node);
					if (style.borderBottomStyle !== "none" && Number.parseFloat(style.borderBottomWidth) > 0) {
						bottoms.push(name);
					}
					if (style.borderLeftStyle !== "none" && Number.parseFloat(style.borderLeftWidth) > 0) {
						lefts.push(name);
					}
				}
			}
			const homes: Array<[string, string]> = [
				["board-agent", "#board-fleet"],
				["board-queue__row", "#board-band"],
				["board-row", "#board-lanes"],
				["board-mail", "#board-desk"],
			];
			const rows: Record<string, number> = {};
			for (const [family, host] of homes) rows[family] = scope.document.querySelectorAll(`${host} .${family}`).length;
			return { bottoms, lefts, rows };
		});
	}

	/** One shared card's queue-row ground and lane-card ground, and the pill it wears. */
	async queuePaperFacts(): Promise<QueuePaperFacts> {
		return this.page.evaluate(() => {
			interface StyledNode {
				getAttribute(name: string): string | null;
				textContent: string | null;
				querySelector(selector: string): StyledNode | null;
			}
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): StyledNode | null;
					querySelectorAll(selector: string): ArrayLike<StyledNode>;
				};
				getComputedStyle(node: unknown): { backgroundColor: string };
			};
			const paper = (node: StyledNode) => scope.getComputedStyle(node).backgroundColor;
			const rows = Array.from(scope.document.querySelectorAll("#board-band .board-queue__row"), (node) => {
				const described = node.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
				return { card: described.replace("team-why-", ""), paper: paper(node) };
			});
			const cards = Array.from(scope.document.querySelectorAll("#board-lanes .bf-lane .board-row"), (node) => ({
				card: node.getAttribute("data-card"),
				paper: paper(node),
			}));
			const shared = rows.find((row) => cards.some((card) => card.card === row.card)) ?? null;
			const pill = scope.document.querySelector("#board-band .board-queue__row .bf-tag");
			return {
				row: shared,
				card: shared === null ? null : (cards.find((card) => card.card === shared.card) ?? null),
				pill: { text: pill?.textContent ?? "", classes: pill?.getAttribute("class") ?? "" },
			};
		});
	}

	/** The active column caption's box, inks, mark and rule. */
	async bandCaptionStyles(): Promise<TeamHeadFact[]> {
		return this.queueCaption().evaluateAll((nodes) => {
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

	/** The vertical gap below the band's active caption to the next element. */
	async bandCaptionGap(): Promise<number> {
		return this.queueCaption().evaluate((head) => {
			const node = head as unknown as {
				nextElementSibling: { getBoundingClientRect(): { y: number } } | null;
				getBoundingClientRect(): { bottom: number };
			};
			const next = node.nextElementSibling;
			if (next === null) throw new Error("nothing under the band caption");
			return Math.round((next.getBoundingClientRect().y - node.getBoundingClientRect().bottom) * 10) / 10;
		});
	}

	/** Title the band's active column for each self reading, returning the captions it painted. */
	async bandCaptionsForSeats(holder: string, selves: readonly (string | undefined)[]): Promise<string[]> {
		return this.page.evaluate(
			({ holderId, readings }) => {
				const scope = globalThis as unknown as {
					document: { querySelector(selector: string): { textContent: string | null } | null };
					bfBoard?: {
						view?: Record<string, unknown>;
						teamPanels?: unknown;
						renderTeam?: (view: Record<string, unknown>) => void;
					};
				};
				const board = scope.bfBoard;
				const view = board?.view;
				const render = board?.renderTeam;
				if (board === undefined || view === undefined || render === undefined) throw new Error("no board");
				return readings.map((self) => {
					board.teamPanels = undefined;
					const seat: Record<string, unknown> = { holder: holderId };
					if (self !== undefined) seat.self = self;
					board.view = { ...view, seat };
					render(board.view);
					return scope.document.querySelector('#board-band [data-column="active"] .bf-section__cap')?.textContent ?? "";
				});
			},
			{ holderId: holder, readings: selves },
		);
	}

	/** The owner cells and agent pills, plus the published word for every state they draw. */
	async ownerStateReading(): Promise<OwnerStateReading> {
		return this.page.evaluate(() => {
			interface CellNode {
				textContent: string | null;
				getAttribute(name: string): string | null;
				querySelector(selector: string): { getAttribute(name: string): string | null } | null;
			}
			interface CardNode {
				querySelector(
					selector: string,
				): { textContent: string | null; getAttribute(name: string): string | null } | null;
			}
			const scope = globalThis as unknown as {
				document: {
					querySelectorAll(selector: string): ArrayLike<CellNode | CardNode>;
				};
				bfBoard: { wordOf: (row: unknown) => { word: string } };
			};
			const text = (node: { textContent: string | null } | null) => (node?.textContent ?? "").trim();
			const cells = Array.from(
				scope.document.querySelectorAll("#board-band .board-queue__row .board-owner") as unknown as ArrayLike<CellNode>,
				(node) => {
					const dot = node.querySelector(".board-dot");
					return {
						label: text(node),
						state: dot?.getAttribute("data-state") ?? "",
						dotHidden: dot?.getAttribute("aria-hidden") ?? "",
						title: node.getAttribute("title") ?? "",
						name: node.getAttribute("aria-label") ?? "",
					};
				},
			);
			const pills = Array.from(
				scope.document.querySelectorAll("#board-fleet .board-agent") as unknown as ArrayLike<CardNode>,
				(node) => {
					const pill = node.querySelector(".board-agent__state");
					return {
						who: text(node.querySelector(".board-agent__name")),
						state: pill?.getAttribute("data-state") ?? "",
						word: text(pill),
					};
				},
			);
			const resolve = scope.bfBoard.wordOf;
			const word: Record<string, string> = {};
			for (const state of new Set([...cells.map((cell) => cell.state), ...pills.map((pill) => pill.state)])) {
				if (state !== "") word[state] = resolve({ state }).word;
			}
			return { word, cells, pills };
		});
	}

	/** Every ask row's lane word, matching the lane head's label and dot colour. */
	async laneWordFacts(): Promise<LaneWordFact[]> {
		return this.page.evaluate(() => {
			interface WordNode {
				textContent: string | null;
				getAttribute(name: string): string | null;
			}
			interface RowNode {
				querySelector(selector: string): WordNode | null;
			}
			interface HeadNode {
				querySelector(selector: string): WordNode | null;
			}
			interface Fact {
				word: string;
				label: string;
				wordColour: string;
				dotColour: string;
				focusable: boolean;
			}
			const scope = globalThis as unknown as {
				document: {
					querySelector(selector: string): HeadNode | null;
					querySelectorAll(selector: string): ArrayLike<RowNode>;
				};
				getComputedStyle(node: unknown): { color: string };
			};
			const style = scope.getComputedStyle;
			const rows = Array.from(scope.document.querySelectorAll("#board-band .board-queue__row"), (row): Fact | null => {
				const word = row.querySelector(".board-lane-word");
				if (word === null) return null;
				const lane = word.getAttribute("data-lane") ?? "";
				const head = scope.document.querySelector(`.bf-lane[data-lane="${lane}"]`);
				const label = head?.querySelector(".board-lane__toggle")?.textContent ?? "";
				const dot = head?.querySelector(".bf-lane__dot") ?? null;
				return {
					word: (word.textContent ?? "").trim(),
					label,
					wordColour: style(word).color,
					dotColour: dot === null ? "" : style(dot).color,
					focusable: word.getAttribute("tabindex") !== null || row.querySelector("button .board-lane-word") !== null,
				};
			});
			return rows.filter((each): each is Fact => each !== null);
		});
	}
}

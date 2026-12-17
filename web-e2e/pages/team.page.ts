/**
 * The Team tab's round: the band (agents and queue), the roster sheet, and the ask rows.
 *
 * Locators and actions only; tests read them with Playwright's web-first expectations.
 */

import type { Locator, Page } from "@playwright/test";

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

	/** The Agents column's caption. */
	agentsCaption(): Locator {
		return this.fleet().locator('[data-column="agents"] > .bf-section__cap');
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
}

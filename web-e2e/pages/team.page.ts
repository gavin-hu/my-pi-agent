/**
 * The Team tab's round: the band (agents and queue) and the roster sheet, with no assertions.
 */

import type { Locator, Page } from "@playwright/test";

export class TeamPage {
	constructor(readonly page: Page) {}

	/** The Team tab's band. */
	band(): Locator {
		return this.page.locator("#board-band");
	}

	/** The agents column and its rows. */
	presence(): Locator {
		return this.page.locator("#board-presence");
	}

	agent(name: string): Locator {
		return this.presence().locator(".board-agent").filter({ hasText: name });
	}

	/** The Needs you column and its ask rows. */
	asks(): Locator {
		return this.page.locator("#team-asks");
	}

	queueRows(): Locator {
		return this.asks().locator(".board-queue__row");
	}

	/** The roster sheet the Agents button opens. */
	fleet(): Locator {
		return this.page.locator("#board-fleet");
	}
}

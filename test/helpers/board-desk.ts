/**
 * The Mails desk's tab, and the mail a suite files into it.
 *
 * Three suites read that tab over a real bus — its geometry, its cards column, and its place — and each of
 * them opened it the same way: click the strip, then wait for the cards column to have a row. The wait is
 * the part worth sharing, because it says *the mails panel drew a frame* rather than *a timeout passed*.
 *
 * A message is filed the same way too: from the lead, at the stamp the suite's own fixed clock names, so two
 * runs order the list the same way. `filedAt` takes that stamp rather than reading a clock, because each
 * suite keeps its own — one offsets a message by a minute to make the order it wants.
 */

import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import type { Page } from "playwright-core";
import { BOARD_PAINT_MS } from "./board-browser.ts";
import { LEAD } from "./board-fixture.ts";
import { filedBy } from "./bus.ts";

/** The mails tab, with its first frame drawn: a card row is what the column paints first. */
export async function deskPage(page: Page): Promise<Page> {
	await page.waitForSelector("#board-view-panel-mails:not([hidden]) #board-desk-cards .board-desk__card-row", {
		timeout: BOARD_PAINT_MS,
	});
	return page;
}

/** The mails tab, opened from the works it lands on. */
export async function openDesk(page: Page): Promise<Page> {
	await page.click("#board-view-mails");
	return deskPage(page);
}

/** One message as a desk suite files it: from the lead, at the stamp the suite's clock names. */
export function filedAt(now: number, fields: Parameters<typeof filedBy>[2]): BusMessage {
	return filedBy(LEAD, now, fields);
}

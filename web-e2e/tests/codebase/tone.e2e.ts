/**
 * A tone's paint: a `bf-tone--*` modifier beats the default colour of the element that wears it.
 *
 * Carries the retired browser suite `lib/surface/web/tone.test.ts`: each painted element's computed
 * colour against a probe painted `var(--token)`, in both appearances, with no hex written here.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { WEB_THEME_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";

const CHROME = findChrome();

interface Painted {
	plain: [string, string];
	warn: [string, string];
	dim: [string, string];
	success: [string, string];
}

const PAINTS = [
	{ id: "plain", token: "muted", classes: "bf-tag" },
	{ id: "warn", token: "warn", classes: "bf-tag bf-tone--warn" },
	{ id: "dim", token: "dim", classes: "bf-tag bf-tone--dim" },
	{ id: "success", token: "success", classes: "bf-live bf-tone--success" },
] as const satisfies readonly { id: keyof Painted; token: string; classes: string }[];

const PAGE = `<!doctype html><html><head><style>${WEB_THEME_CSS}\n${WEB_COMPONENTS_CSS}</style></head><body>${PAINTS.map(
	(paint) =>
		`<span id="${paint.id}" class="${paint.classes}">${paint.id}</span>` +
		`<span id="probe-${paint.id}" style="color:var(--${paint.token})">${paint.id}</span>`,
).join("")}</body></html>`;

async function painted(page: Page, appearance: "dark" | "light"): Promise<Painted> {
	return page.evaluate((theme: "dark" | "light") => {
		const dom = globalThis as unknown as {
			document: {
				documentElement: { setAttribute(name: string, value: string): void };
				querySelector(selector: string): unknown;
			};
			getComputedStyle(node: unknown): { color: string };
		};
		dom.document.documentElement.setAttribute("data-theme", theme);
		const colour = (id: string): string => {
			const node = dom.document.querySelector(`#${id}`);
			if (node === null) throw new Error(`#${id} is not on the page`);
			return dom.getComputedStyle(node).color;
		};
		return {
			plain: [colour("plain"), colour("probe-plain")],
			warn: [colour("warn"), colour("probe-warn")],
			dim: [colour("dim"), colour("probe-dim")],
			success: [colour("success"), colour("probe-success")],
		};
	}, appearance);
}

let browser: TestBrowser | undefined;
let page: Page | undefined;

describe.skipIf(CHROME === undefined)("a tone's paint (needs PI_CHROME)", () => {
	beforeAll(async () => {
		if (CHROME === undefined) return;
		browser = await launchChrome(CHROME);
		page = await browser.newPage({ viewport: { width: 640, height: 200 } });
		await page.setContent(PAGE, { waitUntil: "load" });
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await page?.close();
		await browser?.close();
	});

	for (const appearance of ["dark", "light"] as const) {
		test(`each tone paints its token, ${appearance}`, async () => {
			if (page === undefined) throw new Error("the page was not opened");
			const read = await painted(page, appearance);
			for (const paint of PAINTS) {
				expect(read[paint.id][0], `${paint.classes} in ${appearance}`).toBe(read[paint.id][1]);
			}
			expect(read.warn[0], `warn and dim are one colour in ${appearance}`).not.toBe(read.dim[0]);
			expect(read.dim[0], `dim is the default in ${appearance}`).not.toBe(read.plain[0]);
		});
	}
});

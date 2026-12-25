/**
 * The card tool's transcript block: the collapsed line's expand hint, the rows a non-list
 * action draws when expanded, and the expanded round listing reaching past the old eight-row cap.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { TailResult } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { buildRound } from "./board/round.ts";
import type { BoardDetails } from "./card/answer.ts";
import { collapsedLine, renderCardCall, resultInput } from "./render.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const ME = { id: "s1", label: "tom" };
const NOW = 1_700_000_000_000;

type CardInput = Partial<Card> & { id: string };

function card(input: CardInput): Card {
	return {
		v: 3,
		title: `Card ${input.id}`,
		lane: "backlog",
		paths: [] as string[],
		notes: [],
		notesDropped: 0,
		rev: 1,
		createdAt: NOW,
		updatedAt: NOW,
		by: "tom",
		...input,
	};
}

function draw(details: BoardDetails): string {
	const input = resultInput(details);
	if (!input) throw new Error("the action has no expanded rows");
	return new TailResult(input, theme).render(80).join("\n");
}

describe("the card block's expanded detail", () => {
	test("add draws the new card with the detail lines the model text carries", () => {
		const added = card({ id: "1", title: "Billing webhook", paths: ["src/api"] });
		const text = draw({ action: "add", me: ME, card: added });
		expect(text).toContain("#1 Billing webhook");
		expect(text).toContain("paths: src/api");
		expect(text).toContain("0 notes");
	});

	test("hand draws the card and the peers the offer reached or failed to reach", () => {
		const offered = card({ id: "2", title: "Billing webhook", paths: ["src/hand"] });
		const text = draw({
			action: "hand",
			me: ME,
			card: offered,
			delivered: ["backend"],
			failed: [{ label: "api-core", error: "inbox write failed" }],
			notListening: ["backend"],
		});
		expect(text).toContain("paths: src/hand");
		expect(text).toContain("Delivered to backend");
		expect(text).toContain("Not delivered to api-core — inbox write failed");
		expect(text).toContain("Not listening: backend");
	});

	test("sign draws the card's recorded sign", () => {
		const signed = card({
			id: "3",
			title: "Billing webhook",
			contract: {
				goal: "accept the webhook",
				acceptance: "the order lands",
				scopeOut: "no retries",
				approved: { by: "gavin", at: NOW },
			},
		});
		const text = draw({ action: "sign", me: ME, card: signed });
		expect(text).toContain("goal: accept the webhook");
		expect(text).toContain("approved: gavin");
	});

	test("sweep draws every id and reason the archive outcome carries", () => {
		const text = draw({
			action: "sweep",
			me: ME,
			archive: {
				moved: ["4"],
				already: "8",
				kept: ["5"],
				held: ["6"],
				bound: "30d",
				failed: [{ card: "7", error: "changed underneath" }],
			},
		});
		expect(text).toContain("#4 archived");
		expect(text).toContain("#8 already archived");
		expect(text).toContain("#5 kept: still waited on");
		expect(text).toContain("#6 stayed: within 30d");
		expect(text).toContain("#7 not archived — changed underneath");
	});

	test("an action with no detail beyond its line has no expanded rows", () => {
		expect(resultInput({ action: "drop", me: ME, dropped: "4" })).toBeUndefined();
	});
});

describe("the card block's collapsed line and expansion", () => {
	test("names the expand key only when the action has rows behind it", () => {
		const list: BoardDetails = {
			action: "list",
			me: ME,
			cards: [card({ id: "1" })],
			round: buildRound([card({ id: "1" })], NOW),
		};
		const hinted = collapsedLine(theme, list, 80, true);
		expect(hinted).toContain(expandHint(theme));
		expect(collapsedLine(theme, list, 80)).not.toContain(expandHint(theme));
		const dropped = collapsedLine(theme, { action: "drop", me: ME, dropped: "4" }, 80, true);
		expect(dropped).toContain(expandHint(theme));
	});

	test("marks an incomplete card call with an ellipsis", () => {
		const context = { lastComponent: undefined, argsComplete: false } as never;
		const line = renderCardCall({ action: "add", title: "Billing webhook" }, theme, context).render(80).join(" ");
		expect(line.trimEnd().endsWith("…")).toBe(true);
	});

	test("an expanded round listing draws every card past the old eight-row cap", () => {
		const cards = Array.from({ length: 12 }, (_, index) => card({ id: String(index + 1) }));
		const details: BoardDetails = { action: "list", me: ME, cards, round: buildRound(cards, NOW) };
		const text = draw(details);
		expect(text).toContain("Unassigned · 12");
		expect(text).toContain("#1 Card 1");
		expect(text).toContain("#12 Card 12");
		expect(text).not.toContain("more:");
		const input = resultInput(details);
		if (!input) throw new Error("the round listing has rows");
		for (const line of new TailResult(input, theme).render(40)) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		}
	});
});

/**
 * The served client, exercised over the fake DOM rather than by matching its source text.
 *
 * Each case drives one fragment's own behavior: a face's kind and path hints, the names a surface
 * prints, the live badge's states, the chrome's facts, the desk's read pane, and the lazy desk load.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { type FakeNode, openBoardPage, type PageHarness, sampleView } from "../../../fixtures/web-page.ts";
import { BOARD_KEY_HINTS } from "./keys.ts";

let page: PageHarness | undefined;

afterEach(() => {
	page?.restore();
	page = undefined;
});

/** Call one function the served client put on `board`. */
function call(on: PageHarness, name: string, ...args: unknown[]): unknown {
	const fn = on.board[name];
	if (typeof fn !== "function") throw new Error(`the client has no board.${name}`);
	return (fn as (...values: unknown[]) => unknown).apply(on.board, args);
}

/** A fixed epoch so the suite never reads the wall clock. */
const NOW = 1_700_000_000_000;

describe("the served board client", () => {
	test("loads the Works client without the Mails desk, and the desk on demand", () => {
		page = openBoardPage();
		expect(typeof page.board.cardNode).toBe("function");
		expect(page.board.renderDesk).toBeUndefined();
		page.loadDesk();
		expect(typeof page.board.renderDesk).toBe("function");
	});

	test("draws the card face's kind label with its breaking marker inside it", () => {
		page = openBoardPage();
		const label = call(page, "kindLabel", { type: "bug", breaking: true }) as FakeNode;
		expect(label.className).toContain("bf-row__kind");
		expect(label.textContent).toBe("bug \u00b7 breaking");
		expect(label.querySelector(".bf-row__breaking")?.textContent).toBe("breaking");
	});

	test("gives a card's path hint its whole value on hover", () => {
		page = openBoardPage();
		page.board.view = sampleView({
			lanes: [
				{
					key: "execute",
					label: "Execute",
					empty: "nothing here",
					role: "active",
					order: 2,
					ownerless: false,
					terminal: false,
					pulled: true,
					count: 1,
					cards: [],
				},
			],
		});
		const longPath = "src/a/very/long/path/that/needs/the/whole/hover/to/read.ts";
		const card = {
			id: "4",
			rev: 1,
			lane: "execute",
			title: "Patch the gateway",
			type: "feature",
			priority: "normal",
			paths: [longPath],
			notes: [],
			updatedAt: NOW,
		};
		const node = call(page, "cardNode", card, undefined) as FakeNode;
		const hint = node.querySelector(".board-row__paths li span");
		expect(hint?.title).toBe(longPath);
	});

	test("prints a session's team word and keeps the bus address on the hover when they differ", () => {
		page = openBoardPage();
		const view = sampleView({
			teammates: [{ id: "s1", label: "kate", name: "gavin", state: "live" }],
		});
		const owner = { id: "s1", label: "kate" };
		expect(call(page, "nameOf", view, owner)).toBe("gavin");
		expect(call(page, "addressOf", view, owner)).toBe("kate");
		expect(call(page, "addressed", view, owner)).toBe("gavin (kate)");
	});

	test("speaks a group's activity word with the age the stamp carries, never a for-age phrase", () => {
		page = openBoardPage();
		const stamp = page.document.createElement("span");
		stamp.setAttribute("data-at", String(NOW - 60_000));
		const group = page.document.createElement("span");
		group.setAttribute("data-at-label", "working {age}");
		group.appendChild(stamp);
		call(page, "speak", group);
		expect(group.title).toMatch(/^working /);
		expect(group.title).not.toContain("for");
		expect(group.getAttribute("aria-label")).toBe(group.title);
		expect(call(page, "wordOf", { working: true, turnAt: NOW - 60_000, state: "live" })).toEqual({
			word: "working",
			at: NOW - 60_000,
			wording: "working {age}",
		});
		expect(call(page, "wordOf", { working: false, state: "quiet", seen: NOW - 60_000 })).toEqual({
			word: "quiet",
			at: NOW - 60_000,
			wording: "quiet {age}",
		});
	});

	test("paints the toolbar's subject, the footer's refused files and the tab's key hint", () => {
		page = openBoardPage();
		const view = sampleView({
			repo: "my-pi-agent",
			root: "/repo",
			skipped: [{ file: "0004.json", why: "bad JSON" }],
			where: "~/.pi/board",
		});
		page.document.documentElement.setAttribute("data-view", "works");
		call(page, "renderChrome", view);
		const repo = page.document.getElementById("board-repo");
		expect(repo.textContent).toBe("my-pi-agent");
		expect(repo.title).toBe("/repo");
		const where = page.document.getElementById("board-where");
		expect(where.textContent).toContain("1 file could not be read");
		expect(where.title).toContain("0004.json (bad JSON)");
		expect(page.document.getElementById("board-keys-hint").textContent).toBe(BOARD_KEY_HINTS.works);
		page.document.documentElement.setAttribute("data-view", "mails");
		call(page, "renderChrome", view);
		expect(page.document.getElementById("board-keys-hint").textContent).toBe(BOARD_KEY_HINTS.mails);
	});

	test("paints the live badge's four states and offers the reload only when the stream is dead", () => {
		page = openBoardPage();
		const badge = page.board.liveBadge as {
			paint(state: string): void;
			present(): boolean;
			state(): string;
		};
		const chip = page.document.getElementById("board-status");
		const reload = page.document.getElementById("reload-hint");
		reload.hidden = true;
		badge.paint("live");
		expect(chip.title).toBe("connected \u2014 frames arriving");
		expect(reload.hidden).toBe(true);
		badge.paint("reconnecting");
		expect(chip.title).toBe("reconnecting \u2014 retrying the stream");
		badge.paint("dead");
		expect(chip.title).toBe("offline \u2014 reload, or run /board again");
		expect(reload.hidden).toBe(false);
		expect(badge.state()).toBe("dead");
	});

	test("keys labels without inheriting a prototype member", () => {
		page = openBoardPage();
		const map = call(page, "labelMap") as Record<string, unknown>;
		expect(Object.getPrototypeOf(map)).toBeNull();
		expect(map.constructor).toBeUndefined();
		expect(map.toString).toBeUndefined();
	});

	test("draws a caption's dot and spoken count, and a decision row's tone", () => {
		page = openBoardPage();
		const caption = call(page, "captionOf", "Waiting", 2, "ask", 3) as FakeNode;
		expect(caption.querySelector(".bf-lane__dot")?.textContent).toBe("\u25a0");
		expect(caption.getAttribute("aria-label")).toBe("Waiting, 2 of 3 asks");
		const view = sampleView({
			total: 1,
			lanes: [
				{
					key: "execute",
					label: "Execute",
					empty: "nothing here",
					role: "active",
					order: 2,
					ownerless: false,
					terminal: false,
					pulled: true,
					count: 1,
					cards: [],
				},
			],
		});
		const card = { id: "4", rev: 1, lane: "execute", title: "Patch", owner: { id: "s1", label: "gavin" } };
		const entry = { card, kind: "approval", why: "approve it", at: NOW, wording: "approval {age}" };
		const column = call(page, "activeColumn", view, [entry], "", false) as {
			build(slot: FakeNode): void;
		};
		const slot = page.document.createElement("div");
		column.build(slot);
		const row = slot.querySelector(".board-queue__row");
		expect(row?.getAttribute("data-tone")).toBe(call(page, "decisionTone", "approval") as string);
	});

	test("draws the desk's read pane with every path named and the recipient's address on the hover", () => {
		page = openBoardPage();
		page.loadDesk();
		const view = sampleView({
			teammates: [{ id: "s1", label: "kate", name: "gavin", state: "live" }],
		});
		const person = { id: "s1", label: "kate" };
		const message = {
			id: "m1",
			kind: "message",
			from: person,
			to: [person],
			text: "please look\nwith details",
			at: NOW,
			owed: "read",
			paths: ["a.ts", "b.ts"],
		};
		const thread = { key: "none", messages: [message], owed: 0, newest: NOW };
		const slot = page.document.createElement("div");
		call(page, "fillRead", slot, view, thread);
		const paths = slot.querySelectorAll(".board-desk__paths li").map((node) => node.textContent);
		expect(paths).toEqual(["a.ts", "b.ts"]);
		expect(slot.querySelector(".board-mail__to")?.title).toBe("Addressed to gavin (kate).");
	});

	test("names a renamed sender's hover as from, and a recipient's as addressed to", () => {
		page = openBoardPage();
		page.loadDesk();
		const view = sampleView({
			teammates: [
				{ id: "s1", label: "kate", name: "gavin", state: "live" },
				{ id: "s2", label: "sam", name: "sofia", state: "live" },
			],
		});
		const sender = { id: "s1", label: "kate" };
		const recipient = { id: "s2", label: "sam" };
		const message = {
			id: "m2",
			kind: "message",
			from: sender,
			to: [recipient],
			text: "hello",
			at: NOW,
			owed: "read",
		};
		const thread = { key: "none", messages: [message], owed: 0, newest: NOW };
		const slot = page.document.createElement("div");
		call(page, "fillRead", slot, view, thread);
		expect(slot.querySelector(".board-mail__from")?.title).toBe("From gavin (kate).");
		expect(slot.querySelector(".board-mail__to")?.title).toBe("Addressed to sofia (sam).");
	});
});

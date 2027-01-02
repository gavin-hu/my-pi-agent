/**
 * The board chrome's browser journeys: the stream state, the tab address, the keys sheet, the
 * lane-head counts and the lane foot after a frame.
 *
 * Carries the kept browser cases of the retired view suites `chrome.test.ts`, `tabs.test.ts`,
 * `header-behaviour.test.ts`, `lane-heads.test.ts` and `foot.test.ts`. Their static geometry and
 * theme paint map to the team visual matrix, and their pure CSS/markup claims live in the view
 * Bun suites.
 */

import { beforeEach, describe, expect, test } from "../../../fixtures/test.ts";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/board/round.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../../fixtures/board.ts";
import { LEAD, seedWorkingBoard, untouchedExecution } from "../../../fixtures/board-fixture.ts";
import { TeamPage } from "../../../pages/team.page.ts";

/** A long paint budget, kept for the browser-geometry waits the old suites held. */
const PAINT_MS = 10_000;

describe("the board chrome — chrome, tabs, header-behaviour, lane-heads and foot", () => {
	let session: TeamBoardSession;

	describe("a dropped stream", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/document",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("offers the one action it leaves, and names the state", async () => {
			const board = session.page;
			// A stream that is arriving offers no reload: the page it drew is still true.
			await expect(board.status()).toContainText("live");
			// The visible suffix is the frame's age alone; the hover names what the state means.
			await expect(board.status()).toHaveAttribute("title", /connected \u2014 (frames arriving|last frame .* ago)/);
			await expect(board.reloadHint()).toBeHidden();
			await expect(board.status()).toHaveClass(/bf-tone--success/);

			await session.stop();
			// A stream that did not come back is where the page stops being true: the chip ends
			// at `offline` in the danger tone and the reload appears beside it.
			await expect(board.reloadHint()).toBeVisible({ timeout: PAINT_MS });
			await expect(board.status()).toContainText("offline");
			await expect(board.status()).toHaveAttribute("title", /^offline \u2014 reload/);
			await expect(board.status()).toHaveClass(/bf-tone--danger/);
			await expect(board.reloadHint()).toHaveText("⟳reload");
			await expect(board.reloadHint()).toHaveAttribute("title", "Run /board again if this does not clear");
		});
	});

	describe("the meter's tab", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/document",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("is shown on the works and absent on the mails desk", async () => {
			const board = session.page;
			await expect(board.progress()).toBeVisible();
			const max = Number(await board.progress().getAttribute("aria-valuemax"));
			expect(max, "the fixture's board is large enough for the meter to draw").toBeGreaterThanOrEqual(3);
			await board.switchView("mails");
			await expect(board.progress()).toBeHidden();
			await board.switchView("works");
			await expect(board.progress()).toBeVisible();
		});
	});

	describe("the roster sheet's keys", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/roster-keys",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("keeps the board's own keys out of the sheet, and w closes it", async () => {
			const board = session.page;
			const team = new TeamPage(board.page);
			await board.press("w");
			await expect(team.rosterSheet()).toBeVisible();

			await board.press("t");
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(team.rosterSheet()).toBeVisible();

			await board.press("/");
			await expect(board.filterDialog()).toBeHidden();
			await board.press("?");
			await expect(board.keysSheet()).toBeHidden();
			await board.press("j");
			await expect(board.focused()).toHaveClass(/board-dialog__panel/);

			await board.press("w");
			await expect(team.rosterSheet()).toBeHidden();
			await expect(team.presence()).toHaveAttribute("aria-expanded", "false");
		});
	});

	describe("the lane picker on a narrow window", () => {
		test("hides with the empty board and the no-match state, and returns with the board", async () => {
			const empty = await openTeamBoard({ now: () => NOW, seed: async () => {} });
			const emptyBoard = empty.page;
			await emptyBoard.setViewport(760, 900);
			await expect(emptyBoard.page.locator("#board-no-cards")).toBeVisible();
			await expect(emptyBoard.picker()).toBeHidden();
			await empty.close();

			const session = await openTeamBoard({ now: () => NOW, seed: seedWorkingBoard });
			const board = session.page;
			await board.setViewport(760, 900);
			await expect(board.picker()).toBeVisible();
			await board.typeFilter("zzzznomatch");
			await expect(board.page.locator("#board-no-cards")).toBeVisible();
			await expect(board.picker()).toBeHidden();
			await board.clearFilter();
			await expect(board.picker()).toBeVisible();
			await session.close();
		});
	});

	describe("the footer's key hint", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/document",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("names the tab's keys, and swaps them with the tab", async () => {
			const board = session.page;
			await expect(board.keysHint()).toHaveText("j/k walk · Enter open · / filter · t next tab · ? keys");
			await board.switchView("mails");
			await expect(board.keysHint()).toHaveText("h/l panes · j/k walk · Enter open · / filter · ? keys");
			await board.switchView("works");
			await expect(board.keysHint()).toHaveText("j/k walk · Enter open · / filter · t next tab · ? keys");
		});

		test("hides the hint below the shell's 860 floor", async () => {
			const board = session.page;
			await expect(board.keysHint()).toBeVisible();
			await board.setViewport(760, 900);
			await expect(board.keysHint()).toBeHidden();
			await board.setViewport(1280, 900);
			await expect(board.keysHint()).toBeVisible();
		});
	});

	describe("the window's address", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/repos/abc123/team",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("opens the Mails tab a ?view=mail link names, and writes the tab's own name back", async () => {
			const board = await session.tab(`${session.url}&view=mail`);
			// The panel, the strip and the document: the three places a tab is written down.
			await expect(board.viewPanel("mails")).toBeVisible();
			await expect(board.viewPanel("works")).toBeHidden();
			await expect(board.viewTab("mails")).toHaveAttribute("aria-selected", "true");
			// `mail` was the tab's address before #1689; the tab it names is `mails`, and the client
			// says so in the address a reader copies rather than leaving the old word behind.
			expect(board.urlParam("view")).toBe("mails");
		});

		test("opens the works with the roster sheet over it for a ?view=roster link", async () => {
			const board = await session.tab(`${session.url}&view=roster`);
			const team = new TeamPage(board.page);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(board.urlParam("view")).toBe("works");
			await expect(board.rosterSheet()).toBeVisible();
			await expect(team.agents().first()).toBeVisible();
			// The sheet's count and the line that opens it are one fact: this seeded board holds
			// cards but has nobody on the bus, so the line says so and the sheet prints no count.
			await expect(team.presence()).toHaveText("nobody here");
			await expect(team.rosterCount()).toHaveText(/^\s*$/);
		});

		test("opens the works a ?view=cards link named, and rewrites the address to the tab's own name", async () => {
			const board = await session.tab(`${session.url}&view=cards`);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(board.urlParam("view")).toBe("works");
		});

		test("answers an address naming no tab with the works", async () => {
			const board = await session.tab(`${session.url}&view=elsewhere`);
			await expect(board.viewPanel("works")).toBeVisible();
			await expect(board.viewPanel("mails")).toBeHidden();
			await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
			expect(board.urlParam("view")).toBe("works");
		});

		test("writes the tab a reader switches to into the address, so the link they copy opens it", async () => {
			const board = session.page;
			// A bare address is written down as the tab it opened, which is the same rule from the
			// other side: the page always says which of its two tabs a reader is looking at.
			expect(board.urlParam("view")).toBe("works");
			await board.switchView("mails");
			await expect(board.viewPanel("mails")).toBeVisible();
			expect(board.urlParam("view")).toBe("mails");
		});
	});

	describe("the card dialog's keys", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/head",
		};

		beforeEach(async () => {
			session = await openTeamBoard({ display });
		});

		test("reports the key sheet's state on the button that opens it", async () => {
			const board = session.page;
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "false");
			await board.keysOpen().click();
			await expect(board.keysSheet()).toBeVisible();
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "true");
			await board.press("Escape");
			await expect(board.keysOpen()).toHaveAttribute("aria-expanded", "false");
		});
	});

	describe("the lane head on the served page", () => {
		const display = {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/board/lane-heads",
		};

		beforeEach(async () => {
			session = await openTeamBoard({
				display,
				now: () => NOW,
				seed: seedWorkingBoard,
			});
		});

		test("counts the pens a pulled lane waits on, and says when it is at its cap", async () => {
			// One more card claimed, with no contract yet, fills plan to its own cap of three: the
			// pill has to say so, or 3/3 reads exactly like 1/3.
			const filled = await session.store.create({ title: "Filled to the cap", paths: [] }, LEAD, session.now());
			await session.mutate(filled.id, { kind: "claim" }, LEAD, session.now());
			const board = session.page;
			await expect(board.laneCount("plan")).toHaveAttribute("data-tone", "warn");
			// The debt is counted from each card's own sentence, so the head and the rows cannot
			// disagree about who owes a pen.
			await expect(board.laneSigns("plan")).toHaveText(/^\u00b7 [1-9]\d* to sign$/);
			await expect(board.laneHeading("plan")).toHaveAttribute("aria-label", /, \d+ waiting on a signature$/);
			// At the cap the count wears warn; a lane owing nothing says nothing rather than "0 to sign".
			await expect(board.laneSigns("backlog")).toHaveAttribute("hidden", "");
		});

		test("states the pool's split and what a sweep can take, and speaks both", async () => {
			// The frame is injected rather than seeded: the clauses only read `view.round`, and the
			// branch this proves is the drawing, not the round. Two pools and three sweepable cards.
			const board = session.page;
			const read = await board.injectRound({ ready: 2, shelved: 1, archivable: 3 });
			// The pool's remainder is arithmetic the page can do, so the frame stopped sending it.
			expect(read.hasUnassigned, "the frame sends no unassigned group").toBe(false);
			// And the fixture the page painted had to be replaced, or only the silent half would run.
			expect(read.shelved, "the injected frame parks a pool card").toBe(1);
			expect(read.archivable, "the injected frame finishes cards nobody waits on").toBe(3);
			for (const lane of read.lanes) {
				expect(lane.split, `${lane.key} has a split span`).not.toBeNull();
				expect(lane.sweep, `${lane.key} has a sweep span`).not.toBeNull();
				// Neither clause speaks over a lane it does not judge.
				if (lane.key !== "backlog") expect(lane.split?.hidden, `${lane.key} states no pool`).toBe(true);
				if (lane.key !== "done") expect(lane.sweep?.hidden, `${lane.key} is not swept`).toBe(true);
			}
			const backlog = read.lanes.find((lane) => lane.key === "backlog");
			const split = [read.ready > 0 ? `${read.ready} ready` : "", read.shelved > 0 ? `${read.shelved} shelved` : ""]
				.filter((said) => said !== "")
				.join(", ");
			// The head prints exactly the groups the frame carries, and says nothing where they are empty.
			if (split === "") expect(backlog?.split?.hidden, "an empty pool states nothing").toBe(true);
			else expect(backlog?.split?.text ?? "", "the pool states its own split").toContain(split);
			const done = read.lanes.find((lane) => lane.key === "done");
			if (read.archivable === 0) expect(done?.sweep?.hidden, "nothing to sweep states nothing").toBe(true);
			else
				expect(done?.sweep?.text ?? "", "done states what a sweep may take").toContain(`${read.archivable} to sweep`);
			// And the spoken label carries the same words the head draws, not a second account of them.
			if (split !== "") expect(backlog?.label ?? "").toContain(split);
			if (read.archivable > 0) expect(done?.label ?? "").toContain(`${read.archivable} to sweep`);
		});
	});

	describe("a lane's foot", () => {
		beforeEach(async () => {
			session = await openTeamBoard({
				seed: async (store, at) => {
					await seedWorkingBoard(store, at);
					// A claimed card that has gone quiet past the bound: the one fault a foot raises.
					await untouchedExecution(store, { label: LEAD.label }, at - UNTOUCHED_MS - 6 * 60_000);
				},
			});
		});

		test("says what is wrong with the lane, and stays quiet about a healthy one", async () => {
			const board = session.page;
			await expect(board.laneFoot("execute")).toContainText(/\d+ stranded/);
			// The pool is a pool: its count is the head's, and unowned cards are not a fault.
			await expect(board.laneFoot("backlog")).toBeHidden();
		});

		test("a lane with nothing wrong draws no paragraph, rather than an empty one", async () => {
			const board = session.page;
			await expect(board.laneFoot("execute")).toContainText(/\d+ stranded/);
			expect(await board.hiddenLaneFeet().count()).toBeGreaterThan(0);
		});

		test("the foot is painted after a frame, not only on the first one", async () => {
			const board = session.page;
			const foot = board.laneFoot("execute");
			await expect(foot).toContainText(/\d+ stranded/);
			const before = await foot.textContent();
			const stranded = Number(/(\d+) stranded/.exec(before ?? "")?.[1] ?? "0");
			expect(stranded).toBeGreaterThan(0);
			// A later write lands another frame (the new card becomes visible), and the foot is still
			// painted from that frame rather than only from the first.
			await session.store.create({ title: "After the first frame", paths: [] }, LEAD, session.now());
			await expect(board.cardInLane("backlog", "After the first frame")).toBeVisible();
			await expect(foot).toContainText(`${stranded} stranded`);
		});
	});
});

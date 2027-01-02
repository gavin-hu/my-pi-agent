/**
 * The Team tab's round in headless Chrome: its ink, the Agents column's facts, the other
 * machines, a session's name, a card's holder, a presented ask, and the ask band's rows.
 *
 * Carries the behaviour cases of the retired `web-e2e/tests/team/team.e2e.ts`. Static geometry and
 * type are owned by the team visual matrix (`team-board` / `team-desk`, 390, 900 and 1280, dark and
 * light); the pure markup/CSS wording contracts lifted here live in the team view's Bun suites
 * (`page.test.ts`, `chrome.test.ts`, `face.test.ts`).
 *
 * One browser is shared by the file; every case gets its own freshly seeded board and page over
 * the worker mount, and a temp bus directory of its own reset after the case.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, tempDir, test } from "../../../fixtures/test.ts";
import type { Actor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import {
	BUS_DIR_NAME,
	HOSTS_DIR_NAME,
	MAIL_DIR_NAME,
	MEMBERS_DIR_NAME,
	storedName,
} from "@gavin-hu/pi-bytefly-team/extensions/team/session/layout.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly-team/extensions/team/session/roster.ts";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/board/round.ts";
import { NOW, openTeamBoard, type PageDisplay, type TeamBoardSession } from "../../../fixtures/board.ts";
import {
	advance,
	CORE,
	LEAD,
	seedWorkingBoard,
	TEST_CONTRACT,
	untouchedExecution,
} from "../../../fixtures/board-fixture.ts";
import { filedBy, landMessage, writeBusRecord } from "../../../fixtures/bus.ts";
import { DeskPage } from "../../../pages/desk.page.ts";
import { TeamPage } from "../../../pages/team.page.ts";

/** The roster the team ink cases draw: peers and the lead-bearing session, besides the cards' owners. */
const INK_ROSTER = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	{ id: "s-core", label: "billing-core-renamed", mode: "tui", lastSeen: now - 5_000, mail: 0 },
	{ id: "s-lead", label: "billing-lead", mode: "tui", lastSeen: now, mail: 0 },
];

const INK_DISPLAY: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/team-ink",
};

describe("the Team tab in headless Chrome", () => {
	describe("the Team tab's ink", () => {
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard({
				now: () => NOW,
				seed: seedWorkingBoard,
				roster: INK_ROSTER,
				names: new Map([["billing-peer", "tom"]]),
				display: INK_DISPLAY,
			});
		});

		test("titles the band for its reader: the seat's session reads Needs you, every other Waiting", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.queueCaption()).toBeVisible();
			const read = await team.bandCaptionsForSeats("s-lead", [undefined, "s-lead", "s-peer"]);
			const [unnamed, holder, other] = read;
			expect(unnamed).toContain("Waiting");
			expect(holder).toContain("Needs you");
			expect(other).toContain("Waiting");
		});
	});

	describe("the Agents column's own facts", () => {
		const ROW: Actor = { id: "s-lead", label: "ops-lead" };
		const PEER: Actor = { id: "s-peer", label: "ops-peer" };
		const roster = (now: number): RosterSession[] => [
			{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
			{ id: "s-core", label: "ops-core", mode: "tui", lastSeen: now - 5_000, mail: 0 },
			{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
		];
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard({
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
				display: {
					repo: "my-pi-agent",
					root: "/Users/someone/my-pi-agent",
					where: "~/.pi/agent/board/roster",
				},
			});
		});

		test("says what a parked card waits on, and says nothing for a card that is only unsigned", async () => {
			const why = "the schema owner has not answered the retry question";
			const parked = await session.store.create({ title: "Parked on a decision", paths: [] }, ROW, NOW);
			await session.mutate(parked.id, { kind: "claim" }, ROW, NOW);
			await session.mutate(parked.id, { kind: "move", lane: "blocked", why, reason: "judgment" }, ROW, NOW);
			const team = new TeamPage(session.page.page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			await expect(team.missionWhy()).toBeVisible();
			const lines = await team.missionLines();
			expect(lines.filter((line) => line.why !== "")).toEqual([{ lane: "blocked", why }]);
		});

		test("names two sessions whose cards walk the same paths, on both rows", async () => {
			const mine = await session.store.create({ title: "Surface table", paths: ["lib/surface"] }, ROW, NOW);
			await session.mutate(mine.id, { kind: "claim" }, ROW, NOW);
			const theirs = await session.store.create({ title: "Web under it", paths: ["lib/surface/web"] }, ROW, NOW);
			await session.mutate(theirs.id, { kind: "claim" }, PEER, NOW);
			const team = new TeamPage(session.page.page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			await expect(team.overlapTags()).toHaveCount(2);
			const chips = await team.overlapTitles();
			const named = chips.filter((title) => title.includes("#" + mine.id) || title.includes("#" + theirs.id));
			expect(named.length).toBe(2);
			expect(named.some((title) => title.includes("#" + theirs.id))).toBe(true);
			expect(named.some((title) => title.includes("#" + mine.id))).toBe(true);
		});

		test("lists sessions only: a machine is a line under the roster, never a row", async () => {
			const team = new TeamPage(session.page.page);
			await team.openRoster();
			await expect(team.agents().first()).toBeVisible();
			await expect(team.hostRows()).toHaveCount(0);
			await expect(team.rosterElsewhere()).toHaveCount(0);
		});

		test("reports the sheet's state on the button that opens it", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.presence()).toHaveAttribute("aria-expanded", "false");
			await team.openRoster();
			await expect(team.rosterSheet()).toBeVisible();
			await expect(team.presence()).toHaveAttribute("aria-expanded", "true");
			await team.closeRoster();
			await expect(team.presence()).toHaveAttribute("aria-expanded", "false");
		});
	});

	describe("the Team tab's other machines", () => {
		const HERE = "aaaaaaaaaaaaaaa1";
		const STUDIO = "bbbbbbbbbbbbbbb2";
		const RIG = "ccccccccccccccc3";
		const HOUR = 60 * 60 * 1_000;
		const BUS_NOW = 1_700_000_000_000;
		let session: TeamBoardSession;

		function busWithStudio(now: number): { root: string; bus: string } {
			const root = tempDir("web-e2e-machines-");
			const bus = join(root, BUS_DIR_NAME);
			mkdirSync(join(bus, MEMBERS_DIR_NAME), { recursive: true });
			mkdirSync(join(bus, MAIL_DIR_NAME), { recursive: true });
			mkdirSync(join(bus, HOSTS_DIR_NAME), { recursive: true });
			writeFileSync(
				join(bus, MEMBERS_DIR_NAME, "s-there.json"),
				JSON.stringify({
					id: "s-there",
					label: "billing-api",
					mode: "tui",
					pid: 0,
					cwd: "/repo",
					repoRoot: "/repo",
					startedAt: now - 600_000,
					lastSeen: now - 60_000,
					host: STUDIO,
					watching: { armed: true, wake: true },
				}),
			);
			writeFileSync(
				join(bus, HOSTS_DIR_NAME, `${STUDIO}.json`),
				JSON.stringify({ host: STUDIO, name: "studio", lastSeen: now - 3 * HOUR }),
			);
			writeFileSync(
				join(bus, HOSTS_DIR_NAME, `${RIG}.json`),
				JSON.stringify({ host: RIG, name: "rig", lastSeen: now - 2 * HOUR }),
			);
			return { root, bus };
		}

		beforeEach(async () => {
			const built = busWithStudio(BUS_NOW);
			session = await openTeamBoard({
				now: () => BUS_NOW,
				seed: seedWorkingBoard,
				bus: built.bus,
				host: HERE,
			});
		});

		test("says which machine a session is on, and keeps the machine off the roster", async () => {
			const team = new TeamPage(session.page.page);
			await team.openRoster();
			const api = team.agent("billing-api");
			await expect(api).toBeVisible();
			await expect(api).toContainText("on studio");
			await expect(team.agents().filter({ hasText: "another machine" })).toHaveCount(0);
			await expect(team.hostRows()).toHaveCount(0);
			await expect(team.rosterElsewhere()).toBeVisible();
			await expect(team.rosterElsewhere()).toContainText("rig");
			const elsewhere = await team.rosterElsewhere().textContent();
			expect(elsewhere ?? "").toMatch(/\d/);
		});
	});

	describe("a session's name, on every surface that prints one", () => {
		const NAME = "kate";
		const ADDRESS = CORE.label;
		let session: TeamBoardSession;

		beforeEach(async () => {
			const busRoot = tempDir("web-e2e-names-");
			writeBusRecord(busRoot, { id: String(LEAD.id ?? LEAD.label), label: LEAD.label, lastSeen: NOW });
			writeBusRecord(busRoot, { id: String(CORE.id ?? CORE.label), label: ADDRESS, lastSeen: NOW });
			const message = filedBy(LEAD, NOW - 60_000, {
				id: "m-hand",
				to: CORE.id ?? ADDRESS,
				toLabel: ADDRESS,
				kind: "handoff",
				text: "the gateway is yours",
			});
			await landMessage(busRoot, message, NOW - 60_000);
			session = await openTeamBoard({
				now: () => NOW,
				seed: async (store, at) => {
					await seedWorkingBoard(store, at);
					const card = await store.create({ title: "Claimed by name", paths: ["src/named"] }, LEAD, at);
					const claimed = await store.mutate(card.id, { kind: "claim" }, { label: NAME }, at);
					if (!claimed.ok) throw new Error(claimed.error);
				},
				names: new Map([[ADDRESS, NAME]]),
				bus: busRoot,
			});
		});

		test("draws the card dialog's holder the same way", async () => {
			const board = session.page;
			await expect(board.cardTitle("Billing webhook accepts orders")).toBeVisible();
			await board.openFirstCardIn("execute");
			await expect(board.dialog()).toBeVisible();
			const owner = board.dialogOwner();
			await expect(owner).toContainText(NAME);
			await expect(owner).not.toContainText(ADDRESS);
			await expect(board.dialogOwnerAddress()).toHaveAttribute("title", new RegExp(ADDRESS));
			await board.press("Escape");
			await expect(board.dialog()).toBeHidden();
		});

		test("names the mail's recipient by the team's name, and keeps the address on its hover", async () => {
			const board = session.page;
			const desk = new DeskPage(board.page);
			await board.switchView("mails");
			await expect(board.viewPanel("mails")).toBeVisible();
			await expect(desk.visibleList()).toBeVisible();
			const thread = desk.thread("none");
			await expect(thread).toBeAttached();
			await thread.click();
			const to = desk.mailTo();
			await expect(to).toBeVisible();
			await expect(to).toHaveText(NAME);
			await expect(to).toHaveAttribute("title", `Addressed to ${NAME} (${ADDRESS}).`);
			await expect(desk.mailFrom()).toHaveText(LEAD.label);
		});

		test("names the session on the presence hover too", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.presence()).toHaveAttribute("title", new RegExp(NAME));
			await expect(team.presence()).not.toHaveAttribute("title", new RegExp(ADDRESS));
		});
	});

	describe("a card's holder, as the roster names it", () => {
		const NAME = "tom";
		const roster = (at: number): RosterSession[] => [
			{ id: "s-tom", label: "billing-core", mode: "tui", lastSeen: at, turnAt: at, mail: 0 },
			{ id: "s-sam", label: "ops-dead", mode: "tui", lastSeen: at - 5_000, pid: 999_999_998, mail: 0 },
		];
		const names = new Map([
			["billing-core", NAME],
			["ops-dead", "sam"],
		]);
		let session: TeamBoardSession;
		let seeded = { quiet: "", signing: "", dead: "" };

		beforeEach(async () => {
			seeded = { quiet: "", signing: "", dead: "" };
			session = await openTeamBoard({
				now: () => NOW,
				roster,
				names,
				seed: async (store, at) => {
					const quiet = await untouchedExecution(store, { label: NAME }, at - UNTOUCHED_MS - 6 * 60_000);
					const record = "~/.pi/agent/plans/8872d3adda0e/signed.md";
					const plan = await store.create({ title: "Contract nobody read", paths: ["src/plan"] }, LEAD, at);
					const owner = { label: NAME };
					const claimed = await store.mutate(plan.id, { kind: "claim" }, owner, at);
					if (!claimed.ok) throw new Error(claimed.error);
					const contract = await store.mutate(
						plan.id,
						{ kind: "contract", artifact: { record }, ...TEST_CONTRACT },
						owner,
						at + 1,
					);
					if (!contract.ok) throw new Error(contract.error);
					const gone = await store.create({ title: "Held by a dead name", paths: ["src/dead"] }, LEAD, at);
					const held = await store.mutate(gone.id, { kind: "claim" }, { label: "sam" }, at);
					if (!held.ok) throw new Error(held.error);
					seeded = { quiet: quiet.id, signing: plan.id, dead: gone.id };
				},
			});
		});

		test("does not chase a holder the page knows by name, and draws the row's state beside it", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.askRow(seeded.signing)).toBeVisible();
			const seen = await team.readAsks();
			expect(seen.find((row) => row.card === seeded.signing)?.dot).toBe("live");
			expect(seen.map((row) => row.card)).not.toContain(seeded.quiet);
			expect(seen.map((row) => row.card)).toContain(seeded.signing);
			await expect(team.askRow(seeded.quiet)).toHaveCount(0);
		});

		test("frees a card held by a name whose process is dead, and says so in that word", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.askRow(seeded.dead)).toBeVisible();
			const seen = await team.readAsks();
			expect(seen.map((row) => row.card)).toContain(seeded.dead);
			expect(seen.find((row) => row.card === seeded.dead)?.said).toBe("sam is not running \u2014 the card is free");
		});
	});

	describe("a presented card's ask row", () => {
		const HOLDER: Actor = { id: "s-holder", label: "billing-core" };
		const SENTENCE = "presented by billing-core \u2014 a person signs";
		let planned = "";
		let executing = "";
		let session: TeamBoardSession;

		beforeEach(async () => {
			planned = "";
			executing = "";
			session = await openTeamBoard({
				now: () => NOW,
				seed: async (store, now) => {
					const card = await store.create({ title: "Presented for approval", paths: ["src/plan"] }, HOLDER, now);
					planned = String(card.id);
					const artifact = { record: `${card.id}.md` };
					const claim = await store.mutate(card.id, { kind: "claim" }, HOLDER, now);
					if (!claim.ok) throw new Error(claim.error);
					const contract = await store.mutate(card.id, { kind: "contract", artifact, ...TEST_CONTRACT }, HOLDER, now);
					if (!contract.ok) throw new Error(contract.error);
					const asked = await store.mutate(card.id, { kind: "present", sign: "approve", artifact }, HOLDER, now);
					if (!asked.ok) throw new Error(asked.error);
					const running = await store.create(
						{ title: "Presented for its spot-check", paths: ["src/run"] },
						HOLDER,
						now,
					);
					executing = String(running.id);
					await advance(store, running.id, "execute", { owner: HOLDER }, now);
					const reviewed = await store.mutate(running.id, { kind: "present", sign: "review" }, HOLDER, now);
					if (!reviewed.ok) throw new Error(reviewed.error);
				},
			});
		});

		test("prints the reason's sentence in both lanes a request is made in", async () => {
			const team = new TeamPage(session.page.page);
			for (const id of [planned, executing]) {
				await expect(team.askRow(id), `the column drew no ask about card ${id}`).toBeVisible();
				await expect(team.askPill(id), `pill for card ${id}`).toHaveText("presented");
				await expect(team.askWhy(id), `sentence for card ${id}`).toHaveText(SENTENCE);
				await expect(team.askWhy(id), `hover for card ${id}`).toHaveAttribute("title", SENTENCE);
			}
		});

		test("prints no ask row an object", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.queueRows().first()).toBeVisible();
			const said = await team.queueWhyTexts();
			expect(said.length).toBeGreaterThan(0);
			expect(said.filter((text) => text.includes("[object Object]"))).toEqual([]);
			expect(said.filter((text) => text.trim() === "")).toEqual([]);
		});
	});

	describe("the Needs you column", () => {
		const roster = (now: number): RosterSession[] => [
			{ id: "s-lead", label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-core", label: "billing-core", mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-gone", label: "ops-gone", mode: "tui", lastSeen: now - 5_000, pid: 999_999_998, mail: 0 },
		];

		async function unreadContract(session: TeamBoardSession, index: number): Promise<void> {
			const owner: Actor = { id: "s-unread-" + index, label: "unread-" + index };
			const record = "~/.pi/agent/plans/8872d3adda0e/unread-" + index + ".md";
			const card = await session.store.create(
				{ title: "Unread contract " + index, paths: ["src/unread"] },
				LEAD,
				NOW + index,
			);
			const claim = await session.store.mutate(card.id, { kind: "claim" }, owner, NOW + index);
			if (!claim.ok) throw new Error(claim.error);
			const contract = await session.store.mutate(
				card.id,
				{ kind: "contract", artifact: { record }, ...TEST_CONTRACT },
				owner,
				NOW + index,
			);
			if (!contract.ok) throw new Error(contract.error);
		}

		describe("over the working board", () => {
			let session: TeamBoardSession;

			beforeEach(async () => {
				session = await openTeamBoard({
					now: () => NOW,
					roster,
					seed: seedWorkingBoard,
				});
			});

			test("draws each ask once, under one caption and one list", async () => {
				const team = new TeamPage(session.page.page);
				await expect(team.queueRows().first()).toBeVisible();
				const asked = (await team.readAsks()).map((row) => row.card);
				expect(asked).not.toContain("");
				expect(new Set(asked).size).toBe(asked.length);
				expect(asked.length).toBeGreaterThan(0);
				await expect(team.queueCaption()).toBeVisible();
				await expect(team.queueCaption()).toContainText("Waiting");
				await expect(team.queueCaption()).not.toContainText("Needs you");
				await expect(team.queueCaption()).not.toContainText("Unclaimed");
				await expect(team.queueCaption()).not.toContainText("Stalled");
				await expect(team.queueRows()).toHaveCount(asked.length);
			});

			test("files only the moves the seat can finish, and says each in a pill", async () => {
				const team = new TeamPage(session.page.page);
				await expect(team.queueRows().first()).toBeVisible();
				const filed = await team.readAsks();
				expect(filed.map((row) => row.pill).sort()).toEqual(["needs approval", "owner gone"]);
				expect(filed.map((row) => row.tone).sort()).toEqual(["danger", "warn"]);
				const held = new Map((await session.store.list()).map((card) => [String(card.id), card]));
				expect(filed.map((row) => row.card)).not.toContain("");
				expect(new Set(filed.map((row) => row.card)).size).toBe(filed.length);
				expect(filed.filter((row) => !held.has(row.card))).toEqual([]);
				for (const row of filed) expect(held.get(row.card)?.owner?.label).not.toBe(LEAD.label);
				const said = await team.queueWhyTexts();
				for (const sentence of ["nobody holds it", "no contract yet", "no spot-check yet", "waits on"]) {
					expect(
						said.some((text) => text.includes(sentence)),
						sentence,
					).toBe(false);
				}
			});

			test("asks for a silent execution, and not for one being written to", async () => {
				const team = new TeamPage(session.page.page);
				await expect(team.queueRows().first()).toBeVisible();
				const asking = (await team.readAsks()).map((row) => row.card);
				const writing = (await session.store.list())
					.filter((card) => card.lane === "execute" && NOW - card.updatedAt < UNTOUCHED_MS)
					.map((card) => String(card.id));
				expect(writing.length).toBeGreaterThan(0);
				expect(asking.length).toBeGreaterThan(0);
				expect(asking.filter((id) => writing.includes(id))).toEqual([]);
				const quiet = await untouchedExecution(
					session.store,
					{ id: "s-silent", label: "silent-holder" },
					NOW - UNTOUCHED_MS - 6 * 60_000,
				);
				const row = team.askRow(quiet.id);
				await expect(row).toBeVisible();
				await expect(team.askPill(quiet.id)).toHaveText("untouched");
				await expect(team.askWhy(quiet.id)).toHaveText(/^last write \d+[a-z]+( \d+[a-z]+)? ago$/);
				await expect(row).toHaveAttribute("data-tone", "dim");
				await expect(team.askStamp(quiet.id)).toHaveCount(0);
				expect(quiet.at).toBeLessThan(NOW - UNTOUCHED_MS);
			});

			test("folds the list at five rows, and says how many are behind the control @smoke", async () => {
				const team = new TeamPage(session.page.page);
				await expect(team.queueRows().first()).toBeVisible();
				await expect(team.queueFold()).toHaveCount(0);
				const before = await team.queueRows().count();
				for (let index = 0; index < 6; index++) await unreadContract(session, index);
				const behind = before + 6 - 5;
				const fold = team.queueFold();
				await expect(fold).toBeVisible();
				await expect(fold).toHaveText("Show " + behind + " more");
				await expect(team.queueRows()).toHaveCount(5);
				const described = await team.askDescriptions();
				expect(described.length).toBe(5);
				for (const row of described) expect(row.id).toBe("team-why-" + row.row);
				expect(described[0]?.said).toBe("ops-gone is not running \u2014 the card is free");
				for (const row of described.slice(1)) {
					expect(row.said).toBe("contract ready \u2014 needs approval \u00b7 a person");
				}
				await fold.click();
				await expect(team.queueRows()).toHaveCount(before + 6);
				await expect(fold).toHaveText("Show fewer");
				await fold.click();
				await expect(team.queueRows()).toHaveCount(5);
			});
		});

		describe("over a quiet board", () => {
			let session: TeamBoardSession;

			beforeEach(async () => {
				session = await openTeamBoard({
					now: () => NOW,
					seed: async (store, now) => {
						await store.create({ title: "Pool card one", paths: ["src/pool"] }, LEAD, now);
						await store.create({ title: "Pool card two", paths: ["src/pool"] }, LEAD, now);
						const card = await store.create({ title: "Fresh plan", paths: ["src/plan"] }, LEAD, now);
						const claimed = await store.mutate(
							card.id,
							{ kind: "claim" },
							{ id: "s-core", label: "billing-core" },
							now,
						);
						if (!claimed.ok) throw new Error(claimed.error);
					},
				});
			});

			test("says a column with nothing to sign in one sentence", async () => {
				const team = new TeamPage(session.page.page);
				await expect(team.queuePane()).toBeVisible();
				await expect(team.queueRows()).toHaveCount(0);
				await expect(team.queueEmpty()).toHaveText("nothing to sign");
			});
		});
	});

	describe("the Agents column's live facts", () => {
		let busRoot = "";
		let session: TeamBoardSession;

		beforeEach(async () => {
			busRoot = tempDir("web-e2e-refused-roster-");
			for (const member of [LEAD, CORE]) {
				writeBusRecord(busRoot, { id: String(member.id ?? member.label), label: member.label, lastSeen: NOW });
			}
			session = await openTeamBoard({ now: () => NOW, seed: seedWorkingBoard, bus: busRoot });
		});

		test("draws an unreadable inbox file as a chip when a frame lands, with no card write", async () => {
			const team = new TeamPage(session.page.page);
			await team.openRoster();
			const row = team.agent(LEAD.label);
			await expect(row).toBeVisible();
			expect(await team.agentRefusedText(LEAD.label)).toBe("");

			const inbox = join(busRoot, MAIL_DIR_NAME, storedName(String(LEAD.id ?? LEAD.label)));
			mkdirSync(inbox, { recursive: true });
			writeFileSync(join(inbox, "1799999999999-unreadable.json"), "{ not a message");
			await session.sync();

			await expect(row).toContainText("1 unreadable file");
			expect(await team.agentRefusedText(LEAD.label)).toBe("1 unreadable file");
		});
	});

	describe("the ask row's facts", () => {
		const roster = (now: number): RosterSession[] => [
			{ id: "s-lead", label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-core", label: CORE.label, mode: "tui", lastSeen: now, mail: 0 },
			{ id: "s-quiet", label: "ops-quiet", mode: "tui", lastSeen: now - 42 * 60_000, mail: 0 },
			{ id: "s-gone", label: "ops-gone", mode: "tui", lastSeen: now - 5_000, pid: 999_999_998, mail: 0 },
		];
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard({
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
			});
		});

		test("says the owner's state in the resolver's words, on both columns that print it", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.queueOwners().first()).toBeVisible();
			await expect(team.agents().first()).toBeAttached();
			const read = await team.ownerStateReading();
			const owners = read.cells.filter((cell) => cell.state !== "");
			expect(owners.length, "owner cells carrying a dot").toBeGreaterThan(0);
			for (const cell of owners) {
				const state = read.word[cell.state];
				expect(state, `state ${cell.state} is in the published table`).toBeDefined();
				expect(cell.title, `title for ${cell.label}`).toBe(`${cell.label}, ${state}`);
				expect(cell.name, `accessible name for ${cell.label}`).toBe(`${cell.label}, ${state}`);
				expect(cell.dotHidden, `dot for ${cell.label}`).toBe("true");
			}
			expect(
				owners.some((cell) => read.word[cell.state] !== cell.state),
				"a word that is not its state's name",
			).toBe(true);
			expect(read.pills.length, "agent pills").toBeGreaterThan(1);
			for (const pill of read.pills) {
				const state = read.word[pill.state];
				expect(state, `agent state ${pill.state} is in the published table`).toBeDefined();
				expect(pill.word.startsWith(state), `${pill.who}: "${pill.word}" starts with "${state}"`).toBe(true);
			}
			const words = new Set(read.pills.map((pill) => read.word[pill.state]));
			expect(words.size, "the roster shows more than one state").toBeGreaterThan(1);
		});

		test("names the lane its card is in, in that lane's own word and colour", async () => {
			const team = new TeamPage(session.page.page);
			await expect(team.queueRows().first()).toBeVisible();
			const read = await team.laneWordFacts();
			expect(read.length, "every ask row names its lane").toBeGreaterThan(0);
			for (const each of read) {
				expect(each.word, "the row's word is the head's word").toContain(each.label);
				expect(each.wordColour, `${each.label} wears the lane's role`).toBe(each.dotColour);
				expect(each.focusable, `${each.label} is not focusable`).toBe(false);
			}
			expect(read.length, "more than one row names its lane").toBeGreaterThan(1);
		});
	});
});

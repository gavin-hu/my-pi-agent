/**
 * The team surface's visual matrix: the board and the mails desk at 390, 900 and 1280, in both
 * appearances, over one fixed working board and one fixed bus. The 900 cell pins the narrow desktop
 * window — the single-lane picker below 1180 and the single-column desk at 900.
 */

import { describe, expect, tempDir, test } from "../../fixtures/test.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../fixtures/board.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { filedAt, landMessage, writeBusRecord } from "../../fixtures/bus.ts";
import { DeskPage } from "../../pages/desk.page.ts";
import { settle, snapshot, visualCells, type VisualCell } from "../../fixtures/visual.ts";

const CELLS = visualCells("team-board", "team-desk");
const clock = { now: () => NOW };

const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

const FILES = [
	"packages/pi-bytefly-team/extensions/team/session/ledger.ts",
	"packages/pi-bytefly-team/extensions/team/session/ledger.test.ts",
	"packages/pi-bytefly-team/extensions/team/session/mail.ts",
];

describe("the team surface's visual matrix", () => {
	for (const cell of CELLS) {
		test(`${cell.id}`, async () => {
			await capture(cell);
		});
	}
});

async function capture(cell: VisualCell): Promise<void> {
	const bus = cell.surface === "team-desk" ? await seedBus() : undefined;
	const session: TeamBoardSession = await openTeamBoard({
		now: clock.now,
		seed: seedWorkingBoard,
		display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/visual" },
		...(bus === undefined ? {} : { bus }),
	});
	const raw = session.page.page;
	try {
		if (cell.surface === "team-desk") {
			const desk = new DeskPage(raw);
			await desk.open();
		}
		await raw.setViewportSize({ width: cell.width, height: cell.height });
		await expect(raw.locator("#board-lanes .board-lane[data-lane]")).toHaveCount(5);
		if (cell.surface === "team-desk") await expect(raw.locator(".board-desk__thread").first()).toBeVisible();
		await settle(raw, cell.theme);
		await snapshot(raw, cell.id);
	} finally {
		await session.close();
	}
}

async function seedBus(): Promise<string> {
	const bus = tempDir("web-e2e-visual-desk-");
	const now = clock.now();
	for (const member of [LEAD, CORE]) {
		writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
	}
	await landMessage(
		bus,
		filedAt(now, {
			id: "m-about",
			to: idOf(CORE),
			toLabel: CORE.label,
			kind: "ask",
			key: "about",
			about: "#3",
			paths: FILES,
			text: "does the retry loop drain the queue before the removal path runs?",
		}),
		now - 20_000,
	);
	await landMessage(
		bus,
		filedAt(now, {
			id: "m-about-2",
			to: idOf(CORE),
			toLabel: CORE.label,
			kind: "event",
			about: "#3",
			text: "routes wired",
		}),
		now - 18_000,
	);
	await landMessage(
		bus,
		filedAt(now, {
			id: "m-fill-00",
			to: idOf(CORE),
			toLabel: CORE.label,
			text: "the gateway dropped three connections in a row",
		}),
		now - 90_000,
	);
	return bus;
}

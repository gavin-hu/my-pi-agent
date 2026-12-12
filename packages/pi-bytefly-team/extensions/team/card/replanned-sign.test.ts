/**
 * The sign a re-planned contract leaves behind (#1532).
 *
 * `mergedContract` keeps an approval through a re-record on purpose (#1326), and the sign stops
 * speaking by arithmetic the moment a line it covered changes. So the record is history and the gate
 * owes the pen again — and a reader that printed the record instead of the rule told a session
 * `approved: <name>` over a card `advance` then refused. These are those readers, read off the text
 * they print and the count they feed, against one card: signed, then re-worded from `execute`.
 *
 * A suite of its own because `card-gates.test.ts` is at its height in `test/ledger`, and because this
 * is the one place the block, the round and the refusal are asserted to agree about one card.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardCard, boardResultText } from "../../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { LINES, tempTracker, toolsFactory, writePlan } from "../../../../../test/helpers/board-tools.ts";
import { formatCard } from "./row.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** A board with both tools registered: `call` drives `board`, `callCard` drives `card`. */
const harness = toolsFactory(temps.track);

const NOW = 1_000_000;

/** A card this suite signed: the four lines, a plan path, and the sign over both. */
function signed(overrides: Partial<Card> = {}): Card {
	const base = boardCard("7", {
		lane: "plan",
		planPath: "plans/7.md",
		contract: LINES,
		createdAt: NOW,
		updatedAt: NOW,
		...overrides,
	});
	const contract = base.contract;
	if (contract === undefined) return base;
	return {
		...base,
		contract: { ...contract, approved: { by: "gavin", at: NOW, person: true, evidence: promiseEvidence(base) } },
	};
}

/** The same card after one line of its promise was re-worded: the record stays, the promise moved. */
function reworded(): Card {
	const live = signed();
	return { ...live, contract: { ...live.contract, acceptance: "a retry leaves one order" } as Card["contract"] };
}

describe("the card's own block", () => {
	test("prints the sign that speaks while the promise holds", () => {
		const block = formatCard(signed(), undefined, NOW);
		expect(block).toContain("approved: gavin");
		expect(block).not.toContain("the wording changed");
	});

	test("keeps the name and says the wording changed once it has been re-worded", () => {
		// The history is the record's, so the name stays; the signature is not claimed, so the clause
		// says why the gate will refuse the move the same reader is about to make.
		expect(formatCard(reworded(), undefined, NOW)).toContain("approved: gavin · the wording changed");
	});

	test("says the same of a spot-check the re-worded promise no longer supports", () => {
		const spotChecked: Card = {
			...reworded(),
			review: { by: "gavin", at: NOW, verified: { cmd: "bun run check", exit: 0, at: NOW } },
		};
		expect(
			formatCard(spotChecked, undefined, NOW)
				.split("\n")
				.find((line) => line.includes("reviewed: gavin")),
		).toEndWith("the wording changed");
	});
});

describe("the board around it", () => {
	test("a contract re-worded under its sign is back in plan, counted, and refused", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const plan = await writePlan(peer);
		await peer.callCard({ action: "contract", id: "1", path: plan, ...LINES });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		// The same plan file, one line re-worded: what the person read is not what the card promises.
		const recontracted = await peer.callCard({
			action: "contract",
			id: "1",
			path: plan,
			goal: "An order is stored twice",
		});
		expect(recontracted.details.card?.lane).toBe("plan");
		expect(recontracted.details.card?.contract?.approved?.by).toBe("the person");
		expect(boardResultText(recontracted)).toContain("approved: the person · the wording changed");
		// The listing's gate word is `gateOf`'s, so the row a person scans and the count every rollup
		// inherits agree with the block — and the refusal that follows is the sentence it now agrees with.
		expect(boardResultText(await lead.call({ action: "list" }))).toContain("needs approval");
		expect(boardResultText(await peer.callCard({ action: "advance", id: "1" }))).toContain("is not approved yet");
	});
});

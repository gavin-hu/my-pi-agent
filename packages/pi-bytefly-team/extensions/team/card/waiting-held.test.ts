/**
 * The mail the Waiting pane declines to draw: copies sitting in an inbox no session record holds.
 *
 * Two facts decide it, and they are proved apart. The ledger says which copies have a reader
 * (`held`, over real files, because it is a property of a directory); `buildView` spends that to keep
 * the pane's six slots for debts somebody can answer, and counts what it left out so the fragment can
 * name it. The paste is the page's own — `signature.test.ts` proves a frame is pushed only when the
 * signature moves, and this suite proves what moves it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { landMessage, mailBusDir } from "../../../../../test/helpers/session-mail.ts";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import {
	type MailRecord,
	mailOf,
	readMailLedger,
	type WaitingMail,
} from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { buildView } from "./view.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_700_000_000_000;
const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

/** The bus as one read leaves it, over real inbox directories. */
const busPage = async (dir: string, records: readonly MailRecord[]) => mailOf(await readMailLedger(dir, records));

/** One message the page is handed, as the ledger projects it. */
const mail = (
	id: string,
	to: readonly { id: string; label: string; held?: boolean }[],
	kind: WaitingMail["kind"] = "ask",
): WaitingMail => ({
	id,
	from: "s-lead",
	fromLabel: "billing-lead",
	kind,
	to: [...to],
	text: "how is the gateway?",
	at: NOW - 60_000,
	...(kind === "ask" ? { key: `k-${id}` } : {}),
});

/** A roster holding the ids it is given, all of them live on this suite's clock. */
const roster = (...ids: readonly string[]): RosterSession[] =>
	ids.map((id) => ({ id, label: id, mode: "tui", lastSeen: NOW, mail: 0 }));

/** The page a caller draws from one hand-built queue. */
const view = (messages: readonly WaitingMail[], sessions?: readonly RosterSession[]) =>
	buildView({
		cards: [],
		now: NOW,
		bytes: 0,
		where: WHERE,
		repo: REPO,
		root: ROOT,
		waiting: { messages: [...messages], replies: new Set<string>() },
		...(sessions === undefined ? {} : { roster: [...sessions] }),
	});

describe("the copy no record holds", () => {
	test("is drawn as no debt at all, and counted for the line under the queue", () => {
		const held = mail("m-held", [{ id: "s-core", label: "billing-core", held: true }]);
		const unheld = mail("m-nobody", [{ id: "s-pruned", label: "ops-pruned", held: false }]);
		const drawn = view([unheld, held], roster("s-core"));
		expect(drawn.waiting.messages.map((message) => message.id)).toEqual(["m-held"]);
		expect(drawn.waiting.unheld).toBe(1);
		// The count is the drawn rows: a pruned copy is not a row the caption can be short of.
		expect(drawn.waiting.dropped).toBe(0);
	});

	test("keeps the pane's six slots for debts somebody can answer", () => {
		// Six copies nobody holds, in front of the one ask a live peer owes: before this, debris spent
		// every slot WAITING_LIMIT has and the ask was what the pane counted as dropped.
		const pruned = Array.from({ length: 6 }, (_, index) =>
			mail(`m-pruned-${index}`, [{ id: `s-gone-${index}`, label: `ops-${index}`, held: false }]),
		);
		const ask = mail("m-ask", [{ id: "s-core", label: "billing-core", held: true }]);
		const drawn = view([...pruned, ask], roster("s-core"));
		expect(drawn.waiting.messages.map((message) => message.id)).toEqual(["m-ask"]);
		expect(drawn.waiting.messages[0]?.owed).toBe("answer");
		expect(drawn.waiting.dropped).toBe(0);
		expect(drawn.waiting.unheld).toBe(6);
	});

	test("draws a broadcast whose copies are held, and counts one whose copies are all unheld", () => {
		const both = mail("m-both", [
			{ id: "s-core", label: "billing-core", held: true },
			{ id: "s-pruned", label: "ops-pruned", held: false },
		]);
		const nobody = mail("m-nobody", [
			{ id: "s-pruned", label: "ops-pruned", held: false },
			{ id: "s-pruned-2", label: "ops-pruned-2", held: false },
		]);
		const drawn = view([both, nobody], roster("s-core"));
		// One copy is somebody's, so the send is a debt — and the unheld recipient is still named.
		expect(drawn.waiting.messages.map((message) => message.to.map((to) => to.id))).toEqual([["s-core", "s-pruned"]]);
		expect(drawn.waiting.unheld).toBe(1);
	});

	test("reads a recipient that says nothing about holding as it always did", () => {
		// A page assembled by hand — or a frame from a build before the flag — says nothing, and silence
		// is not "nobody's mail": the row draws.
		const drawn = view([mail("m-quiet", [{ id: "s-core", label: "billing-core" }])], roster("s-core"));
		expect(drawn.waiting.messages.map((message) => message.id)).toEqual(["m-quiet"]);
		expect(drawn.waiting.unheld).toBe(0);
	});

	test("moves the frame when only the count of pruned copies moves", () => {
		const ask = mail("m-ask", [{ id: "s-core", label: "billing-core", held: true }]);
		const pruned = mail("m-pruned", [{ id: "s-pruned", label: "ops-pruned", held: false }]);
		// The row is the same and the card set is the same, so nothing but the new term can push this:
		// a record the bus pruned is news the pane draws, and its absence is news too.
		expect(view([pruned, ask], roster("s-core")).sig).not.toBe(view([ask], roster("s-core")).sig);
	});

	test("is not a death: a held inbox whose process stopped stays a debt", () => {
		// A session resumed on that id can still read it, so the row keeps its place and wears `nobody`.
		const gone = mail("m-dead", [{ id: "s-dead", label: "ops-gone", held: true }]);
		const drawn = view(
			[gone],
			[{ id: "s-dead", label: "ops-gone", mode: "tui", lastSeen: NOW, pid: 999_999_998, mail: 0 }],
		);
		expect(drawn.waiting.messages[0]?.owed).toBe("nobody");
		expect(drawn.waiting.unheld).toBe(0);
	});
});

describe("the ledger's own word for holding", () => {
	test("is the inbox a record names, not the address the file was written with", async () => {
		const dir = mailBusDir(temps);
		// One broadcast: one copy in an inbox a record holds, one in the inbox of a record the bus pruned.
		landMessage(dir, storedName("s-1"), { id: "m-both", to: storedName("s-1") }, NOW);
		landMessage(dir, storedName("s-gone"), { id: "m-both", to: "s-gone", toLabel: "s-gone" }, NOW + 1_000);
		const page = await busPage(dir, [{ id: "s-1", label: "billing-core", told: [] }]);
		expect(page.messages.map((message) => message.id)).toEqual(["m-both"]);
		expect(page.messages[0]?.to).toEqual([
			{ id: "s-1", label: "billing-core", held: true },
			{ id: "s-gone", label: "s-gone", held: false },
		]);
	});
});

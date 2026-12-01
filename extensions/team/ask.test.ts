/**
 * The `team` verb that asks a peer a question: the one with no card behind it.
 *
 * `ask` writes no card and moves nothing, so what its cases assert is the message it sends
 * and the two facts a send cannot tell: who will be woken for it, and what the answer is
 * waiting on. It lives apart from `handoff.test.ts` — the two verbs that move a card and
 * then record it — because a question is answered by a turn, not by a write.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { MAX_MESSAGE_TEXT } from "../../lib/session-mail.ts";
import { takeStanding } from "../../lib/workflow/standing.ts";
import { type Peer } from "../../lib/session-tool.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";
import { type TeamSuiteOptions, teamSuite } from "../../test/helpers/fixtures/team.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { askText } from "./dispatch.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** One tool over fresh directories, tracked for teardown by this file's hook. */
const harness = (options: TeamSuiteOptions = {}) => teamSuite(temps.track, options);

describe("ask", () => {
	test("joins before it sends, so the answer has a name to reach", async () => {
		const board = harness({
			duringSend: () => {
				// The message names this session as the reply route, so an answer sent from the peer's
				// next turn has to find a label the bus holds — not one a join lands later.
				expect(board.joined).toHaveLength(1);
			},
		});
		const self = await board.me();
		const result = await board.call({ action: "ask", to: "billing-core", question: "any blockers?" });
		expect(result.isError).toBeFalsy();
		expect(board.sent).toHaveLength(1);
		expect(board.joined).toEqual([self.address]);
	});

	test("a teammate's name reaches the slot's holder, so the answer goes to a live session", async () => {
		const board = harness();
		const store = await board.store();
		const taken = await takeStanding({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: 1,
			label: "tom",
			holder: { id: "s-billing-core", label: "billing-core" },
			roster: undefined,
			grants: [],
		});
		if (!taken.ok) throw new Error(taken.error);
		expect((await board.call({ action: "ask", to: "tom", question: "any blockers?" })).isError).toBeFalsy();
		// A name is the board's word and an address is the bus's (card #1059): the send goes to the
		// holder's id, while the result still prints the name the lead typed.
		expect(board.sent.map((entry) => entry.to)).toEqual(["s-billing-core"]);
	});

	test("a slot outlived by its session never answers: the live record carrying the name does", async () => {
		// #1080: the seat renamed, its old slot stayed on disk holding a dead id, and the name reached
		// that corpse while a live session answered to it — the slot is the claim, not the truth.
		const board = harness();
		const store = await board.store();
		const taken = await takeStanding({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: 1,
			label: "billing-core",
			holder: { id: "s-corpse", label: "billing-core" },
			roster: undefined,
			grants: [],
		});
		if (!taken.ok) throw new Error(taken.error);
		expect((await board.call({ action: "ask", to: "billing-core", question: "any blockers?" })).isError).toBeFalsy();
		expect(board.sent.map((entry) => entry.to)).toEqual(["s-billing-core"]);
	});

	test("refuses a name two live records answer to, naming both ids and sending nothing", async () => {
		// #925's rule at the board's own resolution: the two records are named rather than guessed between.
		const board = harness({
			peers: [
				{ id: "s-one", label: "billing-core", listening: true },
				{ id: "s-two", label: "billing-core", listening: true },
			],
		});
		const result = await board.call({ action: "ask", to: "billing-core", question: "any blockers?" });
		expect(result.isError).toBe(true);
		expect(resultText(result)).toContain(
			'the ask did not reach billing-core: the label "billing-core" is ambiguous: s-one, s-two; use a session id.',
		);
		expect(board.sent).toEqual([]);
	});

	test("a join that does not land refuses the question, and sends nothing", async () => {
		const { call, sent } = harness({ joinFails: "the session bus is not loaded" });
		const result = await call({ action: "ask", to: "billing-core", question: "any blockers?" });
		expect(result.isError).toBe(true);
		expect(sent).toEqual([]);
		expect(resultText(result)).toContain("the ask did not reach billing-core: this session is not on the team");
		// The remedy is the join's, not a blanket `/team join`: with no bus loaded that door refuses
		// in the same words, so the sentence names the switch instead.
		expect(resultText(result)).toContain("Turn the `session-bus` extension on in `/bytefly`.");
	});

	test("sends the question to the one peer, and reports where the answer arrives", async () => {
		const { call, me, sent } = harness();
		const self = await me();
		const result = await call({ action: "ask", to: "billing-core", question: "is #162 ready for review?" });
		expect(result.isError).toBeFalsy();
		expect(sent).toHaveLength(1);
		// The name resolves to the record that answers it, so the transport is the peer's id — the same
		// one `assign` records as the owner. The result still prints the name a person typed.
		const ask = result.details.askId ?? "?";
		expect(sent[0]).toMatchObject({ kind: "ask", to: "s-billing-core", key: ask });
		// The ask names itself on the wire since #1047: the envelope carries the id as its `key`, and the
		// prose repeats it because a person retypes what they read. This roster holds no record of the
		// asker, so the route names the address it has.
		expect(ask).toMatch(/^a[0-9a-f]{6}$/);
		expect(sent[0]?.text).toContain(`Ask ${ask}: is #162 ready for review?`);
		expect(sent[0]?.text).toContain(`session send to "${self.address}"`);
		expect(sent[0]?.text).toContain(`re: ${ask}`);
		expect(resultText(result)).toContain(`Asked billing-core — ask ${ask}.`);
		// The ask expects the answer the bus will now demand: a reply that names no ask is refused.
		expect(sent[0]?.text).toContain("the ask waits on that answer");
		// No card behind it: an ask writes nothing, so there is nothing to report.
		expect(result.details.card).toBeUndefined();
	});

	test("routes the answer to this session's id when the roster holds it", async () => {
		// The id is the point of the card: it survives this session renaming itself, and a peer that
		// sends to it reaches the same session a rename would have hidden behind a stale label.
		const peers: Peer[] = [];
		const { call, me, sent } = harness({ peers });
		const self = await me();
		// The record under this session's own id, which is what the roster writes when it joins.
		const mine = self.id ?? "s-7f3a91c2";
		peers.push(
			{ id: "s-billing-core", label: "billing-core", listening: true },
			{ id: mine, label: self.address, listening: true },
		);
		const result = await call({ action: "ask", to: "billing-core", question: "any blockers?" });
		const ask = result.details.askId ?? "?";
		expect(sent[0]?.text).toContain(`session send to "${mine}"`);
		expect(sent[0]?.text).toContain(`re: ${ask}`);
	});

	test("mints a different id for every ask", async () => {
		const { call } = harness();
		await call({ action: "ask", to: "billing-core", question: "first?" });
		const again = await call({ action: "ask", to: "billing-core", question: "second?" });
		expect(again.details.askId).not.toBe("?");
		expect(again.details.askId).toMatch(/^a[0-9a-f]{6}$/);
	});

	test("asks how it is going when the lead names no question", async () => {
		const { call, sent } = harness();
		await call({ action: "ask", to: "billing-web" });
		expect(sent[0]?.text).toContain(": how is it going?");
	});

	test("names a peer that will read it at its next turn rather than being woken", async () => {
		const { call } = harness({ peers: [{ id: "s-billing-core", label: "billing-core", listening: false }] });
		const result = await call({ action: "ask", to: "billing-core", question: "any blockers?" });
		expect(resultText(result)).toContain("Not listening: billing-core — it reads this at its next turn.");
	});

	test("refuses a missing peer and a question to itself, sending nothing", async () => {
		const { call, me, sent } = harness();
		const self = await me();
		expect(resultText(await call({ action: "ask", question: "hello?" }))).toContain("ask needs a peer");
		const own = await call({ action: "ask", to: self.name, question: "hello?" });
		expect(resultText(own)).toContain("the round already says what you hold");
		expect(sent).toEqual([]);
	});

	test("refuses the bus's wildcard before the join, so nothing is sent and nothing is joined", async () => {
		const { call, joined, sent } = harness();
		const result = await call({ action: "ask", to: "*", question: "any blockers?" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toBe("ask reaches one peer; `*` is `offer`'s broadcast to every live session.");
		// The tool's sentence, not the transport's: reaching `a broadcast needs kind: event` meant the join
		// had already run, so the session was on the team for a question that was never asked.
		expect(resultText(result)).not.toContain("broadcast needs kind");
		expect(sent).toEqual([]);
		expect(joined).toEqual([]);
	});

	test("an ask that names a card is refused by the field table", async () => {
		const { call, sent } = harness();
		const result = await call({ action: "ask", card: "1", to: "billing-core" });
		// Two verbs read `card`, so the refusal names both rather than the nearest one.
		expect(result.details.error).toBe("ask does not act on card: `assign` and `offer` take it.");
		expect(sent).toEqual([]);
	});
});

describe("askText", () => {
	const route = { to: "7f3a91c2" };

	test("puts the question first and names the ask and the one way back", () => {
		const text = askText("is #162 ready for review?", "a1b2c3d4", route);
		expect(text.startsWith("Ask a1b2c3d4: is #162 ready for review?")).toBe(true);
		expect(text).toContain('session send to "7f3a91c2"');
		// The reply sets the envelope field rather than only a prose prefix: the bus prints it as
		// `re: <id>` on the row, and the ask says so.
		expect(text).toContain('replyTo "a1b2c3d4"');
		expect(text).toContain("re: a1b2c3d4");
	});

	test("says the ask expects the answer, because a reply that names no ask is refused", () => {
		// The sentence this replaced promised the opposite: against a bus that refuses an unanswered
		// `replyTo`, telling a peer nothing waits would be a lie it learns at the send.
		const text = askText("any blockers?", "a1b2c3d4", { to: "billing-lead" });
		expect(text).toContain("the ask waits on that answer");
		expect(text).not.toContain("nothing is waiting on it");
	});

	test("clips at the bus's limit, like every other body here", () => {
		const text = askText("x".repeat(MAX_MESSAGE_TEXT * 2), "a1b2c3d4", route);
		expect(text.length).toBe(MAX_MESSAGE_TEXT);
		expect(text.endsWith("…")).toBe(true);
	});
});

/**
 * The `session` tool's transcript block: the collapsed line a reader sees without
 * expanding, the rows an expanded block draws, and the mail notice beside it.
 *
 * Peer-authored text reaches all three, so a case pins both the words a reader gets
 * and that a label, a path, or a body cannot forge a row, reach the terminal, or push
 * a line past the width it was drawn at.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { busBoard, busMessage, busSession, busStatus } from "../../../../../test/helpers/fixtures/session-bus.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { TailResult } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { mailBurst } from "./notice.ts";
import { collapsedLine, resultSections } from "./result.ts";
import { messageRowLine, messageRowLines } from "./rows.ts";

describe("the expanded result block", () => {
	test("status lists the sessions and heads the claims", () => {
		const input = resultSections({ action: "status", status: busBoard() });
		if (!input) throw new Error("no sections");
		const lines = new TailResult(input, fakeTheme).render(80);
		expect(lines[0]).toBe("");
		const text = lines.join("\n");
		expect(text).toContain("frontend · you");
		expect(text).toContain("Claims");
		expect(text).toContain("src/api");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
		for (const line of new TailResult(input, fakeTheme).render(40)) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});

	test("status heads the mail no record holds, with the id the drop door takes", () => {
		const input = resultSections({
			action: "status",
			status: {
				...busStatus([busSession()]),
				unaccounted: {
					messages: [
						{ message: busMessage({ id: "1794547913406-450281a3", text: "can you take the roster card?" }), at: 9_500 },
					],
					count: 1,
				},
			},
		});
		if (!input) throw new Error("no sections");
		const lines = new TailResult(input, fakeTheme).render(80);
		const text = lines.join("\n");
		expect(text).toContain("Unaccounted (1)");
		// The body is what a reader recognises, and the id whole is how the message is named anywhere.
		expect(text).toContain("can you take the roster card?");
		expect(text).toContain("1794547913406-450281a3");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
	});

	test("the collapsed status counts unaccounted mail beside the unread it is not part of", () => {
		const status = {
			...busStatus([busSession()]),
			unaccounted: { messages: [{ message: busMessage(), at: 9_500 }], count: 1 },
		};
		const line = collapsedLine(fakeTheme, { action: "status", status });
		expect(line).toContain("1 unaccounted");
	});

	test("inbox lists the messages with their sender", () => {
		const input = resultSections({
			action: "read",
			messages: [busMessage(), busMessage({ id: "2-b", kind: "event", text: "contract v2" })],
		});
		if (!input) throw new Error("no sections");
		const text = new TailResult(input, fakeTheme).render(80).join("\n");
		expect(text).toContain("is checkout.ts free?");
		expect(text).toContain("backend · event");
	});

	test("an inbox names the mail this build could not read", () => {
		const input = resultSections({
			action: "read",
			messages: [],
			unreadable: ["0001-verify-billing.json", "0002-newer-build.json"],
		});
		if (!input) throw new Error("no sections");
		const text = new TailResult(input, fakeTheme).render(80).join("\n");
		expect(text).toContain("Unreadable mail");
		expect(text).toContain("0001-verify-billing.json");
	});

	test("a send heads the peers it reached, then the ones it did not", () => {
		const input = resultSections({
			action: "send",
			delivered: ["backend"],
			failed: [{ label: "verify-billing", error: "inbox write failed" }],
		});
		if (!input) throw new Error("no sections");
		const text = new TailResult(input, fakeTheme).render(80).join("\n");
		expect(text).toContain("Delivered");
		expect(text).toContain("Not delivered");
		expect(text).toContain("inbox write failed");
	});

	test("an action with nothing to list has no rows", () => {
		expect(resultSections({ action: "read", messages: [] })).toBeUndefined();
	});
});

describe("the collapsed result line", () => {
	test("status counts read in the plural and name the watch", () => {
		// The unread cell is this session's own mail — `busBoard()`'s `me` has none — so the bus's three
		// unread are the peer rows' business, and the bar counts what the Inbox tab counts.
		expect(collapsedLine(fakeTheme, { action: "status", status: busBoard() })).toBe("3 sessions · 2 claims");
		expect(
			collapsedLine(fakeTheme, {
				action: "status",
				status: { ...busBoard(), watching: { armed: true, wake: true } },
			}),
		).toContain("you: watch wake");
	});

	test("a gone session and a reader that has not joined are the board's own cells", () => {
		const gone = busStatus([
			busSession({ label: "frontend", id: "abcdef123456" }),
			busSession({ label: "verify-billing", id: "s2", mode: "rpc", state: "gone" }),
		]);
		const line = collapsedLine(fakeTheme, { action: "status", status: { ...gone, onBus: false } });
		expect(line).toContain("1 gone");
		expect(line).toContain("not on the bus");
		// What to do about it is the model-facing text's sentence; drawn here it wrapped the line.
		expect(line).not.toContain("session join");
	});

	test("an inbox names unreadable files instead of reading them as an empty inbox", () => {
		expect(collapsedLine(fakeTheme, { action: "read", messages: [], unreadable: ["0001-broken.json"] })).toBe(
			"1 unreadable file",
		);
		const mixed = collapsedLine(fakeTheme, {
			action: "read",
			messages: [busMessage()],
			unreadable: ["0001-broken.json", "0002-newer-build.json"],
		});
		expect(mixed).toContain("1 message");
		expect(mixed).toContain("2 unreadable files");
	});

	test("empty results never print a bare success", () => {
		expect(collapsedLine(fakeTheme, { action: "send", delivered: [] })).toBe("Delivered to nobody");
		expect(collapsedLine(fakeTheme, { action: "read", messages: [] })).toBe("Nothing to read");
	});

	test("a handoff is drawn as work, and a long body wraps instead of clipping", () => {
		const handoff = busMessage({
			kind: "handoff",
			text: `Handoff: #274 is yours, backend. Paths: extensions/session-bus. ${"It is already assigned to you — record the plan and start. ".repeat(2)}`,
		});
		const lines = messageRowLines(handoff, fakeTheme, 40);
		expect(lines[0]).toContain("backend · handoff");
		expect(lines[0]).not.toContain("Handoff: #274");
		// The instruction the wake exists for sits past where a clipped row stops.
		expect(lines.join(" ")).toContain("record the plan and start");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		expect(lines.length).toBeGreaterThan(2);
		// A body that fits keeps the one-line row it always had.
		expect(messageRowLines(busMessage(), fakeTheme, 80)).toHaveLength(1);
	});

	test("a message row is one neutralized line", () => {
		const line = messageRowLine(busMessage({ text: "back\u001b[31m\nend" }), fakeTheme, 80);
		expect(line).not.toContain("\u001b");
		expect(line).not.toContain("\n");
	});
});

describe("the mail burst", () => {
	test("hands every message to the drawer and counts them all in the headline", () => {
		const messages = Array.from({ length: 6 }, (_, index) => busMessage({ id: `${index}`, text: `message ${index}` }));
		const burst = mailBurst(messages);
		expect(burst.headline).toBe("6 new messages");
		expect(burst.count).toBe(6);
		expect(burst.rows).toHaveLength(6);
		expect(burst.ids).toHaveLength(6);
		// Peer prose is what `team read` is for, so mail costs no body.
		expect(burst.bodies).toBeUndefined();
		expect(burst.wake).toBe(false);
	});

	test("names a burst of handoffs as the work it is, and carries the handoff before the instruction", () => {
		const burst = mailBurst([busMessage({ kind: "handoff", text: "Handoff: #4 is yours" })]);
		expect(burst.headline).toBe("1 handoff");
		expect(burst.count).toBe(1);
		// The work first: the source owns the order of its bodies, and the head of the handoff is
		// what changes the next action while the instruction only explains it.
		expect(burst.bodies?.[0]).toContain("Handoff: #4 is yours");
		expect(burst.bodies?.[1]).toContain("A handoff is work you now own");
		expect(burst.bodies?.[1]).toContain("do not just acknowledge it");
	});

	test("leaves a mixed burst as mail, and still says a handoff is work", () => {
		const burst = mailBurst([busMessage({ kind: "handoff" }), busMessage({ kind: "event" })]);
		expect(burst.headline).toBe("2 new messages");
		expect(burst.bodies?.at(-1)).toContain("work you now own");
	});

	test("marks an event and neutralizes the sender", () => {
		const burst = mailBurst([busMessage({ fromLabel: "back\u001b[31mend", kind: "event" })]);
		expect(burst.rows[0]?.severity).toBe("warn");
		expect(burst.rows[0]?.label).not.toContain("\u001b");
		expect(burst.headline).toBe("1 new message");
	});

	test("a wake-mode inbox is the one mail burst that asks for a turn", () => {
		expect(mailBurst([busMessage()], true).wake).toBe(true);
	});
});

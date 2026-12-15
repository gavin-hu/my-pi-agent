/**
 * The person-addressed send's escalation door: a missing or unknown code writes no message and no
 * ledger entry, a present one writes both under one id, and a reason on any other address refuses.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readEscalations } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { readHumanQueue } from "@gavin-hu/pi-bytefly/lib/record/team/human-queue.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { busToolSession, joinBusSession } from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const CODES = "authority, judgment, context, risk";

describe("the person send door", () => {
	test("refuses a missing or unknown code before any write and names the four codes", async () => {
		const dir = scratchDir(temps, "pi-mail-escalation-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		await joinBusSession(sender);
		await sender.bus.register({ listen: true, wake: true });

		const missing = await sender.tool.execute(
			"call",
			{ action: "send", to: "person", text: "approve #42?", kind: "ask" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(missing.isError).toBe(true);
		expect(missing.content[0]?.text).toContain(CODES);
		expect(await readHumanQueue(dir)).toEqual([]);
		expect(await readEscalations(dir)).toEqual([]);

		const unknown = await sender.tool.execute(
			"call",
			{ action: "send", to: "person", text: "approve #42?", kind: "ask", reason: "nope" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(unknown.isError).toBe(true);
		expect(unknown.content[0]?.text).toContain(CODES);
		expect(await readHumanQueue(dir)).toEqual([]);
		expect(await readEscalations(dir)).toEqual([]);
		await sender.bus.stop();
	});

	test("records the ask's reason and line in the ledger under the message id", async () => {
		const dir = scratchDir(temps, "pi-mail-escalation-ok-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		await joinBusSession(sender);
		await sender.bus.register({ listen: true, wake: true });
		const sent = await sender.tool.execute(
			"call",
			{ action: "send", to: "person", text: "approve #42?\nsecond line", kind: "ask", reason: "judgment" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(sent.isError).toBeFalsy();
		const id = sent.details.messageId as string;
		const queue = await readHumanQueue(dir);
		expect(queue.map((entry) => entry.message.id)).toEqual([id]);
		const ledger = await readEscalations(dir);
		expect(ledger).toHaveLength(1);
		expect(ledger[0]).toMatchObject({
			id,
			trigger: "ask",
			reason: "judgment",
			by: "tom",
		});
		expect(ledger[0]?.why).toContain("approve #42? second line");
		expect(ledger[0]?.why).not.toContain("\n");
		expect(typeof ledger[0]?.at).toBe("number");
		await sender.bus.stop();
	});

	test("refuses a reason on a send to any peer address", async () => {
		const dir = scratchDir(temps, "pi-mail-escalation-peer-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		const sam = busToolSession(dir, "/repo", "s-sam", "sam");
		await joinBusSession(sender);
		await joinBusSession(sam);
		const refused = await sender.tool.execute(
			"call",
			{ action: "send", to: "sam", text: "hi", reason: "context" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("only for a send addressed to `person`");
		expect(await readEscalations(dir)).toEqual([]);
		const inbox = await sam.tool.execute("call", { action: "status" }, undefined, undefined, sam.ctx);
		expect(inbox.content[0]?.text).not.toContain("hi");
		await sender.bus.stop();
		await sam.bus.stop();
	});
});

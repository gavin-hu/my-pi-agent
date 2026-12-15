import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { humanFileOf, readHumanQueue } from "@gavin-hu/pi-bytefly/lib/record/team/human-queue.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { busToolSession, joinBusSession } from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

async function seatAt(dir: string, id: string): Promise<void> {
	const lockDir = scratchDir(temps, "pi-role-seat-lock-");
	const taken = await takeSeat({ dir, lockDir, now: 900, holder: { id } });
	if (!taken.ok) throw new Error("the seat was not free");
}

function shownText(result: { content: Array<{ text?: string }> }): string {
	return result.content[0]?.text ?? "";
}

describe("role-addressed sends", () => {
	test("lead reaches the live seat holder, and read shows the role and the recipient", async () => {
		const dir = scratchDir(temps, "pi-role-lead-");
		const lead = busToolSession(dir, "/repo", "s-lead", "billing-lead");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		await joinBusSession(lead);
		await joinBusSession(sender);
		await seatAt(dir, "s-lead");

		const sent = await sender.tool.execute(
			"call",
			{ action: "send", to: "lead", text: "plan v2 is ready" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(sent.isError).toBeFalsy();
		expect(shownText(sent)).toContain("Delivered to billing-lead — lead → billing-lead — message ");
		expect(shownText(sent)).toContain("(not a read cursor).");
		expect(sent.details.resolved).toEqual({
			address: "lead",
			outcome: "session",
			recipients: ["s-lead"],
		});

		const read = await lead.tool.execute("call", { action: "read" }, undefined, undefined, lead.ctx);
		expect(shownText(read)).toContain("to lead → billing-lead");
		expect(read.details.messages[0]).toMatchObject({ to: "s-lead", toLabel: "billing-lead", toRole: "lead" });
		await lead.bus.stop();
		await sender.bus.stop();
	});

	test("a role word wins over a session's label, and the session is still reachable by id", async () => {
		const dir = scratchDir(temps, "pi-role-precedence-");
		const namedLead = busToolSession(dir, "/repo", "s-lead", "lead");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		await joinBusSession(namedLead);
		await joinBusSession(sender);

		const asRole = await sender.tool.execute(
			"call",
			{ action: "send", to: "lead", text: "who signs this?" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(asRole.isError).toBeFalsy();
		expect(shownText(asRole)).toContain("Parked in Unheld — lead is vacant — message ");
		expect(asRole.details.resolved).toEqual({
			address: "lead",
			outcome: "unheld",
			recipients: ["role:lead"],
		});
		expect(asRole.details.delivered).toEqual([]);

		const asId = await sender.tool.execute(
			"call",
			{ action: "send", to: "s-lead", text: "by id" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(asId.isError).toBeFalsy();
		expect(asId.details.resolved).toBeUndefined();
		expect(asId.details.delivered).toEqual(["lead"]);
		expect(shownText(asId)).toContain("Delivered to lead — message ");
		await namedLead.bus.stop();
		await sender.bus.stop();
	});

	test("reviewer picks the eligible peer, and parks in Unheld when the pool is empty", async () => {
		const dir = scratchDir(temps, "pi-role-reviewer-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		const sam = busToolSession(dir, "/repo", "s-sam", "sam");
		await joinBusSession(sender);
		await joinBusSession(sam);

		const hit = await sender.tool.execute(
			"call",
			{ action: "send", to: "reviewer", text: "please spot-check #42" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(hit.isError).toBeFalsy();
		expect(shownText(hit)).toContain("Delivered to sam — reviewer → sam — message ");
		expect(hit.details.resolved).toEqual({
			address: "reviewer",
			outcome: "session",
			recipients: ["s-sam"],
		});
		await sender.bus.stop();
		await sam.bus.stop();

		const lonelyDir = scratchDir(temps, "pi-role-reviewer-vacant-");
		const lonely = busToolSession(lonelyDir, "/repo", "s-tom", "tom");
		await joinBusSession(lonely);
		const vacant = await lonely.tool.execute(
			"call",
			{ action: "send", to: "reviewer", text: "please spot-check #43" },
			undefined,
			undefined,
			lonely.ctx,
		);
		expect(vacant.isError).toBeFalsy();
		expect(shownText(vacant)).toContain("Parked in Unheld — reviewer is vacant — message ");
		expect(vacant.details.resolved).toEqual({
			address: "reviewer",
			outcome: "unheld",
			recipients: ["role:reviewer"],
		});
		const status = await lonely.tool.execute("call", { action: "status" }, undefined, undefined, lonely.ctx);
		expect(shownText(status)).toContain("Unaccounted (1)");
		expect(shownText(status)).toContain(
			"Roles: lead → vacant (Unheld) · reviewer → vacant (Unheld) · person → human queue (NEEDS YOU)",
		);
		await lonely.bus.stop();
	});

	test("person writes the shared human queue, visible in status and endable by discard", async () => {
		const dir = scratchDir(temps, "pi-role-person-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		await joinBusSession(sender);
		await sender.bus.register({ listen: true, wake: true });

		const sent = await sender.tool.execute(
			"call",
			{ action: "send", to: "person", text: "approve #42?", kind: "ask", reason: "judgment" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(sent.isError).toBeFalsy();
		expect(shownText(sent)).toContain("Delivered to person — person → human queue (NEEDS YOU) — message ");
		expect(sent.details.resolved).toEqual({
			address: "person",
			outcome: "human",
			recipients: ["person"],
		});
		const id = sent.details.messageId as string;
		expect(id).toBeString();
		expect(existsSync(humanFileOf(dir, id))).toBe(true);
		// No session inbox was made for the person address: the queue is its own directory.
		const mailDirs = existsSync(join(dir, "mail")) ? readdirSync(join(dir, "mail")) : [];
		expect(mailDirs).toEqual([]);
		const queued = await readHumanQueue(dir);
		expect(queued).toHaveLength(1);
		expect(queued[0]?.message).toMatchObject({
			id,
			to: "person",
			toLabel: "human queue",
			toRole: "person",
			kind: "ask",
		});
		expect(queued[0]?.message.text).toContain("approve #42?");

		const status = await sender.tool.execute("call", { action: "status" }, undefined, undefined, sender.ctx);
		const listing = shownText(status);
		expect(listing).toContain("Needs you (1):");
		expect(listing).toContain("· tom · ask · ");
		expect(listing).toContain("approve #42?");
		expect(listing).toContain("person → human queue (NEEDS YOU)");
		expect(status.details.status.human).toHaveLength(1);

		const discarded = await sender.tool.execute(
			"call",
			{ action: "discard", ids: [id] },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(discarded.isError).toBeFalsy();
		expect(discarded.details.discarded).toContain(id);
		expect(existsSync(humanFileOf(dir, id))).toBe(false);
		const after = await sender.tool.execute("call", { action: "status" }, undefined, undefined, sender.ctx);
		expect(shownText(after)).not.toContain("Needs you (1)");
		await sender.bus.stop();
	});

	test("name addressing stays unchanged and an unknown name is still refused", async () => {
		const dir = scratchDir(temps, "pi-role-name-");
		const sender = busToolSession(dir, "/repo", "s-tom", "tom");
		const billing = busToolSession(dir, "/repo", "s-billing", "billing-core");
		await joinBusSession(sender);
		await joinBusSession(billing);
		const sent = await sender.tool.execute(
			"call",
			{ action: "send", to: "billing-core", text: "hi" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(sent.isError).toBeFalsy();
		expect(shownText(sent)).toContain("Delivered to billing-core — message ");
		expect(sent.details.resolved).toBeUndefined();
		const unknown = await sender.tool.execute(
			"call",
			{ action: "send", to: "nobody", text: "hi" },
			undefined,
			undefined,
			sender.ctx,
		);
		expect(unknown.isError).toBe(true);
		expect(shownText(unknown)).toContain('no active session "nobody"');
		await sender.bus.stop();
		await billing.bus.stop();
	});
});

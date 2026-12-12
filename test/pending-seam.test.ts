/**
 * The seam: real sources' bursts through the real drain, on one turn.
 *
 * A source's own suite hands the drain a burst built by `test/helpers/pending.ts`, and the
 * merge's suite feeds `pendingText` by hand — so neither can see what two bursts look like
 * together, which is the only place the notice's body budget is spent. This contract runs
 * the real builders through the real `before_agent_start` handler.
 *
 * The first case is the one that would have caught a slack body rule: three waking jobs and
 * one handoff used to arrive as three job bodies and no handoff, because the merge
 * flat-mapped every source's bodies and took the first three.
 */

import { describe, expect, test } from "bun:test";
import { jobBurst } from "@gavin-hu/pi-bytefly/extensions/job/index.ts";
import { mailBurst } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/notice.ts";
import { clipText, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import {
	PENDING_COLLECT_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { createFakePi } from "./helpers/fakes.ts";
import { busMessage } from "./helpers/fixtures/session-bus.ts";
import { jobRecord } from "./helpers/fixtures/job.ts";
import { askTurn, mountDrain } from "./helpers/pending.ts";

/** A burst's body as the notice shows it, so a case asserts the text the model reads. */
function shown(body: string): string {
	return `> ${clipText(sanitizeLine(body), 200)}`;
}

/** The turn's notice, with the drain mounted over these real bursts. */
async function turn(bursts: readonly PendingBurst[]): Promise<string> {
	const { pi } = createFakePi();
	pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add(bursts));
	mountDrain(pi);
	const sent = await askTurn(pi);
	return sent?.message?.content ?? "";
}

/** The `>` lines a notice's content carries, which is the model's half of the bodies. */
function bodyLines(content: string): string[] {
	return content.split("\n").filter((line) => line.startsWith("> "));
}

describe("two sources' real bursts on one turn", () => {
	test("three waking jobs and a handoff each get a slot, so neither source takes every body", async () => {
		const jobs = ["j1", "j2", "j3"].map((id, index) =>
			jobRecord({ id, wake: true, status: "exited", exitCode: 0, startedAt: 1_000, finishedAt: 2_000 + index }),
		);
		const job = jobBurst(jobs);
		const mail = mailBurst([busMessage({ id: "m1", kind: "handoff", text: "the branch is yours" })]);
		const jobBodies = job.bodies ?? [];
		const mailBodies = mail.bodies ?? [];

		const content = await turn([job, mail]);
		const bodies = bodyLines(content);

		// The facts the rule is stated with: both sources had something worth reading.
		expect(jobBodies).toHaveLength(3);
		expect(mailBodies).toHaveLength(2);
		expect(bodies).toHaveLength(3);
		// One source per slot, oldest first, then a second pass: no source is starved.
		expect(bodies.filter((line) => mailBodies.some((body) => line === shown(body)))).toHaveLength(1);
		expect(bodies.filter((line) => jobBodies.some((body) => line === shown(body)))).toHaveLength(2);
		// And the mail is still counted in the model's lines, not only in its body.
		expect(content).toContain("- session-bus: 1 handoff");
	});

	test("a source with no bodies takes no slot, so the budget goes to the sources that have one", async () => {
		const quiet = jobBurst([jobRecord({ id: "j1", status: "exited", exitCode: 1, finishedAt: 2_000 })]);
		const mail = mailBurst([busMessage({ id: "m1", kind: "message", text: "is checkout.ts free?" })]);
		const waking = jobBurst([jobRecord({ id: "j2", wake: true, status: "exited", exitCode: 0, finishedAt: 2_100 })]);

		const bodies = bodyLines(await turn([quiet, mail, waking]));

		// A finished job nobody woke for adds no body, so the waking one's line is what is spent.
		expect(bodies).toEqual([shown((waking.bodies ?? [])[0] ?? "")]);
	});
});

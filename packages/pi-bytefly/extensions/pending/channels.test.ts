/**
 * The collect and the settle across more than one source: what a merge has to
 * survive when a source misbehaves.
 *
 * A merge is the only place four independent extensions meet, so its failures are
 * the ones no single source's suite can see: a source whose own answer throws, an
 * answer that arrives after the notice was built, and a settle that must reach the
 * one source it names.
 */

import { describe, expect, test } from "bun:test";
import { isNotice, noticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { pendingNotice } from "./pending.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { createFakePi, emit, emitFirst } from "../../../../test/helpers/fakes.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import pending from "./index.ts";
import { askTurn, pendingBurst } from "../../../../test/helpers/pending.ts";
import { waitFor } from "../../../../test/helpers/process.ts";

/** The extension on a fake host; each case adds its own listeners. */
function mount() {
	const fake = createFakePi();
	pending(fake.pi);
	return fake;
}

describe("the collect across sources", () => {
	test("merges every source, oldest burst first", async () => {
		const fake = mount();
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) =>
			event.add([pendingBurst({ source: "job", at: 30 })]),
		);
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) =>
			event.add([pendingBurst({ source: "session-bus", headline: "1 handoff", at: 10 })]),
		);

		const lines = (await askTurn(fake.pi))?.message?.content.split("\n") ?? [];

		expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual(["- session-bus", "- job"]);
	});

	test("a source that cannot answer costs its line but not the notice, and the notice names it", async () => {
		const fake = mount();
		let armed = false;
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add([pendingBurst()]));
		registerPendingChannel(fake.pi, {
			source: "session-bus",
			expand: "`team read`",
			runtime: { load: () => {}, shutdown: async () => {} },
			pending: () => {
				throw new Error("this source cannot answer");
			},
			settle: () => {},
			// Called once the two listeners are on, so a case can wait without asking the drain's
			// channel — a probe is a collect, and a collect is what spends the outage's one line.
			onSessionStart: () => {
				armed = true;
			},
		});
		await emit(fake.pi, "session_start", {}, {});
		// The listeners are armed when the source's own load lands, which is a module import away.
		await waitFor(() => armed);

		const lines = (await askTurn(fake.pi))?.message?.content.split("\n") ?? [];

		// The source speaks for itself, so the merge loses no line, and a status leads them all.
		expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual(["- session-bus", "- job"]);
		expect(lines[1]).toBe("- session-bus: could not report what it owes — `team read`");
	});

	test("an answer that arrives after the notice is built is the next turn's", async () => {
		const fake = mount();
		let late: ((bursts: PendingBurst[]) => void) | undefined;
		let collects = 0;
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => {
			collects += 1;
			if (collects === 1) {
				late = event.add;
				return;
			}
			event.add([pendingBurst({ source: "watch", headline: "1 watched line matched" })]);
		});

		// The first turn asks and nobody has answered by the time it returns.
		expect(await askTurn(fake.pi)).toBeUndefined();
		// Answering into that door now is answering a notice already built and gone.
		late?.([pendingBurst({ source: "job" })]);

		const second = await askTurn(fake.pi);
		expect(second?.message?.content).not.toContain("- job:");
		expect(second?.message?.content).toContain("- watch: 1 watched line matched");
	});

	test("a settle reaches only the source it names", async () => {
		const fake = mount();
		const heard: string[] = [];
		fake.pi.events.on(PENDING_SETTLE_CHANNEL, (event: { source: string }) => {
			if (event.source === "watch") heard.push("watch");
		});
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) =>
			event.add([pendingBurst({ source: "watch", ids: ["w3"] })]),
		);

		await askTurn(fake.pi);

		expect(heard).toEqual(["watch"]);
	});
});

describe("the context it prunes", () => {
	test("keeps the newest pending notice, leaves every other source's alone", async () => {
		const fake = mount();
		const earlier = {
			role: "custom",
			customType: "my-pi-agent/notice",
			content: "a",
			details: pendingNotice([pendingBurst()])?.details,
		};
		const newest = {
			role: "custom",
			customType: "my-pi-agent/notice",
			content: "b",
			details: pendingNotice([pendingBurst()])?.details,
		};
		const other = {
			...noticeMessage({
				content: "a job, reported by an older build",
				details: { source: "job", title: "1 finished" },
			}),
			role: "custom",
		};
		const messages = [earlier, { role: "user", content: "hello" }, other, newest] as never[];

		const kept = await emitFirst(fake.pi, "context", { messages }, {});

		expect(kept.messages.map((message: { content: unknown }) => message.content)).toEqual([
			"hello",
			"a job, reported by an older build",
			"b",
		] as never);
		expect(kept.messages.filter((message: never) => isNotice(message))).toHaveLength(2);
	});
});

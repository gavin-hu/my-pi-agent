/**
 * The collect and the settle across more than one source: what a merge has to
 * survive when a source misbehaves.
 *
 * A merge is the only place four independent extensions meet, so its failures are
 * the ones no single source's suite can see: a listener that throws half way, an
 * answer that arrives after the notice was built, and a settle that must reach the
 * one source it names.
 */

import { describe, expect, test } from "bun:test";
import { isNotice, noticeMessage } from "../../lib/host/notice.ts";
import { pendingNotice } from "../../lib/host/pending.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "../../lib/host/events.ts";
import { createFakePi, emitFirst } from "../../test/helpers/fakes.ts";
import pending from "./index.ts";
import { askTurn, pendingBurst } from "../../test/helpers/pending.ts";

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

	test("a source that throws costs its line and not the notice", async () => {
		const fake = mount();
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add([pendingBurst()]));
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, () => {
			throw new Error("this source cannot answer");
		});

		const sent = await askTurn(fake.pi);

		expect(sent?.message?.content).toContain("job: 1 background job finished");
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

/**
 * The entry: the hooks it registers, and the one long-lived resource it arms.
 *
 * The factory registers and the listener is armed on `session_start`, because a
 * reload replaces the runtime: an armed nudge from the old one would answer a bus
 * with no drain behind it.
 */

import { describe, expect, test } from "bun:test";
import { PENDING_COLLECT_CHANNEL, PENDING_NUDGE_CHANNEL, type PendingBurst, type PendingCollectEvent } from "../../lib/host/pending.ts";
import { createFakePi, emit } from "../../test/helpers/fakes.ts";
import pending from "./index.ts";
import { pendingBurst } from "../../test/helpers/pending.ts";

describe("the entry", () => {
	test("registers the drain's hooks", () => {
		const fake = createFakePi();
		pending(fake.pi);

		expect([...fake.handlers.keys()].sort()).toEqual([
			"agent_settled",
			"agent_start",
			"before_agent_start",
			"context",
			"session_shutdown",
			"session_start",
		]);
	});

	test("arms the nudge on a session start and releases it on shutdown", async () => {
		const fake = createFakePi();
		pending(fake.pi);
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add([pendingBurst({ wake: true })]));

		// Nothing armed yet: a nudge before the session starts is nobody's.
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(fake.customMessages).toEqual([]);

		await emit(fake.pi, "session_start", { type: "session_start", reason: "startup" }, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(fake.customMessages).toHaveLength(1);

		await emit(fake.pi, "session_shutdown", { type: "session_shutdown", reason: "quit" }, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(fake.customMessages).toHaveLength(1);
	});

	test("a second session start re-arms one listener rather than two", async () => {
		const fake = createFakePi();
		pending(fake.pi);
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add([pendingBurst({ wake: true })]));

		await emit(fake.pi, "session_start", { type: "session_start", reason: "startup" }, {});
		await emit(fake.pi, "session_start", { type: "session_start", reason: "reload" }, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});

		expect(fake.customMessages).toHaveLength(1);
	});
});

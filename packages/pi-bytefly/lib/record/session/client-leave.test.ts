/**
 * The unregister seam's caller side: what an extension asks the bus, and what it is told when the bus
 * is not there.
 *
 * `team` asks through this module because a command has no `ctx.executeTool`, so the one thing a
 * suite here owes is the handshake itself: the channel, the payload, and the sentence a session
 * with no bus loaded reads instead of a promise that never settles. The leave's own effects are the
 * bus's, in `extensions/team/mail/leave.test.ts`.
 */
import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { requestHost as host } from "../../../../../test/helpers/session-request.ts";
import { registeredRecord } from "../../../../../test/helpers/bus.ts";
import { SESSION_UNREGISTER_REQUEST, unregister, type UnregisterRequest } from "./client.ts";

describe("unregister", () => {
	test("asks the bus once, on its own channel, and reports the row it removed", async () => {
		const record = registeredRecord("tom", { armed: true, wake: false }, "s2");
		const { host: pi, emitted } = host<UnregisterRequest>((request) =>
			request.respond({ ok: true, removed: true, record, released: ["src/api/pay.ts"] }),
		);
		const ctx = { cwd: "/repo/peer" } as unknown as ExtensionContext;

		expect(await unregister(pi as never, ctx)).toEqual({
			ok: true,
			removed: true,
			record,
			released: ["src/api/pay.ts"],
		});
		expect(emitted).toHaveLength(1);
		expect(emitted[0]?.channel).toBe(SESSION_UNREGISTER_REQUEST);
		// The payload carries the context the bus answers through, and nothing else: an unregister
		// names no row, because it is this session's own that goes.
		expect((emitted[0]?.data as UnregisterRequest).ctx).toBe(ctx);
	});

	test("carries a session the bus never recorded, rather than reading it as a refusal", async () => {
		const { host: pi } = host<UnregisterRequest>((request) => request.respond({ ok: true, removed: false }));

		expect(await unregister(pi as never, {} as never)).toEqual({ ok: true, removed: false });
	});

	test("answers with the bus's sentence when it refuses, and takes the first answer only", async () => {
		const { host: pi } = host<UnregisterRequest>((request) => {
			request.respond({ ok: false, error: "the bus is not started." });
			request.respond({ ok: true, removed: false });
		});

		expect(await unregister(pi as never, {} as never)).toEqual({ ok: false, error: "the bus is not started." });
	});

	test("says the bus is not loaded instead of waiting for a listener that is not there", async () => {
		const { host: pi, emitted } = host<UnregisterRequest>(undefined, { loaded: false });

		expect(await unregister(pi as never, {} as never)).toEqual({
			ok: false,
			error: "the session bus is not loaded",
		});
		expect(emitted).toEqual([]);
	});
});

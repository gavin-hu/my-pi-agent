/**
 * The three fields one send carries: the key that folds a resend, the id it answers, and the card
 * it is about.
 *
 * The request is the one path `board` and `team` take, and a field a caller sets but the seam drops
 * is a field nobody gets — which is what this suite exists to catch. `session-tool.test.ts` owns the
 * rest of the caller side (the answers, an unloaded bus, and the not-delivered line).
 *
 * It is its own suite because that file is at the suite bar.
 */

import { describe, expect, test } from "bun:test";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { requestHost as host } from "../../../../../test/helpers/session-request.ts";
import { SESSION_SEND_REQUEST, type SessionSendRequest, send } from "./client.ts";

/** A host that answers the send channel, so a request has somewhere to land. */
function answerSend() {
	return host<SessionSendRequest>((request) => request.respond({ ok: true, delivered: ["billing-core"], failed: [] }));
}

describe("the fields a send carries", () => {
	test("the request passes the key, the id it answers and the card it is about", async () => {
		const { host: pi, emitted } = answerSend();
		await send(pi as never, fakeCtx().ctx, {
			kind: "event",
			to: "billing-core",
			text: "signed",
			key: "sign:4",
			replyTo: "a1b2c3",
			about: "4",
		});
		expect(emitted.map((entry) => entry.channel)).toEqual([SESSION_SEND_REQUEST]);
		expect((emitted[0]?.data as SessionSendRequest).input).toEqual({
			kind: "event",
			to: "billing-core",
			text: "signed",
			key: "sign:4",
			replyTo: "a1b2c3",
			about: "4",
		});
	});

	test("a send with no fields asks for none, rather than sending them undefined", async () => {
		const { host: pi, emitted } = answerSend();
		await send(pi as never, fakeCtx().ctx, { kind: "ask", to: "billing-core", text: "how is it going?" });
		// The payload is the caller's own input, not a flattened argument list: absent stays absent,
		// which is the one thing the bus's `settleSend` reads.
		expect((emitted[0]?.data as SessionSendRequest).input).toEqual({
			kind: "ask",
			to: "billing-core",
			text: "how is it going?",
		});
		expect("key" in (emitted[0]?.data as SessionSendRequest).input).toBe(false);
	});
});

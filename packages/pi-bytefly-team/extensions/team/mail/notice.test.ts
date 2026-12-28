/**
 * The mail burst: the counted line the model reads, the rows the drawer paints, and the handoff
 * bodies that carry the work itself instead of a bare count.
 */

import { describe, expect, test } from "bun:test";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { BusMessage } from "../session/mail.ts";
import { HANDOFF_PREVIEW } from "./format.ts";
import { MAIL_EXPAND, mailBurst } from "./notice.ts";

function message(overrides: Partial<BusMessage> & Pick<BusMessage, "id" | "kind">): BusMessage {
	return {
		from: "peer",
		fromLabel: "sam",
		to: "me",
		toLabel: "gavin",
		text: "hello",
		at: 10,
		...overrides,
	};
}

describe("mailBurst", () => {
	test("a handoff burst leads with the work and the hint that explains it", () => {
		const long = "work ".repeat(200);
		const handoff = message({
			id: "h1",
			kind: "handoff",
			fromLabel: "api-core",
			text: long,
			paths: ["src/a.ts", "src/b.ts"],
			at: 50,
		});
		const burst = mailBurst([handoff], true);
		expect(burst.source).toBe("session-bus");
		expect(burst.count).toBe(1);
		expect(burst.headline).toBe("1 handoff");
		expect(burst.expand).toBe(MAIL_EXPAND);
		expect(burst.ids).toEqual(["h1"]);
		expect(burst.wake).toBe(true);
		expect(burst.at).toBe(50);
		expect(burst.rows).toEqual([
			{
				label: `api-core${SEPARATORS.item}handoff`,
				detail: long.slice(0, 200),
				severity: "info",
			},
		]);
		expect(burst.bodies).toHaveLength(2);
		expect(burst.bodies?.[0]).toContain(`api-core${SEPARATORS.item}handoff${SEPARATORS.item}`);
		expect(burst.bodies?.[0]).toContain("(src/a.ts, src/b.ts)");
		expect(burst.bodies?.[0]).toContain("…");
		expect(burst.bodies?.[0]?.length).toBeGreaterThan(HANDOFF_PREVIEW);
		expect(burst.bodies?.[1]).toContain("handoff is work you now own");
		expect(burst.bodies?.[1]).toContain("`team read`");
	});

	test("a mixed burst counts messages, carries only handoff bodies, and warns on events", () => {
		const handoff = message({
			id: "h2",
			kind: "handoff",
			text: "own the fix",
			toRole: "lead",
			toLabel: "ada",
			replyTo: "ask-1",
			about: "#123",
			at: 30,
		});
		const event = message({ id: "e1", kind: "event", text: "note", at: 5 });
		const prose = message({ id: "m1", kind: "message", text: "hi", at: 20 });
		const burst = mailBurst([handoff, event, prose]);
		expect(burst.headline).toBe("3 new messages");
		expect(burst.count).toBe(3);
		expect(burst.ids).toEqual(["h2", "e1", "m1"]);
		expect(burst.wake).toBe(false);
		expect(burst.at).toBe(5);
		expect(burst.rows?.map((row) => row.severity)).toEqual(["info", "warn", "info"]);
		expect(burst.bodies).toHaveLength(2);
		expect(burst.bodies?.[0]).toContain("to lead → ada");
		expect(burst.bodies?.[0]).toContain("re: ask-1");
		expect(burst.bodies?.[0]).toContain("about: #123");
		expect(burst.bodies?.[0]).not.toContain("()");
	});

	test("a burst without handoffs omits bodies and clips plain previews", () => {
		const long = "x".repeat(240);
		const burst = mailBurst([
			message({ id: "m2", kind: "message", text: long, at: 8 }),
			message({ id: "e2", kind: "event", text: "line one\nline two", at: 3 }),
		]);
		expect(burst.headline).toBe("2 new messages");
		expect(burst.wake).toBe(false);
		expect(burst.at).toBe(3);
		expect("bodies" in burst).toBe(false);
		expect(burst.rows?.[0]?.detail).toBe(long.slice(0, 200));
		expect(burst.rows?.[1]?.detail).not.toContain("\n");
		expect(burst.rows?.[1]?.severity).toBe("warn");
	});
});

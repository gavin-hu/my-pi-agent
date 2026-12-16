/**
 * The inbox's own half of the mail vocabulary: the asks a reply names and the text cap.
 *
 * The message guard and the inbox's arrival order are `lib/record/session/mail.test.ts`'s — the same
 * files, read for the shared seam every bus reader needs.
 */

import { describe, expect, test } from "bun:test";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { inboxAsk, MAX_SHOWN_ASKS, MAX_MESSAGE_TEXT, rememberAsks, shownAsk } from "./mail.ts";

const NOW = 1_700_000_000_000;

describe("the ask a reply names", () => {
	/** One message with the two fields a reply reads: its kind, and the words that name it. */
	function sent(kind: BusMessage["kind"], id: string, key?: string): BusMessage {
		return {
			id,
			from: "s-1",
			fromLabel: "lead",
			to: "s-2",
			toLabel: "core",
			kind,
			text: "?",
			at: NOW,
			...(key === undefined ? {} : { key }),
		};
	}

	test("finds a waiting ask by the key its asker gave it, and by the bus's own id", () => {
		const asked: BusMessage[] = [
			{
				id: "m-1",
				from: "s-1",
				fromLabel: "lead",
				to: "s-2",
				toLabel: "core",
				kind: "ask",
				text: "?",
				at: NOW,
				key: "a1b2c3",
			},
			{ id: "a1b2c4", from: "s-1", fromLabel: "lead", to: "s-2", toLabel: "core", kind: "ask", text: "?", at: NOW },
			{
				id: "m-2",
				from: "s-1",
				fromLabel: "lead",
				to: "s-2",
				toLabel: "core",
				kind: "message",
				text: "?",
				at: NOW,
				key: "a1b2c5",
			},
		];
		expect(inboxAsk(asked, "a1b2c3")?.id).toBe("m-1");
		expect(inboxAsk(asked, "a1b2c4")?.id).toBe("a1b2c4");
		// Only an ask answers a reply, and only its own words name it: a message's key is a resend's.
		expect(inboxAsk(asked, "a1b2c5")).toBeUndefined();
		expect(inboxAsk(asked, "a1b2c6")).toBeUndefined();
	});

	test("keeps the asks a read handed over, past the mail that read showed", () => {
		const page = [sent("ask", "m-1", "a1b2c3"), sent("message", "m-2", "a1b2c4"), sent("ask", "m-3")];
		const shown = rememberAsks([], page);
		// Only asks, and only the two words a reply names: a message's key is its resend's, not an ask's.
		expect(shown).toEqual([{ id: "m-1", key: "a1b2c3" }, { id: "m-3" }]);
		// A second read of the same mail adds nothing: the files stay until they are consumed.
		expect(rememberAsks(shown, page)).toEqual(shown);
		// An ask whose file went away is still answerable by either word; one never shown is not.
		expect(shownAsk(shown, "a1b2c3")?.id).toBe("m-1");
		expect(shownAsk(shown, "m-3")?.id).toBe("m-3");
		expect(shownAsk(shown, "ffff00")).toBeUndefined();
		// And the record is a page: the oldest falls off, the newest stays.
		const many = Array.from({ length: MAX_SHOWN_ASKS + 1 }, (_, index) => sent("ask", `m-${index}`));
		const capped = rememberAsks([], many);
		expect(capped).toHaveLength(MAX_SHOWN_ASKS);
		expect(shownAsk(capped, "m-0")).toBeUndefined();
		expect(shownAsk(capped, `m-${MAX_SHOWN_ASKS}`)?.id).toBe(`m-${MAX_SHOWN_ASKS}`);
	});
});

test("the text cap is the 4,000 characters the docs state", () => {
	expect(MAX_MESSAGE_TEXT).toBe(4_000);
});

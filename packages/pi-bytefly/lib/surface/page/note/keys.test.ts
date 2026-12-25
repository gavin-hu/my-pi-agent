import { describe, expect, test } from "bun:test";
import { type KeyGateEvent, keyRoute, peelEscape } from "./keys.ts";

function event(over: Partial<KeyGateEvent> = {}): KeyGateEvent {
	return { key: "j", preventDefault: () => {}, ...over };
}

function gate(
	over: Partial<{
		typing: (target: unknown) => boolean;
		modalOpen: boolean;
		sheetOpen: boolean;
		shortcutsOn: boolean;
	}> = {},
) {
	return {
		typing: over.typing ?? (() => false),
		modalOpen: () => over.modalOpen ?? false,
		sheetOpen: () => over.sheetOpen ?? false,
		...(over.shortcutsOn === undefined ? {} : { shortcutsOn: () => over.shortcutsOn ?? true }),
	};
}

describe("the shared key gate", () => {
	test("routes Escape before every other gate", () => {
		expect(keyRoute(event({ key: "Escape" }), gate({ typing: () => true, modalOpen: true, sheetOpen: true }))).toBe(
			"escape",
		);
	});

	test("blocks typing, modifiers, a modal, then routes ? to the sheet and the sheet's own keys blocked", () => {
		expect(keyRoute(event({ target: {} }), gate({ typing: () => true }))).toBe("blocked");
		expect(keyRoute(event({ ctrlKey: true }), gate())).toBe("blocked");
		expect(keyRoute(event(), gate({ modalOpen: true }))).toBe("blocked");
		expect(keyRoute(event({ key: "?" }), gate({ modalOpen: true }))).toBe("blocked");
		expect(keyRoute(event({ key: "?" }), gate())).toBe("toggle-sheet");
		expect(keyRoute(event({ key: "?" }), gate({ sheetOpen: true }))).toBe("toggle-sheet");
		expect(keyRoute(event(), gate({ sheetOpen: true }))).toBe("blocked");
		expect(keyRoute(event(), gate({ shortcutsOn: false }))).toBe("blocked");
		expect(keyRoute(event(), gate())).toBe("shortcut");
	});

	test("peels Escape layers in order and optionally prevents default", () => {
		const calls: string[] = [];
		let prevented = 0;
		const ev = {
			preventDefault: () => {
				prevented += 1;
			},
		};
		expect(
			peelEscape(
				[
					() => {
						calls.push("edit");
						return false;
					},
					() => {
						calls.push("compose");
						return true;
					},
					() => {
						calls.push("cancel");
						return true;
					},
				],
				ev,
				{ preventDefault: true },
			),
		).toBe(true);
		expect(calls).toEqual(["edit", "compose"]);
		expect(prevented).toBe(1);
		expect(peelEscape([() => false], ev)).toBe(false);
		expect(prevented).toBe(1);
	});
});

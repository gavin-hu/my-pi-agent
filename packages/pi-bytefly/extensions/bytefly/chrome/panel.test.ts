/**
 * The notice suites: the lines a notice draws, the component that memoizes them, and the
 * message renderer it registers. The shared setup comes from
 * `test/helpers/fixtures/bytefly-chrome.ts`.
 */
import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import type { NoticeDetails, NoticeSeverity } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { coloringTheme, createFakePi, fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { NoticeComponent, noticeLines } from "../notice/component.ts";
import { registerNotice } from "../notice/register.ts";

const details: NoticeDetails = {
	source: "job",
	title: "2 background jobs finished",
	items: [
		{ label: "j1 build", detail: "exit 0", severity: "ok" },
		{ label: "j2 test", detail: "exit 1", severity: "bad" },
	],
};

describe("noticeLines", () => {
	test("draws the source, the title, and one row per item", () => {
		const lines = noticeLines(details, fakeTheme, 80);
		expect(lines[0]).toContain("job");
		expect(lines[0]).toContain("2 background jobs finished");
		expect(lines[1]).toContain("j1 build");
		expect(lines[1]).toContain("exit 0");
		expect(lines[2]).toContain("j2 test");
	});

	test("caps the rows and notes the rest", () => {
		const many: NoticeDetails = {
			source: "watch",
			title: "many",
			items: Array.from({ length: 12 }, (_, index) => ({ label: `row ${index + 1}` })),
		};
		const lines = noticeLines(many, fakeTheme, 80);
		expect(lines).toHaveLength(10);
		expect(lines.at(-1)).toContain("4 more");
	});

	test("falls back for a severity the stored data does not know", () => {
		// `details` crosses a session-JSON boundary, so a hand-edited or older
		// message can carry a word the config has no role for; the rail must still
		// be painted instead of asking the theme for an unknown token.
		const unknown: NoticeDetails = {
			source: "job",
			title: "x",
			severity: "loud" as NoticeSeverity,
			items: [{ label: "row", severity: "shout" as NoticeSeverity }],
		};
		const text = noticeLines(unknown, coloringTheme, 80).join("\n");
		expect(text).toContain("╎");
		expect(text).toContain("◌");
		expect(text).not.toContain("[undefined]");
	});

	test("sanitizes an untrusted label", () => {
		const evil: NoticeDetails = {
			source: "job",
			title: "x",
			items: [{ label: "a\u001b[31mb\u009dc" }],
		};
		expect(noticeLines(evil, fakeTheme, 80).join("\n")).not.toContain("\u001b");
	});

	test("clips every line to the width it was given", () => {
		const wide: NoticeDetails = {
			source: "job",
			title: "a headline that is far too long for the terminal",
			items: [{ label: "a row that is also far too long for the terminal" }],
		};
		for (const line of noticeLines(wide, fakeTheme, 20)) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(20);
		}
		expect(stripTerminalSequences(noticeLines(wide, fakeTheme, 20)[1] ?? "").endsWith("…")).toBe(true);
	});

	test("paints the source in the accent role", () => {
		expect(noticeLines(details, coloringTheme, 80)[0]).toContain("[accent]job");
	});

	test("puts the headline at the margin and the rows behind the rail", () => {
		const lines = noticeLines(details, fakeTheme, 80);
		expect(lines[0]?.startsWith("job")).toBe(true);
		expect(lines[0]).toContain("2 background jobs finished");
		expect(lines[1]?.startsWith("╎ ")).toBe(true);
		expect(lines[1]?.startsWith("╎  ")).toBe(false);
	});

	test("draws a configured rail glyph", () => {
		const lines = noticeLines(details, fakeTheme, 80, 0, "│");
		expect(lines[1]?.startsWith("│ ")).toBe(true);
	});

	test("paints the rail by the notice's worst severity", () => {
		expect(noticeLines(details, coloringTheme, 80)[1]).toContain("[error]╎");
		const clean: NoticeDetails = { source: "job", title: "all good", items: [{ label: "j1", severity: "ok" }] };
		expect(noticeLines(clean, coloringTheme, 80)[1]).toContain("[dim]╎");
	});

	test("paints the headline's title by the notice's own severity", () => {
		const unpriced: NoticeDetails = { source: "bytefly", title: "No rate for 3 records", severity: "warn" };
		expect(noticeLines(unpriced, coloringTheme, 80)[0]).toContain("[warning]No rate for 3 records");

		const failed: NoticeDetails = { source: "job", title: "the build failed", severity: "bad" };
		expect(noticeLines(failed, coloringTheme, 80)[0]).toContain("[error]the build failed");

		const routine: NoticeDetails = { source: "job", title: "2 background jobs finished", severity: "info" };
		expect(noticeLines(routine, coloringTheme, 80)[0]).toContain("[text]2 background jobs finished");
	});

	test("keeps a row's label at body text however severe the row is", () => {
		// `details` carries one `ok` row and one `bad` one; the rail goes red for the
		// failure, and only the glyphs state each row's verdict.
		const text = noticeLines(details, coloringTheme, 80).join("\n");
		expect(text).toContain("[text]2 background jobs finished");
		expect(text).toContain("[text]j2 test");
		expect(text).not.toContain("[error]j2 test");
	});

	test("insets the whole block by Pi's output pad", () => {
		const lines = noticeLines(details, fakeTheme, 80, 1);
		expect(lines[0]?.startsWith(" job")).toBe(true);
		expect(lines[1]?.startsWith(" ╎ ")).toBe(true);
	});

	test("clips a padded line to the width it was given", () => {
		for (const line of noticeLines(details, fakeTheme, 20, 4)) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(20);
		}
	});

	test("leads every row with its own severity glyph", () => {
		const clean: NoticeDetails = { source: "job", title: "all good", items: [{ label: "j1", severity: "ok" }] };
		expect(noticeLines(clean, coloringTheme, 80).join("\n")).toContain("[success]");
		expect(noticeLines(details, coloringTheme, 80).join("\n")).toContain("[error]");
	});
});

describe("NoticeComponent", () => {
	test("memoizes on width and drops the memo on invalidate", () => {
		const component = new NoticeComponent(details, fakeTheme, 1, "╎");
		const first = component.render(80);

		expect(component.render(80)).toBe(first);
		expect(component.render(40)).not.toBe(first);

		const narrow = component.render(40);
		component.invalidate();
		expect(component.render(40)).not.toBe(narrow);
	});
});

describe("registerNotice", () => {
	test("registers one renderer under the shared type", () => {
		const { pi, messageRenderers } = createFakePi();
		registerNotice(pi);
		expect(messageRenderers.has(NOTICE_TYPE)).toBe(true);
	});

	test("renders a notice and skips a message without details", () => {
		const { pi, messageRenderers } = createFakePi();
		registerNotice(pi);
		const renderer = messageRenderers.get(NOTICE_TYPE);

		const message = {
			customType: NOTICE_TYPE,
			content: "x",
			display: true,
			details: { source: "job", title: "done" },
		};
		expect(renderer(message, { expanded: false, outputPad: 0 }, fakeTheme).render(60).join("\n")).toContain("done");

		expect(
			renderer({ customType: NOTICE_TYPE, content: "x", display: true }, { expanded: false, outputPad: 0 }, fakeTheme),
		).toBeUndefined();
	});
});

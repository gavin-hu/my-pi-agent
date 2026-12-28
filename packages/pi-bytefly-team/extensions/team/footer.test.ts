/**
 * The team pack's footer contribution: the teammate/mail cells, their slots, the refresh/reset
 * lifecycle, and the teammate-name fallback rule.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { FOOTER_LADDER } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { createTeamFooter, mailSegment, teammateNameOf, teammateSegment } from "./tui/footer.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const plainFacts = { theme: plainTheme, statuses: new Map<string, string>() };
const ctx = { cwd: "/repo" } as unknown as ExtensionContext;
const pi = {} as ExtensionAPI;

function text(value: string | null | undefined): string {
	return stripTerminalSequences(value ?? "");
}

describe("the team footer cells", () => {
	test("a teammate cell needs a name and marks the seat or the join", () => {
		expect(teammateSegment(null, new Map(), plainTheme)).toBeNull();
		expect(teammateSegment("  ", new Map(), plainTheme)).toBeNull();
		const joined = teammateSegment("Ada", new Map(), plainTheme);
		expect(text(joined?.text)).toContain(GLYPHS.paired);
		expect(text(joined?.text)).toContain("Ada");
		expect(joined?.shifts).toEqual([]);
		expect(joined?.drop).toBe(FOOTER_LADDER.leadingCell);
		const seated = teammateSegment("Ada", new Map([[STATUS_KEYS.heldMode, "lead"]]), plainTheme);
		expect(text(seated?.text)).toContain(GLYPHS.flag);
	});

	test("the mail badge asks for a name and a positive count", () => {
		expect(mailSegment(null, 2, plainTheme)).toBeNull();
		expect(mailSegment("Ada", 0, plainTheme)).toBeNull();
		const badge = mailSegment("Ada", 2, plainTheme);
		expect(text(badge?.text)).toBe(`${GLYPHS.envelope} 2`);
		expect(text(badge?.shifts[0]?.text)).toBe(`${GLYPHS.envelope}2`);
		expect(badge?.shifts[0]?.rung).toBe(FOOTER_LADDER.badgeSpace);
		expect(badge?.shifts[0]?.together).toBe(true);
		expect(badge?.drop).toBeNull();
	});
});

describe("createTeamFooter", () => {
	test("refreshes its own reads and contributes both slots on change", async () => {
		let name: string | null = null;
		let mail = 0;
		let reads = 0;
		const contribution = createTeamFooter(pi, {
			readName: async () => {
				reads += 1;
				return name;
			},
			readMail: async () => mail,
		});
		expect(contribution.id).toBe("team");
		expect(await contribution.refresh(ctx)).toBe(true);
		expect(await contribution.refresh(ctx)).toBe(false);
		expect(contribution.cells(plainFacts).every((cell) => cell.segment === null)).toBe(true);

		name = "Ada";
		mail = 2;
		expect(await contribution.refresh(ctx)).toBe(true);
		expect(reads).toBe(3);
		const cells = contribution.cells({
			theme: plainTheme,
			statuses: new Map([[STATUS_KEYS.heldMode, "lead"]]),
		});
		const teammate = cells.find((cell) => cell.segment?.id === "teammate");
		const mailCell = cells.find((cell) => cell.segment?.id === "mail");
		expect(teammate?.slot).toEqual({ line: 1, zone: "left", before: "cwd" });
		expect(mailCell?.slot).toEqual({ line: 1, zone: "right", after: "alert" });
		expect(text(teammate?.segment?.text)).toContain(GLYPHS.flag);
		expect(text(mailCell?.segment?.text)).toBe(`${GLYPHS.envelope} 2`);
	});

	test("reset drops held state so the next session reads fresh", async () => {
		const contribution = createTeamFooter(pi, {
			readName: async () => "Ada",
			readMail: async () => 3,
		});
		await contribution.refresh(ctx);
		expect(contribution.cells(plainFacts).some((cell) => cell.segment !== null)).toBe(true);
		contribution.reset?.();
		expect(contribution.cells(plainFacts).every((cell) => cell.segment === null)).toBe(true);
		expect(await contribution.refresh(ctx)).toBe(true);
	});

	test("a failed read leaves the last held cells", async () => {
		let fail = false;
		const contribution = createTeamFooter(pi, {
			readName: async () => {
				if (fail) throw new Error("roster unreadable");
				return "Ada";
			},
			readMail: async () => 1,
		});
		await contribution.refresh(ctx);
		fail = true;
		expect(await contribution.refresh(ctx)).toBe(false);
		const cells = contribution.cells(plainFacts);
		expect(cells.find((cell) => cell.segment?.id === "teammate")?.segment).not.toBeNull();
		expect(cells.find((cell) => cell.segment?.id === "mail")?.segment).not.toBeNull();
	});
});

describe("teammateNameOf", () => {
	test("answers the recorded team name first", async () => {
		await expect(teammateNameOf({ details: { team: { name: "Ada" } }, label: "gavin" }, ["gavin"])).resolves.toBe(
			"Ada",
		);
	});

	test("falls back to the configured name the label matches without case", async () => {
		await expect(teammateNameOf({ label: "Gavin" }, ["gavin", "ada"])).resolves.toBe("gavin");
	});

	test("answers null when neither the record nor the list names it", async () => {
		await expect(teammateNameOf({ label: "unknown" }, ["gavin"])).resolves.toBeNull();
	});
});

/**
 * What the picker says after an action — completed, refused, or never attempted.
 *
 * `format.test.ts` holds the words; this holds the part a pure function cannot prove, which is
 * that the picker asks and reads the answer — that a refusal leaves the focus where it was
 * instead of moving it to a note that does not exist, and that a note past the tool's own cap
 * is turned away before the store is asked at all.
 */

import { describe, expect, test } from "bun:test";
import { settle } from "../../../../../test/helpers/process.ts";
import { MAX_ENTRY_CHARS } from "../schema.ts";
import { pickerOver } from "../../../../../test/helpers/fixtures/memory.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

describe("MemoryPickerComponent notices", () => {
	test("an update whose note vanished says so, and writes nothing", async () => {
		const h = pickerOver({
			project: ["a note"],
			overrides: { update: async () => false },
		});

		h.input("e");
		for (const key of "a better note") h.input(key);
		h.input("\r");
		await settle();

		expect(h.text()).toContain("That note is no longer here.");
		expect(h.text()).not.toContain("Updated project note.");
		expect(h.entries.project).toEqual([{ text: "a note" }]);
		// The focus stayed on the note, so Enter opens it again.
		h.input("\r");
		expect(h.text()).toContain("Memory \u00b7 Edit project");
		expect(h.text()).toContain("a note");
	});

	test("a note past the tool's cap is refused with the same number, before the store is asked", async () => {
		const added: string[] = [];
		const h = pickerOver({
			overrides: {
				add: async (_scope, text) => {
					added.push(text);
					return { changed: true };
				},
			},
		});

		h.input("a");
		for (const key of "x".repeat(MAX_ENTRY_CHARS + 1)) h.input(key);
		h.input("\r");
		await settle();

		// The sentence is built from the tool's constant, so the two cannot drift apart.
		expect(h.text()).toContain(overLimit("The note", MAX_ENTRY_CHARS + 1, MAX_ENTRY_CHARS));
		expect(added).toEqual([]);
	});

	test("a forget that matched nothing says so, and leaves the note on screen", async () => {
		const h = pickerOver({
			project: ["still here"],
			overrides: { forget: async () => false },
		});

		h.input("d");
		h.input("y");
		await settle();

		expect(h.text()).toContain("That note was already gone.");
		expect(h.text()).not.toContain("Forgot project note.");
		// The note is still there and still focused, so a second `d` names the same one.
		h.input("d");
		expect(h.text()).toContain('Forget project note "still here"? y/N');
	});
});

/**
 * The words a session is named by: its name or its id's tail, and the actor a card op is made as.
 *
 * The shapes are two entries' (`board` prints an owner and a chip, the round prints a member line), so
 * what is asserted here is the vocabulary itself: one word per session however many surfaces draw it,
 * the id a card keeps riding beside it, and a register's answer read as the line says it.
 */

import { describe, expect, test } from "bun:test";
import type { SessionRecord } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
import { actorOf, stateOfRecord, wordOf } from "./who.ts";

const NAMED = { id: "s-9f2c41aa", name: "gavin" };
const UNNAMED = { id: "s-9f2c41aa" };

describe("the word a surface prints for a session", () => {
	test("is the name the team gave it", () => {
		expect(wordOf(NAMED)).toBe("gavin");
	});

	test("is the id's tail while nobody has taken one, so a line is never blank", () => {
		expect(wordOf(UNNAMED)).toBe("2c41aa");
		expect(wordOf(UNNAMED)).not.toBe("");
	});

	test("is a word rather than nothing when the host reports no id at all", () => {
		expect(wordOf({})).toBe("session");
	});
});

describe("the actor a card op is made as", () => {
	test("is the word as its label and the id as the owner a card keeps", () => {
		expect(actorOf(NAMED)).toEqual({ id: "s-9f2c41aa", label: "gavin" });
	});

	test("rides the seat along, because it is a fact about the session and not a name", () => {
		expect(actorOf({ ...NAMED, seat: "held" })).toEqual({ id: "s-9f2c41aa", label: "gavin", seat: "held" });
	});

	test("has no id to hand when the host reports none, and still names the write", () => {
		expect(actorOf({})).toEqual({ label: "session" });
	});
});

describe("what a register answered, as a line reads it", () => {
	const record = (watching?: { armed: boolean }): SessionRecord => ({ watching }) as SessionRecord;

	test("is the name it took, and whether mail is listened for", () => {
		expect(stateOfRecord(record({ armed: true }), "gavin")).toEqual({ name: "gavin", listening: true });
		expect(stateOfRecord(record({ armed: false }), "gavin")).toEqual({ name: "gavin", listening: false });
	});

	test("says nothing about a fact the record does not carry, rather than guessing one", () => {
		expect(stateOfRecord(record(), undefined)).toEqual({});
	});
});

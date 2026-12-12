import { describe, expect, test } from "bun:test";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { browseDoor } from "./browse.ts";

describe("the browse door", () => {
	test("registers /browse and a session start without opening a page", () => {
		const fake = createFakePi();
		browseDoor(fake.pi);
		expect([...fake.commands.keys()]).toEqual(["browse"]);
		expect(fake.handlers.get("session_start")).toHaveLength(1);
	});

	test("asks no enable switch of its own — the entry owns the one", () => {
		const fake = createFakePi();
		browseDoor(fake.pi);
		expect([...fake.commands.keys()]).toEqual(["browse"]);
	});
});

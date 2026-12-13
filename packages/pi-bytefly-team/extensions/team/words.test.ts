/**
 * `/board` — the words it knows, the slots and flags each declares, and what a line it cannot read is
 * told.
 *
 * The vocabulary is the user-facing contract: one table carries each word's spelling, the card and term
 * slots it takes and its flags, and the description, the completer and the parser read that one table. A
 * flag a row does not declare is refused **by name** — the case that matters, because the hand-counted
 * scan this replaced read a mistyped flag as the card's tail and dropped it, so `/board sign 4 --rote x`
 * signed the card while the person believed the line had been refused. A retired word gets the same
 * treatment: the mistype line is the migration, and it names the word that replaced it.
 *
 * Its own suite because `commands.test.ts`, which held both the words and the page's lifecycle,
 * crossed the 400-line bar doing it; `test/suite-manifest.ts` declares this one and the page suite
 * keeps the cases that touch the page.
 */

import { describe, expect, test } from "bun:test";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { fakeBoardSession, pageWithNoRecording, runBoard as run } from "../../../../test/helpers/board-command.ts";
import { BOARD_COMMAND, AWAY_WORDS, BOARD_WORDS, type BoardWord, registerCommands } from "./commands.ts";
import { stubDeferred } from "../../../../test/helpers/board.ts";

/** A word as the warning lists it: the word and its slots, never its flags. */
const short = (entry: BoardWord): string => {
	const slots = [entry.card === true ? "<id>" : undefined, entry.tail?.slot].filter(
		(slot): slot is string => slot !== undefined,
	);
	return [`/board ${entry.word}`, ...slots].join(" ");
};

/** A word as the description carries it: the same, with its flags spelled out. */
const long = (entry: BoardWord): string => {
	const flags = (entry.flags ?? []).map((flag) => ` ${flag.name} ${flag.slot}`).join("");
	return `${short(entry).replace("/board ", "")}${flags}`;
};

describe("/board's words", () => {
	test("names every word it accepts, in the order a user meets them", () => {
		// The vocabulary is the user-facing contract, so it is literal here: the page's pair, then the
		// pen's three, then the session's own. A word that writes something the `board` tool owns is not on
		// this surface — which is why there is no lane, contract or sweep word to list, and no flag at all,
		// because a flag standing where a word goes is what used to make the bare word branch. `land` is
		// here because publishing a signature is the keyboard's act, not the tool's (#1736): the two
		// callers who need it are the person who signed and the session that may not take the seat.
		expect(BOARD_WORDS.map((entry) => long(entry))).toEqual([
			"open",
			"close",
			"sign <id> --why <sentence>",
			"hold <id> --why <sentence>",
			"land <id>",
			"next",
		]);
	});

	test("answers a word that moved with the door that owns it", async () => {
		// The spelling, and the half-sentence the crossing adds to this command's own line: the seat's is a
		// command a person types, while the sweep and the hand are calls only a session makes. The list
		// is the table's, in the table's own order, so a row added there is a word with no line here.
		const moved: ReadonlyArray<readonly [string, string]> = [
			["lead", "that door is /lead take"],
			["seat", "that door is /lead"],
			["steal", "that door is /lead steal"],
			["team", "that door is /team"],
			["status", "that door is /team"],
			["approve", "that door is /board sign <id>"],
			["review", "that door is /board sign <id>"],
			["exit", "that door is /board close"],
			["stop", "that door is /board close"],
			["archive", "card sweep <id> is the card tool's, and a session on the team runs it"],
			["delegate", "card hand <id> is the card tool's, and the session holding the card runs it"],
		];
		expect(AWAY_WORDS.map((away) => away.typed)).toEqual(moved.map(([typed]) => typed));
		for (const [word, said] of moved) {
			const { calls, notifications } = await run(`${word} 4`);
			expect(calls).toEqual([]);
			expect(notifications.at(-1)).toBe(`board: "${word}" is not a word this command knows — ${said}`);
		}
	});

	test("lists the words it has for a word nobody owns", async () => {
		// A retired flag is nobody's word to hand over, and an invented one has no door at all: both earn the
		// list, which is the answer of last resort rather than a crossing.
		for (const stranger of ["--team", "scrub"]) {
			const { calls, notifications } = await run(`${stranger} 4`);
			expect(calls).toEqual([]);
			expect(notifications.at(-1)).toBe(
				`board: "${stranger}" is not a word this command knows — try ${BOARD_WORDS.map(short).join(", ")}`,
			);
		}
	});

	test("keeps a crossing out of the words it has, and out of the completer", async () => {
		// One vocabulary, two tables: a word cannot be both a word here and a crossing to somewhere else,
		// and a prefix that only an away word answers completes nothing rather than the wrong door. `l`
		// is a word here since #1736, so the prefixes are the ones no word of this door starts with.
		const here = new Set(BOARD_WORDS.map((entry) => entry.word));
		expect(AWAY_WORDS.filter((away) => here.has(away.typed))).toEqual([]);
		const fake = createFakePi();
		registerCommands(fake.pi, fakeBoardSession(), pageWithNoRecording(), { defer: stubDeferred() });
		const complete = fake.commands.get(BOARD_COMMAND).getArgumentCompletions;
		for (const prefix of ["a", "d", "t"]) expect(complete(prefix)).toBeNull();
		// The landing's own prefix completes the word rather than nothing: the crossing it used to be is a
		// word here now, which is the whole of what the row moved for.
		expect(complete("l")?.map((item: { value: string }) => item.value)).toEqual(["land"]);
	});

	test("refuses a flag the word does not declare, naming the ones it has", async () => {
		// The scan is the row's, so a mistyped flag is refused rather than read as a card's tail and
		// silently dropped: the sign would go through while the person believed it had applied.
		const { notifications } = await run("sign 4 --rote x");
		expect(notifications.at(-1)).toBe("board: sign takes no --rote — try --why <sentence>");
	});

	test("refuses any flag on a word that declares none", async () => {
		// A word with no flags takes none, and the sentence names its usage rather than a list of none.
		const { notifications } = await run("next --root ./tree");
		expect(notifications.at(-1)).toBe("board: next takes no --root — it takes none: /board next");
	});

	test("refuses a flag whose value was left off, before any store is opened", async () => {
		// `--why` owns the rest of the line, so its value is the one that can go missing.
		const { notifications } = await run("sign 4 --why");
		expect(notifications.at(-1)).toBe("board: sign --why needs the one line saying why");
	});

	test("refuses a word the row does not take, by counting its slots", async () => {
		const bare = await run("next 4");
		expect(bare.notifications.at(-1)).toBe(
			"board: /board next takes no card — the session it starts finds yours on its first turn",
		);
		const second = await run("sign 4 5");
		expect(second.notifications.at(-1)).toBe("board: sign takes one card — try /board sign <id>");
		// The flag owns the rest of the line, so a card after it is the reason, not a second card: what the
		// row refuses is a card it does not take, which `next` answers above.
	});

	test("warns about a word it does not know, and lists the ones it does", async () => {
		const { calls, notifications } = await run("scrub");
		expect(calls).toEqual([]);
		expect(notifications.at(-1)).toContain(`try ${BOARD_WORDS.map(short).join(", ")}`);
	});

	test("completes only the words it has, whatever case it is typed in", async () => {
		const fake = createFakePi();
		registerCommands(fake.pi, fakeBoardSession(), pageWithNoRecording(), { defer: stubDeferred() });
		const command = fake.commands.get(BOARD_COMMAND);
		const complete = (prefix: string) => command.getArgumentCompletions(prefix);
		const values = (prefix: string) => complete(prefix)?.map((item: { value: string }) => item.value);
		expect(values("s")).toEqual(["sign"]);
		expect(values("c")).toEqual(["close"]);
		expect(values("o")).toEqual(["open"]);
		expect(values("e")).toBeUndefined();
		// There is no flag on this door, so a `-` completes nothing at all.
		expect(complete("-")).toBeNull();
		expect(values("t")).toBeUndefined();
		expect(complete("x")).toBeNull();
		expect(complete("si more")).toBeNull();
		// The handler lowercases what it parses, so `/board SI` completes `sign`: the two agree.
		expect(values("SI")).toEqual(["sign"]);
	});

	test("names itself in the command table", async () => {
		const fake = createFakePi();
		registerCommands(fake.pi, fakeBoardSession(), pageWithNoRecording(), { defer: stubDeferred() });
		const description = fake.commands.get(BOARD_COMMAND)?.description ?? "";
		// The words are parsed by this suite and described here, so the table says what the surface is
		// for: one sign, because the card decides which gate it is.
		expect(description).toContain("sign the one gate a card owes");
		// The usage tail is the table's, in its order and with its flags: one word, one spelling, and the
		// bare read named first because that is the keystroke a person meets before any of them.
		expect(description).toContain(`: /board, or /board [${BOARD_WORDS.map(long).join(" | ")}]`);
	});
});

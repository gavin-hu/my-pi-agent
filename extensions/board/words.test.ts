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
import { createFakePi } from "../../test/helpers/fakes.ts";
import { fakeBoardSession, pageWithNoRecording, runBoard as run } from "../../test/helpers/board-command.ts";
import { BOARD_COMMAND, BOARD_WORDS, type BoardWord, registerCommands, TEAM_FLAG } from "./commands.ts";
import { stubDeferred } from "../../test/helpers/board.ts";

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
		// The vocabulary is the user-facing contract, so it is literal here: the pen's three words, then
		// the session's own. A word that writes something the `board` tool owns is not on this surface,
		// which is why there is no lane, contract or sweep word to list.
		expect(BOARD_WORDS.map((entry) => long(entry))).toEqual([
			"sign <id> --why <sentence>",
			"hold <id> --why <sentence>",
			"next",
			"stop",
		]);
	});

	test("no longer knows a word it retired, and lists the ones it has", async () => {
		// Each spelling the surface used to carry lands on one line, in the words that replaced it: the
		// gate is derived (`sign`), a person's brake is `hold`, the tab is a flag, and the sweep and the read
		// are the `board` tool's alone.
		for (const retired of ["approve", "review", "delegate", "status", "team", "archive", "exit"]) {
			const { calls, notifications } = await run(`${retired} 4`);
			expect(calls).toEqual([]);
			expect(notifications.at(-1)).toBe(
				`board: "${retired}" is not a word this command knows — try ${BOARD_WORDS.map(short).join(", ")}`,
			);
		}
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

	test("takes the page's flag only where the page is the word", async () => {
		const { calls } = await run(TEAM_FLAG);
		expect(calls).toEqual(["start team"]);
		const refused = await run(`${TEAM_FLAG} 4`);
		expect(refused.calls).toEqual([]);
		expect(refused.notifications.at(-1)).toBe("board: --team takes no words — try /board --team");
	});

	test("completes only the words it has, whatever case it is typed in", async () => {
		const fake = createFakePi();
		registerCommands(fake.pi, fakeBoardSession(), pageWithNoRecording(), { defer: stubDeferred() });
		const command = fake.commands.get(BOARD_COMMAND);
		const complete = (prefix: string) => command.getArgumentCompletions(prefix);
		const values = (prefix: string) => complete(prefix)?.map((item: { value: string }) => item.value);
		expect(values("s")).toEqual(["sign", "stop"]);
		expect(values("e")).toBeUndefined();
		// The page's flag completes where a flag is what is being typed, and nowhere else.
		expect(values("-")).toEqual([TEAM_FLAG]);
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
		// The usage tail is the table's, in its order and with its flags: one word, one spelling.
		expect(description).toContain(`: /board [${TEAM_FLAG}] [${BOARD_WORDS.map(long).join(" | ")}]`);
	});
});

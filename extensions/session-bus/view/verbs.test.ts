/**
 * The board's removals: `x` on a row and `c` on a mail tab.
 *
 * The table is the subject — what a row offers, what it asks before destroying, what it says when it
 * will not touch a row at all — and the screen is exercised for the one thing a table cannot prove:
 * that a press reaches it, asks in the footer, and shows the line the verb answered.
 *
 * Two verbs and not `session` actions, because they destroy evidence and only a person in a screen
 * can be asked. The lines here are the ones a person reads, so they are asserted whole.
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { busBoard, busClaim, busMessage, busStatus } from "../../../test/helpers/fixtures/session-bus.ts";
import { sessionRows } from "../rows.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import { SessionListComponent } from "./session-list.ts";
import { BOARD_VERBS, type BoardRow, type VerbContext, type VerbPress, discardLine, sessionDoor } from "./verbs.ts";

/** The verb a key names, or a failed lookup that says which one is missing. */
function verb(key: string) {
	const found = BOARD_VERBS.find((candidate) => candidate.key === key);
	if (found === undefined) throw new Error(`no ${key} verb`);
	return found;
}

/** A context over a bus this suite never talks to: the table only reads its answers. */
function context(overrides: Partial<VerbContext> = {}): VerbContext {
	return {
		me: "abcdef123456",
		scope: "inbox",
		ttl: "1d",
		release: async () => true,
		discard: async (ids) => ({ discarded: [...ids], kept: [] }),
		clean: async () => ({ removed: 1, left: 0 }),
		...overrides,
	};
}

function messageRow(): BoardRow {
	const message = busMessage();
	return { kind: "message", message };
}

/** This session's own claim, and a peer's, read off one board. */
function claims(): { own: BoardRow; peer: BoardRow } {
	const [own] = busStatus([], [busClaim({ owner: "abcdef123456", ownerLabel: "frontend", path: "src/api" })])
		.claims as SessionStatus["claims"];
	const [peer] = busStatus([], [busClaim({ owner: "fedcba654321", ownerLabel: "backend", path: "src/api" })])
		.claims as SessionStatus["claims"];
	if (!own || !peer) throw new Error("the fixtures lost a claim");
	return { own: { kind: "claim", claim: own }, peer: { kind: "claim", claim: peer } };
}

/** A session row, this session's and a peer's. */
function sessionRow(self: boolean): BoardRow {
	const row = sessionRows(busBoard()).find((candidate) => candidate.self === self);
	if (!row) throw new Error("the fixture lost a row");
	return { kind: "session", row };
}

/** The line a press answers, run rather than shown so a case can read it. */
async function answer(pressed: VerbPress): Promise<string> {
	if (pressed.kind !== "run" && pressed.kind !== "ask") throw new Error(`not a run: ${pressed.kind}`);
	return await pressed.run();
}

describe("the board's verb table", () => {
	test("x is offered as the word for the row under the cursor, and never for a row it refuses", () => {
		const ctx = context();
		expect(verb("x").hint(messageRow(), ctx)).toBe("discard");
		expect(verb("x").hint(claims().own, ctx)).toBe("release");
		// A peer's claim and a session row are refused, so the footer does not advertise them; the
		// press still answers, which is what the two cases below pin.
		expect(verb("x").hint(claims().peer, ctx)).toBeUndefined();
		expect(verb("x").hint(sessionRow(true), ctx)).toBeUndefined();
		expect(verb("x").hint(undefined, ctx)).toBeUndefined();
	});

	test("c is offered on the two mail tabs, because a tab is the object it acts on", () => {
		expect(verb("c").hint(messageRow(), context({ scope: "inbox" }))).toBe("clean");
		expect(verb("c").hint(messageRow(), context({ scope: "unaccounted" }))).toBe("clean");
		expect(verb("c").hint(undefined, context({ scope: undefined }))).toBeUndefined();
	});

	test("asks about one message by its sender, and says which inbox it is clearing", () => {
		const mine = verb("x").press(messageRow(), context({ scope: "inbox" }));
		expect(mine.kind === "ask" ? mine.prompt : "").toBe("Discard the message from backend? y/N");
		const orphan = verb("x").press(messageRow(), context({ scope: "unaccounted" }));
		expect(orphan.kind === "ask" ? orphan.prompt : "").toBe(
			"Discard it? No record holds it, and nothing can read it again. y/N",
		);
	});

	test("discarding answers with the sender, and says why a copy stayed", async () => {
		expect(discardLine({ discarded: ["1-a"], kept: [] }, busMessage())).toBe("Discarded the message from backend.");
		expect(discardLine({ discarded: [], kept: [{ id: "1-a", reason: "held", holder: "backend" }] }, busMessage())).toBe(
			"Not discarded: backend still has it — read it with `session inbox` there.",
		);
		expect(discardLine({ discarded: [], kept: [{ id: "1-a", reason: "missing" }] }, busMessage())).toBe(
			"Not discarded: that message is not waiting on this bus any more.",
		);
	});

	test("releases only this session's claim, and names the holder of one it will not touch", async () => {
		const own = verb("x").press(claims().own, context({ release: async () => true }));
		expect(own.kind === "ask" ? own.prompt : "").toBe("Release src/api? y/N");
		expect(await answer(own)).toBe("Released src/api.");
		const gone = verb("x").press(claims().own, context({ release: async () => false }));
		expect(await answer(gone)).toBe("src/api is no longer yours.");
		const peer = verb("x").press(claims().peer, context());
		expect(peer).toEqual({ kind: "say", text: "src/api is backend's claim; not released." });
	});

	test("a session row points at the door that ends one, and says the row is not x's", () => {
		const own = verb("x").press(sessionRow(true), context());
		expect(own).toEqual({ kind: "say", text: "That is you: `/team leave` takes this session off the bus." });
		const peer = verb("x").press(sessionRow(false), context());
		expect(peer).toEqual({ kind: "say", text: "A peer's row is its own: it leaves when its process does." });
		expect(sessionDoor(sessionRows(busBoard())[0] as never)).toContain("/team leave");
	});

	test("clean asks with the TTL it will apply, and runs the sweep the tab stands for", async () => {
		const inbox = verb("c").press(undefined, context({ scope: "inbox", clean: async () => ({ removed: 2, left: 1 }) }));
		expect(inbox.kind === "ask" ? inbox.prompt : "").toBe("Clean this inbox of mail older than 1d? y/N");
		expect(await answer(inbox)).toBe("Cleaned 2 messages older than 1d. 1 left.");
		const orphan = verb("c").press(
			undefined,
			context({ scope: "unaccounted", clean: async () => ({ removed: 0, left: 0 }) }),
		);
		expect(orphan.kind === "ask" ? orphan.prompt : "").toBe("Clean the mail older than 1d that no record holds? y/N");
		expect(await answer(orphan)).toBe("Nothing on this tab was older than 1d.");
		// A tab that is not mail has nothing to sweep, and pressing there is not an act at all.
		expect(verb("c").press(undefined, context({ scope: undefined }))).toEqual({ kind: "none" });
	});
});

describe("a press on the board", () => {
	interface Recorded {
		renders: number;
		discards: string[][];
		cleans: string[];
	}

	function events(): Recorded {
		return { renders: 0, discards: [], cleans: [] };
	}

	function board(overrides: Partial<SessionStatus> = {}, messages: BusMessage[] = []): BoardSnapshot {
		return { status: { ...busBoard(), ...overrides }, messages };
	}

	function screen(initial: BoardSnapshot, recorded: Recorded, scope?: "inbox" | "unaccounted"): SessionListComponent {
		return new SessionListComponent({
			board: initial,
			theme: fakeTheme,
			callbacks: {
				toggleWatch: async () => "Listening.",
				releaseClaim: async () => true,
				discard: async (ids) => {
					recorded.discards.push([...ids]);
					return { discarded: [...ids], kept: [] };
				},
				clean: async (scope) => {
					recorded.cleans.push(scope);
					return { removed: 1, left: 0 };
				},
			},
			onClose: () => {},
			requestRender: () => {
				recorded.renders += 1;
			},
			now: () => 11_000,
			...(scope === undefined ? {} : { scope }),
		});
	}

	test("x on a message asks first, then discards it and shows the line", async () => {
		const recorded = events();
		const view = screen(board({}, [busMessage()]), recorded, "inbox");
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Discard the message from backend? y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.discards).toEqual([["1-a"]]);
		expect(view.render(80).join("\n")).toContain("Discarded the message from backend.");
	});

	test("c on the unaccounted tab sweeps that tab and names the TTL", async () => {
		const recorded = events();
		const status = { ...busBoard(), unaccounted: { count: 1, messages: [{ message: busMessage(), at: 1_000 }] } };
		const view = screen({ status, messages: [] }, recorded, "unaccounted");
		expect(view.render(80).join("\n")).toContain("1 message");
		view.handleInput("c");
		expect(view.render(80).join("\n")).toContain("Clean the mail older than 1d that no record holds? y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.cleans).toEqual(["unaccounted"]);
		expect(view.render(80).join("\n")).toContain("Cleaned 1 message older than 1d.");
	});

	test("x on a session row says the door, and never touches the bus", () => {
		const recorded = events();
		const view = screen(board(), recorded);
		view.handleInput("x");
		const said = view.render(80).join("\n");
		expect(said).toContain("`/team leave` takes this session off the bus.");
		expect(recorded.renders).toBeGreaterThan(0);
		expect(recorded.discards).toEqual([]);
	});

	test("a result line stands where the hints were, and the next key brings them back", async () => {
		const recorded = events();
		const view = screen(board({}, [busMessage()]), recorded, "inbox");
		view.handleInput("x");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(view.render(80).join("\n")).toContain("Discarded the message from backend.");
		view.handleInput("j");
		expect(view.render(80).join("\n")).toContain("x discard");
	});
});

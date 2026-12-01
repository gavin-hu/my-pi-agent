/**
 * The reader: a v1 file mapped onto the record this build writes.
 *
 * A card file is untrusted, and the shapes it may arrive in are as old as the renames the
 * board has been through. These cases are about that map and nothing else: what it fills,
 * what it must not invent, and what it still refuses.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../test/helpers/env.ts";
import { CARD_VERSION } from "./card.ts";
import { readCard, recordedPlanCards, recordedPlans } from "./pile.ts";
import { billingCard as card } from "../../test/helpers/fixtures/board.ts";

describe("readCard", () => {
	test("flags the owner of a handoff the bus could not name, without rewriting the file", () => {
		// A handoff with no session id can only mean the bus could not resolve one, and only the write
		// that sent it could know: so the reader says it, on every read, and the file is untouched.
		const unresolved = readCard(card({ lane: "plan", owner: { label: "billing-core", handoff: { at: 5 } } }));
		expect(unresolved?.owner).toEqual({ label: "billing-core", handoff: { at: 5, unresolved: true } });
		// An owner that came from a claim has no handoff at all, which is a different fact.
		const claimed = readCard(card({ lane: "plan", owner: { label: "billing-core" } }));
		expect(claimed?.owner).toEqual({ label: "billing-core" });
		// And one the bus did name keeps its id and its told fact exactly as written.
		const named = { id: "s1", label: "billing-core", handoff: { at: 5, told: { at: 6 } } };
		expect(readCard(card({ lane: "plan", owner: named }))?.owner).toEqual(named);
	});

	test("reads a contract written a field at a time, which once made the file unreadable", () => {
		// `mergedContract` records the line a call did not name as empty. The reader refused any
		// contract with an empty line, so the whole card came back undefined and its holder was locked
		// out — "not a card record" for a card that was one.
		const half = card({ contract: { goal: "G", acceptance: "", scopeOut: "S" } });
		expect(readCard(half)?.contract).toEqual({ goal: "G", acceptance: "", scopeOut: "S" });
	});

	test("reads a landing this build cannot resolve as absent, rather than refusing the card", () => {
		// The 185 records a pre-rule build wrote: `{ commit, at }` where the rule now says `{ sha, at }`.
		// A shape gate that refused them made 50 live cards skipped files, which is the failure this
		// case exists for — evidence is not identity, so the field goes and the card stays.
		const owner = { label: "billing-core" };
		const legacy = card({ lane: "plan", owner, landed: { commit: "86e2e98", at: 1 } as never });
		expect(readCard(legacy)?.landed).toBeUndefined();
		expect(readCard(legacy)?.id).toBe(legacy.id);
		// A landing with one half missing, and one that is not an object at all, read the same way.
		expect(readCard(card({ lane: "plan", owner, landed: { sha: "86e2e98" } as never }))?.landed).toBeUndefined();
		expect(readCard(card({ lane: "plan", owner, landed: "86e2e98" as never }))?.landed).toBeUndefined();
		// What this build writes is kept exactly, so the map cannot quietly eat its own record.
		expect(readCard(card({ lane: "plan", owner, landed: { sha: "86e2e98", at: 5 } }))?.landed).toEqual({
			sha: "86e2e98",
			at: 5,
		});
	});

	test("reads a v1 card that also carries a legacy landing", () => {
		// The archive's real shape: the oldest records have both facts at once, and each map composes
		// with the other rather than the second one refusing what the first repaired.
		const { lane, planPath, ...rest } = card({
			lane: "plan",
			owner: { label: "billing-core" },
			landed: { commit: "5ced7c4", at: 1 } as never,
		});
		const read = readCard({ ...rest, v: 1, status: lane, plan: planPath });
		expect(read?.lane).toBe("plan");
		expect(read?.landed).toBeUndefined();
	});

	test("reads an archived v1 record, whose only lane word is its status", () => {
		// The archive is mostly this shape: 68 of this machine's 196 set-aside files say `status` and
		// no `lane`, so a pile read as a second shape would skip a third of it. The map is the shape,
		// and it is the file's own word rather than a rule about a pile — `done` stays, and the
		// four-lane board's two come back as the lanes they became. `todo` was the pool nobody held,
		// so its card carries no owner, and `backlog` is ownerless for the same reason.
		const v1 = (status: string, held: boolean) => {
			const { lane, owner, ...rest } = card({ lane: "done", owner: { label: "billing-core" } });
			return { ...rest, v: 1, status, ...(held ? { owner } : {}) };
		};
		expect(readCard(v1("done", true))?.lane).toBe("done");
		expect(readCard(v1("todo", false))?.lane).toBe("backlog");
		expect(readCard(v1("doing", true))?.lane).toBe("execute");
		// Stamped, not edited: the read hands back this build's record, and the file keeps its word.
		expect(readCard(v1("done", true))?.v).toBe(CARD_VERSION);
	});

	test("reads a v1 card, mapping the three renames onto this build's names", () => {
		// A v1 file said `status`, `plan`, and a `blockedBy`/`blocker` pair; the renames landed
		// with the contract and the lanes. The file is not rewritten, so the reader maps the
		// names, stamps the version, and hands back the record this build writes.
		const { lane, planPath, ...rest } = card({
			lane: "execute",
			owner: { id: "s1", label: "billing-core" },
			planPath: "p.md",
		});
		const read = readCard({
			...rest,
			v: 1,
			status: lane,
			plan: planPath,
			blockedBy: "legal has to sign",
			blocker: "decision",
			log: [{ status: "execute", at: 1, by: "billing-core" }],
		});
		expect(read).toMatchObject({
			v: CARD_VERSION,
			lane: "execute",
			planPath: "p.md",
			blocked: { kind: "decision", note: "legal has to sign" },
			log: [{ lane: "execute", at: 1, by: "billing-core" }],
		});
		// The old spellings do not survive the read: one record, one name.
		const keys = read === undefined ? [] : Object.keys(read);
		expect(keys.filter((key) => ["status", "plan", "blockedBy", "blocker"].includes(key))).toEqual([]);
	});

	test("reads the four-lane board's log words as the lanes they became", () => {
		// `todo` was the pool and `doing` was the work in hand; `blocked` and `done` kept their
		// names. A card written then is finished now, so the last entry is the age beside its
		// lane in the dialog's head — but the whole log has to pass the gate for the card to be
		// read at all.
		const { lane, ...rest } = card({ lane: "done", owner: { label: "billing-core" } });
		const read = readCard({
			...rest,
			v: 1,
			status: lane,
			log: [
				{ status: "todo", at: 1, by: "billing-core" },
				{ status: "doing", at: 2, by: "billing-core" },
				{ status: "done", at: 3, by: "billing-core" },
			],
		});
		expect(read?.log).toEqual([
			{ lane: "backlog", at: 1, by: "billing-core" },
			{ lane: "execute", at: 2, by: "billing-core" },
			{ lane: "done", at: 3, by: "billing-core" },
		]);
	});

	test("refuses a log word that is neither a lane nor a word the old board wrote", () => {
		// A guess would put the card in a lane its own history disagrees with, so the record is
		// refused and the store names the file instead.
		const { lane, ...rest } = card({ lane: "done", owner: { label: "billing-core" } });
		expect(
			readCard({ ...rest, v: 1, status: lane, log: [{ status: "paused", at: 1, by: "billing-core" }] }),
		).toBeUndefined();
	});

	test("keeps a v1 sentence-only block as a sentence, and invents no kind for it", () => {
		const { lane, ...rest } = card({ lane: "blocked", owner: { label: "billing-core" } });
		const read = readCard({ ...rest, v: 1, status: lane, blockedBy: "legal has to sign" });
		expect(read?.blocked).toEqual({ note: "legal has to sign" });
	});

	test("a card that already says lane keeps it, and is not repaired", () => {
		expect(readCard(card())?.lane).toBe("backlog");
		expect(readCard({ ...card(), lane: "execute", status: "backlog" })).toBeUndefined();
	});

	test("refuses what isCard refuses", () => {
		expect(readCard({ ...card(), v: 3 })).toBeUndefined();
		expect(readCard("not a card")).toBeUndefined();
		expect(readCard(undefined)).toBeUndefined();
	});
});

/** Write one card file, or any file, into a board's `cards/`. */
function writeCard(boardDir: string, file: string, value: unknown): void {
	const pile = join(boardDir, "cards");
	mkdirSync(pile, { recursive: true });
	writeFileSync(join(pile, file), typeof value === "string" ? value : JSON.stringify(value));
}

describe("recordedPlans", () => {
	test("answers the last segment of every plan a card records, absolute or store-relative", async () => {
		// Two spellings of one store: the absolute path a card written before #769 records, and
		// the store-relative name one written after records. The sweep compares file names, so
		// one answer covers both.
		const boardDir = tempDir("board-recorded-");
		writeCard(boardDir, "0004.json", {
			...card({ planPath: "/home/me/.pi/agent/plans/abc123/webhook.md" }),
			v: CARD_VERSION,
		});
		writeCard(boardDir, "0005.json", { ...card({ id: "5", planPath: "2026-11-22-2212-second.md" }), v: CARD_VERSION });
		expect(await recordedPlans(boardDir)).toEqual(new Set(["webhook.md", "2026-11-22-2212-second.md"]));
	});

	test("answers the card that records each plan, so a delete refusal can name it", async () => {
		const boardDir = tempDir("board-recorded-cards-");
		const first = card({ planPath: "/home/me/.pi/agent/plans/abc123/webhook.md" });
		const second = card({ id: "5", planPath: "2026-11-22-2212-second.md" });
		writeCard(boardDir, "0004.json", { ...first, v: CARD_VERSION });
		writeCard(boardDir, "0005.json", { ...second, v: CARD_VERSION });
		expect(await recordedPlanCards(boardDir)).toEqual(
			new Map([
				["webhook.md", first.id],
				["2026-11-22-2212-second.md", second.id],
			]),
		);
	});

	test("protects nothing when the board has no cards, which is the ordinary case outside a repository", async () => {
		expect(await recordedPlans(tempDir("board-empty-"))).toEqual(new Set());
	});

	test("answers nothing when one card cannot be read, because a shrunken set deletes a live plan", async () => {
		const boardDir = tempDir("board-broken-");
		writeCard(boardDir, "0004.json", { ...card({ planPath: "/plans/webhook.md" }), v: CARD_VERSION });
		writeCard(boardDir, "0005.json", "{ not json");
		expect(await recordedPlans(boardDir)).toBeUndefined();
	});

	test("skips a file that is not a card and a card that records no plan", async () => {
		const boardDir = tempDir("board-mixed-");
		writeCard(boardDir, "0004.json", { ...card(), v: CARD_VERSION });
		writeCard(boardDir, "notes.md", "a hand-written note beside the cards");
		expect(await recordedPlans(boardDir)).toEqual(new Set());
	});
});

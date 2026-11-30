/**
 * A label's standing: the record, the roster's liveness, and every way a write may be refused.
 *
 * A temp directory per case, the clock and the roster handed in, and the board lock taken for real —
 * the lock is why two racing takes cannot both win, so a case that stubbed it would prove the wrong
 * thing. Liveness is `rosterStateOf`'s, so the roster rows here are the only thing a case may vary to
 * make a holder live, quiet, gone or absent.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import type { PeerRow, RosterSession } from "../session-roster.ts";
import {
	asStanding,
	dropStanding,
	holderNamed,
	liftStanding,
	namedRows,
	readStanding,
	readStandings,
	releaseOtherSlots,
	retireStanding,
	standingsDir,
	standingState,
	STANDING_VERSION,
	type Standing,
	type StandingFile,
	type StandingHolder,
	sameHolder,
	slotNameOf,
	takeStanding,
} from "./standing.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-standing-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
/**
 * A holder that is genuinely running: a case may not fake a live pid, because the roster's own rule
 * asks the process table, and a fake pid reads `gone` however fresh the heartbeat looks.
 */
const MIKE: StandingHolder = { id: "s-mike", label: "mike", pid: process.pid };
const TOM: StandingHolder = { id: "s-tom", label: "tom", pid: process.pid };

/** One board directory of this case's own, with the lock beside it as the product files it. */
function board(name: string): StandingFile & { label: string } {
	return { dir: join(ROOT, name), lockDir: join(ROOT, `${name}-presence`), now: NOW, label: "mike" };
}

/** A roster row: this is the only lever a case has on a holder's liveness. */
function row(holder: StandingHolder, lastSeen: number, overrides: Partial<RosterSession> = {}): RosterSession {
	return {
		id: holder.id ?? holder.label,
		label: holder.label,
		mode: "tui",
		lastSeen,
		mail: 0,
		...(holder.pid === undefined ? {} : { pid: holder.pid }),
		...overrides,
	};
}

/** The record as the file holds it, untrusted, for cases about what is actually on disk. */
function onDisk(file: StandingFile & { label: string }): unknown {
	const text = readFileSync(join(standingsDir(file.dir), `${file.label}.json`), "utf-8");
	return JSON.parse(text);
}

describe("the record", () => {
	test("a board nobody has joined on has no slots at all", async () => {
		const file = board("empty");
		expect(await readStanding(file.dir, "mike")).toEqual({ kind: "none" });
		expect(await readStandings(file.dir)).toEqual({ standings: [], unreadable: [] });
		expect(standingState(undefined, [], NOW)).toBe("free");
	});

	test("narrows an untrusted value, and refuses every shape this build did not write", () => {
		const good = {
			v: STANDING_VERSION,
			label: "mike",
			kind: "teammate",
			grants: ["none", "session"],
			holder: MIKE,
			since: 1,
			lastSeen: 2,
		};
		expect(asStanding(good)).toBeDefined();
		expect(asStanding({ ...good, v: 2 })).toBeUndefined();
		expect(asStanding({ ...good, kind: "ghost" })).toBeUndefined();
		expect(asStanding({ ...good, grants: ["everything"] })).toBeUndefined();
		expect(asStanding({ ...good, holder: { pid: 1 } })).toBeUndefined();
		expect(asStanding({ ...good, retired: { why: "gone" } })).toBeUndefined();
	});

	test("is filed under one key, so two spellings cannot make two slots", async () => {
		const file = board("keyed");
		const taken = await takeStanding({ ...file, holder: { ...MIKE, label: "Mike" }, roster: [], grants: ["none"] });
		expect(taken.ok).toBe(true);
		expect(readdirSync(standingsDir(file.dir))).toEqual(["mike.json"]);
		expect(await readStanding(file.dir, "MIKE")).toMatchObject({ kind: "standing" });
	});
});

describe("taking a slot", () => {
	test("writes the holder, its grants and the clock, and a re-join keeps the acquisition", async () => {
		const file = board("take");
		const first = await takeStanding({ ...file, holder: MIKE, roster: [], grants: ["none", "board"] });
		expect(first.ok).toBe(true);
		expect(onDisk(file)).toMatchObject({
			kind: "teammate",
			label: "mike",
			grants: ["none", "board"],
			since: NOW,
			lastSeen: NOW,
		});
		const again = await takeStanding({ ...file, holder: MIKE, roster: [], now: NOW + 500, grants: ["none"] });
		expect(again.ok).toBe(true);
		expect(onDisk(file)).toMatchObject({ since: NOW, lastSeen: NOW + 500 });
	});

	test("refuses a label a live peer holds, naming them and the door", async () => {
		const file = board("live");
		await takeStanding({ ...file, holder: TOM, roster: [row(TOM, NOW)], grants: ["none"] });
		const refused = await takeStanding({ ...file, holder: MIKE, roster: [row(TOM, NOW)], grants: ["none"] });
		expect(refused.ok).toBe(false);
		expect(refused.ok ? "" : refused.error).toContain('the label "mike" is held by tom (live); `--take` replaces it');
	});

	test("holds a quiet peer too, because their heartbeat has not aged out", async () => {
		const file = board("quiet");
		await takeStanding({ ...file, holder: TOM, roster: [row(TOM, NOW)], grants: ["none"] });
		const quiet = [row(TOM, NOW - 20 * 60_000)];
		expect((await takeStanding({ ...file, holder: MIKE, roster: quiet, grants: [] })).ok).toBe(false);
	});

	test("takes one write from a live peer, and the displaced grants go with the record", async () => {
		const file = board("steal");
		await takeStanding({ ...file, holder: TOM, roster: [row(TOM, NOW)], grants: ["none", "process"] });
		const taken = await takeStanding({
			...file,
			holder: MIKE,
			roster: [row(TOM, NOW)],
			grants: ["none", "session"],
			take: true,
			now: NOW + 1_000,
		});
		expect(taken.ok).toBe(true);
		expect(taken.ok ? taken.displaced?.holder?.label : undefined).toBe("tom");
		expect(onDisk(file)).toMatchObject({ holder: MIKE, grants: ["none", "session"], since: NOW + 1_000 });
	});

	test("releases a gone holder's slot and reports what it freed", async () => {
		const file = board("gone");
		// A pid that is not running: the roster's own rule, not a TTL case.
		const dead: StandingHolder = { id: "s-dead", label: "mike", pid: 2 ** 22 + 11 };
		await takeStanding({ ...file, holder: dead, roster: [row(dead, NOW)], grants: ["none"] });
		const freed = await takeStanding({
			...file,
			holder: MIKE,
			roster: [row(dead, NOW, { pid: 2 ** 22 + 11 })],
			grants: ["none"],
		});
		expect(freed.ok ? freed.freed?.holder?.label : undefined).toBe("mike");
	});

	test("refuses when the roster cannot be read, which is not the same as free", async () => {
		const file = board("unknown");
		await takeStanding({ ...file, holder: TOM, roster: [], grants: [] });
		const refused = await takeStanding({ ...file, holder: MIKE, roster: undefined, grants: [] });
		expect(refused.ok ? "" : refused.error).toContain("the bus cannot be read");
	});

	test("fails closed on a record this build cannot read, and leaves it where it is", async () => {
		const file = board("debris");
		mkdirSync(standingsDir(file.dir), { recursive: true });
		writeFileSync(join(standingsDir(file.dir), "mike.json"), "{ not json");
		const refused = await takeStanding({ ...file, holder: MIKE, roster: [], grants: [] });
		expect(refused.ok).toBe(false);
		expect(refused.ok ? "" : refused.error).toContain("the standing cannot be read");
		expect(readFileSync(join(standingsDir(file.dir), "mike.json"), "utf-8")).toBe("{ not json");
		expect((await readStandings(file.dir)).unreadable.map((skip) => skip.file)).toEqual(["mike.json"]);
	});
});

describe("leaving, retiring and lifting", () => {
	test("drops the record its own holder leaves, and refuses a holder it is not", async () => {
		const file = board("drop");
		await takeStanding({ ...file, holder: MIKE, roster: [], grants: [] });
		const wrong = await dropStanding({ ...file, holder: TOM });
		expect(wrong.ok ? "" : wrong.error).toContain('this session does not hold "mike"');
		const gone = await dropStanding({ ...file, holder: MIKE });
		expect(gone.ok).toBe(true);
		expect(await readStanding(file.dir, "mike")).toEqual({ kind: "none" });
	});

	test("retires a label with its reason and the person to ask, and refuses the join that follows", async () => {
		const file = board("retire");
		const retired = await retireStanding({ ...file, why: "left after #1005", ask: "gavin", roster: [] });
		expect(retired.ok).toBe(true);
		expect(standingState(retired.ok ? retired.standing : undefined, [], NOW)).toBe("retired");
		const refused = await takeStanding({ ...file, holder: MIKE, roster: [], grants: [], take: true });
		expect(refused.ok ? "" : refused.error).toBe(
			'the label "mike" is retired (left after #1005) — ask gavin to lift it.',
		);
	});

	test("refuses to retire a label a live peer holds", async () => {
		const file = board("retire-live");
		await takeStanding({ ...file, holder: MIKE, roster: [row(MIKE, NOW)], grants: [] });
		const refused = await retireStanding({ ...file, why: "why", ask: "gavin", roster: [row(MIKE, NOW)] });
		expect(refused.ok ? "" : refused.error).toContain('"mike" is held by mike (live)');
	});

	test("lifts a retirement and refuses a slot that is not retired", async () => {
		const file = board("lift");
		await retireStanding({ ...file, why: "why", ask: "gavin", roster: [] });
		expect((await liftStanding(file)).ok).toBe(true);
		expect(await readStanding(file.dir, "mike")).toEqual({ kind: "none" });
		expect((await liftStanding(file)).ok).toBe(false);
	});
});

describe("one name to a session", () => {
	test("releases the slots a rename left behind, and keeps the one it took", async () => {
		const file = board("release");
		await takeStanding({ ...file, holder: MIKE, roster: [], grants: [] });
		await takeStanding({ ...file, label: "core", holder: MIKE, roster: [], grants: [] });
		// The state two renames leave: one session, two records, and a reader that draws neither name.
		expect(readdirSync(standingsDir(file.dir)).sort()).toEqual(["core.json", "mike.json"]);
		expect(slotNameOf((await readStandings(file.dir)).standings, MIKE)).toBeUndefined();
		expect(await releaseOtherSlots(file, MIKE, "core")).toEqual({ released: ["mike"], refused: [] });
		expect(readdirSync(standingsDir(file.dir))).toEqual(["core.json"]);
		// The name the take wrote is the one the page and the terminal now draw.
		expect(slotNameOf((await readStandings(file.dir)).standings, MIKE)).toBe("core");
	});

	test("leaves another session's slot, and a retired one, exactly where they are", async () => {
		const file = board("release-others");
		await takeStanding({ ...file, label: "tom", holder: TOM, roster: [], grants: [] });
		await takeStanding({ ...file, holder: MIKE, roster: [], grants: [] });
		await takeStanding({ ...file, label: "old", holder: MIKE, roster: [], grants: [] });
		await retireStanding({ ...file, label: "spare", why: "why", ask: "gavin", roster: [] });
		// No keep at all: this is the sweep a door runs when it wrote no new name.
		expect(await releaseOtherSlots(file, MIKE, undefined)).toEqual({ released: ["mike", "old"], refused: [] });
		expect(readdirSync(standingsDir(file.dir)).sort()).toEqual(["spare.json", "tom.json"]);
	});
});

describe("the reading", () => {
	test("lists every slot in label order and names the one on disk nothing can read", async () => {
		const file = board("listing");
		await takeStanding({ ...file, label: "tom", holder: TOM, roster: [], grants: [] });
		await takeStanding({ ...file, label: "gavin", holder: { label: "gavin" }, roster: [], grants: [] });
		writeFileSync(join(standingsDir(file.dir), "zz.json"), "[]");
		const read = await readStandings(file.dir);
		expect(read.standings.map((standing) => standing.label)).toEqual(["gavin", "tom"]);
		expect(read.unreadable).toEqual([{ file: "zz.json", why: "it is not a standing this build understands" }]);
	});

	test("reads a holder as the roster does: live, quiet, gone, absent or unknown", () => {
		const standing: Standing = {
			v: STANDING_VERSION,
			label: "mike",
			kind: "teammate",
			grants: [],
			holder: MIKE,
			since: NOW,
			lastSeen: NOW,
		};
		expect(standingState(standing, [row(MIKE, NOW)], NOW)).toBe("live");
		expect(standingState(standing, [row(MIKE, NOW - 20 * 60_000)], NOW)).toBe("quiet");
		expect(standingState(standing, [], NOW)).toBe("absent");
		expect(standingState(standing, undefined, NOW)).toBe("unknown");
		expect(standingState({ ...standing, holder: undefined }, [], NOW)).toBe("free");
		expect(sameHolder(MIKE, { ...MIKE, label: "Mike" })).toBe(true);
		expect(sameHolder({ label: "mike" }, { label: "MIKE" })).toBe(true);
	});
});

describe("slotNameOf", () => {
	const slot = (label: string, holder: StandingHolder, kind: Standing["kind"] = "teammate"): Standing => ({
		v: STANDING_VERSION,
		label,
		kind,
		grants: [],
		holder,
		since: NOW,
		lastSeen: NOW,
	});

	test("names the session a slot holds, by id when both sides have one", () => {
		const standings = [slot("billing-core", MIKE), slot("docs-core", { id: "s-docs", label: "docs" })];
		expect(slotNameOf(standings, { id: "s-mike", label: "mike" })).toBe("billing-core");
		// The address is the fallback a holder without an id is matched by: a record written by a build
		// that never reported one still names its session.
		expect(slotNameOf(standings, { label: "docs" })).toBe("docs-core");
	});

	test("answers nothing for a session no slot holds, a retired one, or two that could fit", () => {
		expect(slotNameOf([slot("billing-core", MIKE)], { id: "s-other", label: "other" })).toBeUndefined();
		// A tombstone is a person's decision, not a holder.
		expect(slotNameOf([slot("billing-core", MIKE, "retired")], MIKE)).toBeUndefined();
		// A name drawn from two records is a guess, and the caller already has an address to draw.
		const twice = [slot("one", MIKE), slot("two", MIKE)];
		expect(slotNameOf(twice, MIKE)).toBeUndefined();
	});
});

describe("namedRows", () => {
	const slot = (label: string, holder: StandingHolder): Standing => ({
		v: STANDING_VERSION,
		label,
		kind: "teammate",
		grants: [],
		holder,
		since: NOW,
		lastSeen: NOW,
	});

	test("gives each session its slot's word, and leaves a record no slot holds alone", () => {
		const kate = row({ id: "s-kate", label: "my-pi-agent-51d173" }, NOW);
		const plain = row({ id: "s-plain", label: "my-pi-agent-1d173" }, NOW);
		const rows = namedRows([kate, plain], [slot("kate", { id: "s-kate", label: "my-pi-agent-51d173" })]);
		expect(rows[0]).toEqual({ ...kate, name: "kate" });
		// Nothing to say is said by saying nothing: the record travels as the bus wrote it, not under a
		// key a reader could mistake for a name.
		expect(rows[1]).toBe(plain);
	});

	test("names nothing when the caller could read no slots", () => {
		const alone = row({ id: "s-kate", label: "my-pi-agent-51d173" }, NOW);
		expect(namedRows([alone], [])).toEqual([alone]);
	});
});

describe("holderNamed", () => {
	/** A slot filed under `label`, held by a session the roster is the only lever for. */
	const slot = (label: string, holder: StandingHolder): Standing => ({
		v: STANDING_VERSION,
		label,
		kind: "teammate",
		grants: [],
		holder,
		since: NOW,
		lastSeen: NOW,
	});
	/** A roster row as a verb is handed one: `state` is already judged, so no pid has to lie. */
	const peer = (id: string, label: string, state?: PeerRow["state"]): PeerRow => ({
		id,
		label,
		...(state === undefined ? {} : { state }),
	});

	test("answers the record carrying the name when the slot's holder is gone", () => {
		// The reported bug: a slot outlived by its session answered with the corpse while a live
		// record carried the name (#1080).
		const standings = [slot("mike", { id: "s-corpse", label: "mike" })];
		expect(holderNamed(standings, [peer("s-live", "mike", "live")], "mike")).toEqual({
			kind: "holder",
			holder: { id: "s-live", label: "mike" },
		});
	});

	test("answers the slot while the bus lists its holder, and spells the slot's label", () => {
		const standings = [slot("Billing-Core", { id: "s-mike", label: "mike" })];
		expect(holderNamed(standings, [peer("s-mike", "billing-core", "live")], "billing-core")).toEqual({
			kind: "holder",
			holder: { id: "s-mike", label: "Billing-Core" },
		});
	});

	test("refuses two live records sharing a name, naming both ids", () => {
		// #925's rule, one store over: a name two records answer to is refused, never guessed between.
		const rows = [peer("s-a", "billing", "live"), peer("s-b", "billing", "quiet")];
		expect(holderNamed([], rows, "billing")).toEqual({ kind: "ambiguous", ids: ["s-a", "s-b"] });
	});

	test("answers the live holder that carries the name when a second live record shares it", () => {
		// The slot is the record of who took the name, so it settles a tie it is part of.
		const standings = [slot("billing", { id: "s-a", label: "billing" })];
		const rows = [peer("s-a", "billing", "live"), peer("s-b", "billing", "live")];
		expect(holderNamed(standings, rows, "billing")).toEqual({
			kind: "holder",
			holder: { id: "s-a", label: "billing" },
		});
	});

	test("does not let a holder that renamed away settle a name two live records share", () => {
		// The slot is live, but its session carries another name now, so it is no witness to this one.
		const standings = [slot("billing", { id: "s-old", label: "billing-old" })];
		const rows = [peer("s-old", "billing-old", "live"), peer("s-a", "billing", "live"), peer("s-b", "billing", "live")];
		expect(holderNamed(standings, rows, "billing")).toEqual({ kind: "ambiguous", ids: ["s-a", "s-b"] });
	});

	test("answers the holder by id when no record carries the name any more", () => {
		const standings = [slot("billing", { id: "s-old", label: "billing-old" })];
		const rows = [peer("s-old", "billing-old", "live")];
		expect(holderNamed(standings, rows, "billing")).toEqual({
			kind: "holder",
			holder: { id: "s-old", label: "billing" },
		});
	});

	test("answers nobody for a gone holder nothing else carries, and for a name no record holds", () => {
		const standings = [slot("mike", { id: "s-corpse", label: "mike" })];
		expect(holderNamed(standings, [peer("s-corpse", "mike", "gone")], "mike")).toEqual({ kind: "none" });
		expect(holderNamed([], [peer("s-a", "billing", "live")], "mike")).toEqual({ kind: "none" });
	});

	test("keeps the slot's answer when the roster cannot be read", () => {
		// A bus that cannot be read is not evidence against a working name.
		const standings = [slot("mike", { id: "s-corpse", label: "mike" })];
		expect(holderNamed(standings, undefined, "mike")).toEqual({
			kind: "holder",
			holder: { id: "s-corpse", label: "mike" },
		});
		expect(holderNamed([], undefined, "mike")).toEqual({ kind: "none" });
	});
});

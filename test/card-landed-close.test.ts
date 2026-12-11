/**
 * The landing seam: a card's merge closes the plan the card records, and nothing else does.
 *
 * `board` announces a landing on `pi.events` and stops — it opens no plan file and imports no
 * ledger — and `plan` subscribes, reads the plan the payload names, and writes the close. This is
 * the one place both ends are exercised over the channel that carries them, so a rename of the
 * literal, a payload neither side agrees on, or a subscriber that never runs all fail here rather
 * than in a session that landed a card and kept a plan open.
 *
 * The close is derived from the plan's *body*, not from the person's answer: a claim the plan shows
 * ticked is proven, and every other claim is named by the digest of its words. So a reordered
 * `## Verification` cannot re-point an old answer at a new check, and a close written before this
 * format — one that named positions — still reads and survives a re-save.
 *
 * The session double is the real factory: `plan`'s own `session_start` captures the context the
 * subscriber writes through, and the bus is the fake's, so the test drives what Pi drives.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { CARD_LANDED_CHANNEL } from "../lib/host/events.ts";
import { PLAN_ENTER_ONCE } from "../lib/host/mode-entry.ts";
import { PLAN_TOOL } from "../lib/host/tool-names.ts";
import planMode from "../extensions/plan/index.ts";
import { claimDigest } from "../extensions/plan/doc/digest.ts";
import { extractChecks, readPlanDocument } from "../extensions/plan/doc/projections.ts";
import { type PlanLedger, readLedger } from "../extensions/plan/ledger.ts";
import { emitCollect } from "./helpers/fakes.ts";
import { boardCard, boardResultText } from "./helpers/fixtures/board-cards.ts";
import { useEnv } from "./helpers/env.ts";
import { makePlanPi, planCtx, planExec } from "./helpers/fixtures/plan.ts";
import { settle, waitFor } from "./helpers/process.ts";
import { callTool } from "./helpers/tools.ts";

import type { FakeCtxResult } from "./helpers/context.ts";

/** One agent directory and one repository root for the whole file, removed with it. */
const AGENT = mkdtempSync(join(tmpdir(), "pi-card-landed-agent-"));
const ROOT = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-card-landed-")));
const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });

afterAll(() => {
	scoped.restore();
	rmSync(AGENT, { recursive: true, force: true });
	rmSync(ROOT, { recursive: true, force: true });
});

/** A plan whose `## Verification` holds one proven claim and one that is not. */
const PLAN = [
	"# Landed",
	"",
	"## Goal",
	"The seam closes the plan.",
	"",
	"## Context",
	"A card's landing is the only close.",
	"",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"- Not renaming the channel",
	"",
	"## Changes",
	"",
	"### Close",
	"",
	"— list: one flag flips on the landing",
	"",
	"- the landing stamps `closed`, and nothing else writes it",
	"",
	"## Risks",
	"",
	"- A card archived before any start closes nothing — the catch-up names it",
	"",
	"## Verification",
	"",
	"— keeps: the suite passes → still passes",
	"",
	"- [x] The suite passes — run: `bun test`",
	"- [ ] The close names the merge — judged",
	"",
	"## Steps",
	"",
	"- [ ] Board announces the merge",
	"",
	"## Files",
	"",
	"- ~ `extensions/plan/index.ts` — the close and its catch-up",
].join("\n");

/** The merge the fake landing announces, and its moment. */
const MERGE = "4f1c2ba00000000000000000000000000000000000";
const AT_ISO = "2026-12-05T09:30:00.000Z";
const AT = Date.parse(AT_ISO);

/** The plan session: the real factory started over a fake pi, its context, and its tools. */
async function planSession(): Promise<{
	pi: ReturnType<typeof makePlanPi>["pi"];
	tool: unknown;
	ctx: FakeCtxResult["ctx"];
}> {
	const fake = makePlanPi({ active: ["read", PLAN_TOOL], exec: planExec(ROOT) });
	planMode(fake.pi);
	const { ctx } = planCtx({ cwd: ROOT, branch: [] });
	await emitCollect(fake.pi, "session_start", { reason: "startup" }, ctx);
	return { pi: fake.pi, tool: fake.tools.get(PLAN_TOOL), ctx };
}

/** Save a plan through the real tool in plan mode, and hand back its path. */
async function savedPlan(tool: unknown, ctx: FakeCtxResult["ctx"]): Promise<string> {
	await callTool(tool, { action: "enter" }, planCtx({ select: PLAN_ENTER_ONCE, cwd: ROOT }).ctx);
	const saved = await callTool(tool, { action: "write", title: "Landed", content: PLAN }, ctx);
	return (saved.details as { path: string }).path;
}

/**
 * Announce a landing on the session's bus and wait for the close it writes, when one is owed.
 *
 * The handler runs the close without blocking the emit — a landing that already happened never
 * waits on a listener — and the store's deferred modules resolve on a later turn of the loop than
 * the emit's own, so a case that reads the file has to wait for the write rather than for a tick.
 */
async function announce(
	pi: ReturnType<typeof makePlanPi>["pi"],
	payload: Record<string, unknown>,
	done: () => boolean,
): Promise<void> {
	pi.events.emit(CARD_LANDED_CHANNEL, payload);
	await waitFor(done);
}

/** The ledger the file at `path` holds now, or a failure naming what a reader saw instead. */
function ledgerAt(path: string): PlanLedger {
	const read = readLedger(readFileSync(path, "utf-8"));
	if (!read.ok) throw new Error(`the plan has no readable ledger: ${read.error.message}`);
	return read.ledger;
}

/** Whether the file at `path` already carries a close. */
function closed(path: string): boolean {
	return ledgerAt(path).closed !== undefined;
}

describe("a card's landing closes the plan it records", () => {
	test("the close names the unticked claims by digest, and the merge", async () => {
		const { pi, tool, ctx } = await planSession();
		const path = await savedPlan(tool, ctx);

		await announce(pi, { card: "1303", sha: MERGE, at: AT, plan: path, by: "jack" }, () => closed(path));

		const close = ledgerAt(path).closed;
		if (close === undefined) throw new Error("the landing closed nothing: `closed` is absent");
		// The merge is the one the chain named, and the instant is the landing's, not the write's.
		expect(close.merge).toBe(MERGE);
		expect(close.at).toBe(AT_ISO);
		expect(close.by).toBe("jack");
		// One claim is ticked in the body and one is not, so the close names the second by its words.
		const read = readPlanDocument(readFileSync(path, "utf-8"));
		if (!read.ok) throw new Error(read.error.message);
		const checks = extractChecks(read.document.body);
		const unproven = checks.filter((check) => !check.proven);
		expect(unproven).toHaveLength(1);
		expect(close.unproven).toEqual([claimDigest(unproven[0]?.claim ?? "")]);
		for (const digest of close.unproven) expect(digest).toHaveLength(7);
	});

	test("an event that names no plan leaves every ledger alone", async () => {
		const { pi, tool, ctx } = await planSession();
		const path = await savedPlan(tool, ctx);
		const before = readFileSync(path, "utf-8");

		// A turn of the loop is enough for a subscriber to write: the case is that none answered.
		pi.events.emit(CARD_LANDED_CHANNEL, { card: "1303", sha: MERGE, at: AT, by: "jack" });
		await settle();

		expect(readFileSync(path, "utf-8")).toBe(before);
		expect(ledgerAt(path).closed).toBeUndefined();
	});

	test("a close rides through a re-save, and a numbered one is no longer read", async () => {
		const { tool, ctx } = await planSession();
		const path = await savedPlan(tool, ctx);

		// The close the build writes: a claim named by the digest of its words. Rewriting the stored
		// block is the only way to hold one here, because nothing in the build closes a plan.
		const closed = readFileSync(path, "utf-8").replace(
			/("schema": \d+)/,
			`$1,\n  "closed": { "at": "2026-10-01T09:00:00.000Z", "unproven": ["a1b2c3d"] }`,
		);
		writeFileSync(path, closed);
		expect(ledgerAt(path).closed).toEqual({ at: "2026-10-01T09:00:00.000Z", unproven: ["a1b2c3d"] });

		// The sign rewrites the ledger around the close: an approval is not a close answered differently.
		const shown = await callTool(
			tool,
			{ action: "present", plan_path: path },
			planCtx({ select: "approve", cwd: ROOT }).ctx,
		);
		expect(shown.isError).toBeUndefined();
		const signed = await callTool(tool, { action: "approve", plan_path: path }, ctx);
		expect(signed.isError).toBeUndefined();
		expect(ledgerAt(path).closed).toEqual({ at: "2026-10-01T09:00:00.000Z", unproven: ["a1b2c3d"] });

		// A number named a position, and schema 5 does not read one: the file is refused by the
		// entry, which is how a stored plan learns the format rather than being guessed at.
		const numbered = readFileSync(path, "utf-8").replace(/"unproven":\s*\[[^\]]*\]/, '"unproven": [1]');
		writeFileSync(path, numbered);
		expect(() => ledgerAt(path)).toThrow(/not a 7-hex digest/);
	});
});

/** A card in this suite's board, in the pile a card lives in until — or after — it is archived. */
function writeCard(storeDir: string, card: { id: string }, pile = "cards"): void {
	const dir = join(dirname(storeDir), "board", pile);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${card.id.padStart(4, "0")}.json`), JSON.stringify(card, null, 2));
}

/** A done card that names `planPath`, carrying the merge the board recorded for it. */
function landed(id: string, planPath: string): { id: string } {
	return boardCard(id, {
		lane: "done",
		owner: { label: "gavin" },
		planPath,
		landed: { sha: MERGE, at: AT },
		log: [{ lane: "done", at: AT, by: "gavin" }],
	});
}

/**
 * Save a plan through the real tool and sign it, which is the state a card's plan is in before it
 * is executed: a close is owed only where a landing met an approval.
 */
async function signedPlan(tool: unknown, ctx: FakeCtxResult["ctx"]): Promise<string> {
	const path = await savedPlan(tool, ctx);
	const shown = await callTool(
		tool,
		{ action: "present", plan_path: path },
		planCtx({ select: "approve", cwd: ROOT }).ctx,
	);
	if (shown.isError !== undefined) throw new Error(`the plan was not presented: ${boardResultText(shown)}`);
	const signed = await callTool(tool, { action: "approve", plan_path: path }, ctx);
	if (signed.isError !== undefined) throw new Error(`the plan was not signed: ${boardResultText(signed)}`);
	return path;
}

/**
 * The other half of the seam: a landing no pane heard, repaired from the card's own record.
 *
 * The close is an event, so a pane older than the seam closes its card and leaves the plan approved
 * for ever — #1303's record, and the reason no event-driven case above could see it. These cases
 * drive the board's pile instead: the card names the plan and the merge, and the next start stamps
 * what the landing would have.
 */
describe("a landing this build never heard is caught up from the card", () => {
	test("the next start closes the plan the landed card names", async () => {
		const first = await planSession();
		const path = await signedPlan(first.tool, first.ctx);
		writeCard(dirname(path), landed("1303", basename(path)));

		// A session started over the same store, as a pane restarted after the merge would be.
		await planSession();
		await waitFor(() => closed(path));

		const close = ledgerAt(path).closed;
		if (close === undefined) throw new Error("the catch-up closed nothing: `closed` is absent");
		// The card's own merge and instant, not the moment the repair ran.
		expect(close.merge).toBe(MERGE);
		expect(close.at).toBe(AT_ISO);
		// The hand the card's `done` transition names, since a catch-up has none of its own.
		expect(close.by).toBe("gavin");
		const read = readPlanDocument(readFileSync(path, "utf-8"));
		if (!read.ok) throw new Error(read.error.message);
		const unproven = extractChecks(read.document.body).filter((check) => !check.proven);
		expect(unproven).toHaveLength(1);
		expect(close.unproven).toEqual([claimDigest(unproven[0]?.claim ?? "")]);
	});

	test("a second start writes nothing, because a close is one landing's answer", async () => {
		const first = await planSession();
		const path = await signedPlan(first.tool, first.ctx);
		writeCard(dirname(path), landed("1303", basename(path)));
		await planSession();
		await waitFor(() => closed(path));
		const settledText = readFileSync(path, "utf-8");

		await planSession();
		await settle();

		expect(readFileSync(path, "utf-8")).toBe(settledText);
	});

	test("a filed-away card's close is the one the live path writes: same merge, instant, hand and digests", async () => {
		const first = await planSession();
		// Two plans saying the same words, signed the same way: the only difference is the pile the
		// card naming each one sits in. Archiving is a hand's step, and it can come before any session
		// has started over the merge, so `archive/` still names the plan and the merge.
		const inRound = await signedPlan(first.tool, first.ctx);
		const filed = await signedPlan(first.tool, first.ctx);
		writeCard(dirname(inRound), landed("1304", basename(inRound)));
		writeCard(dirname(filed), landed("1303", basename(filed)), "archive");

		await planSession();
		await waitFor(() => closed(inRound) && closed(filed));

		// An archived record is read-only, so this is the first write that path has ever had: it must
		// carry what the live path carries, not a weaker stamp. #1362 could not prove this.
		expect(ledgerAt(filed).closed).toEqual(ledgerAt(inRound).closed);
		expect(ledgerAt(filed).closed?.merge).toBe(MERGE);
	});

	test("a plan nobody signed is left alone, because that is not the state a missing seam makes", async () => {
		const { tool, ctx } = await planSession();
		const path = await savedPlan(tool, ctx);
		const before = readFileSync(path, "utf-8");
		// Written and landed without an approval: a card closed by instruction, or a plan written by a
		// build before approval existed. Closing it would change what `/plans` says about it.
		writeCard(dirname(path), landed("1303", basename(path)));

		await planSession();
		await settle();

		expect(readFileSync(path, "utf-8")).toBe(before);
		expect(ledgerAt(path).closed).toBeUndefined();
	});

	test("a card still in the round closes nothing", async () => {
		const first = await planSession();
		const path = await signedPlan(first.tool, first.ctx);
		const before = readFileSync(path, "utf-8");
		// A merge is the only close a catch-up writes: a card nobody landed names the same plan and
		// owes it nothing.
		writeCard(
			dirname(path),
			boardCard("1303", { lane: "execute", owner: { label: "gavin" }, planPath: basename(path) }),
		);

		await planSession();
		await settle();

		expect(readFileSync(path, "utf-8")).toBe(before);
		expect(ledgerAt(path).closed).toBeUndefined();
	});
});

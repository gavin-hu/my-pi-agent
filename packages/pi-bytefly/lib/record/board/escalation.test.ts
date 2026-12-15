import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import {
	ESCALATION_DIR_NAME,
	ESCALATION_REASONS,
	escalationDirOf,
	escalationWhy,
	formatInterventions,
	isEscalationMark,
	isEscalationReason,
	isEscalationRecord,
	MAX_ESCALATION_WHY,
	normalizeReason,
	parkEscalation,
	askReason,
	readEscalations,
	recordEscalation,
	recordParkEscalation,
	summarizeEscalations,
	type EscalationRecord,
} from "./escalation.ts";
import { isWaiting, normalizeWaiting } from "./lane.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 10_000;
const WORKER = { id: "s-core", label: "billing-core" };
const SEAT = { id: "s-lead", label: "billing-lead", seat: "held" as const };
const PERSON = { id: "person:you", label: "you" };
const CODES = ESCALATION_REASONS.join(", ");

function record(overrides: Partial<EscalationRecord> = {}): EscalationRecord {
	return {
		id: "100-a",
		trigger: "park",
		reason: "judgment",
		why: "waiting on a ruling",
		by: "billing-core",
		at: 100,
		card: "4",
		...overrides,
	};
}

describe("the escalation vocabulary", () => {
	test("is the closed four-code list, and nothing else", () => {
		expect(ESCALATION_REASONS).toEqual(["authority", "judgment", "context", "risk"]);
		for (const code of ESCALATION_REASONS) expect(isEscalationReason(code)).toBe(true);
		for (const bad of ["", "judgement", "AUTHORITY", 5, undefined]) expect(isEscalationReason(bad)).toBe(false);
	});

	test("normalizes a reason field, refusing an unknown code with the list", () => {
		expect(normalizeReason(undefined)).toEqual({});
		expect(normalizeReason(" judgment ")).toEqual({ value: "judgment" });
		for (const bad of ["", "nope", 7, null]) {
			const refused = normalizeReason(bad);
			expect("error" in refused).toBe(true);
			if ("error" in refused) expect(refused.error).toContain(CODES);
		}
	});

	test("an ask needs a code and names the list when it has none or a wrong one", () => {
		expect(askReason("risk")).toEqual({ reason: "risk" });
		for (const bad of [undefined, "", "nope"]) {
			const refused = askReason(bad);
			expect("error" in refused).toBe(true);
			if ("error" in refused) expect(refused.error).toContain(CODES);
		}
	});
});

describe("which parks escalate", () => {
	test("a session park on a person-pen card requires the park code", () => {
		const missing = parkEscalation({ authority: "person", actor: WORKER, rawReason: undefined });
		expect("error" in missing).toBe(true);
		if ("error" in missing) expect(missing.error).toContain(CODES);
		expect(parkEscalation({ authority: "person", actor: WORKER, rawReason: "context" })).toEqual({
			escalation: { trigger: "park", reason: "context" },
		});
		expect("error" in parkEscalation({ authority: "person", actor: SEAT, rawReason: undefined })).toBe(true);
	});

	test("the seat refusing its own decision on a lead board escalates as decision", () => {
		expect(parkEscalation({ authority: "lead", actor: SEAT, rawReason: "authority" })).toEqual({
			escalation: { trigger: "decision", reason: "authority" },
		});
		const missing = parkEscalation({ authority: "lead", actor: SEAT, rawReason: undefined });
		expect("error" in missing).toBe(true);
		if ("error" in missing) expect(missing.error).toContain("lead's refusal to decide");
	});

	test("a worker's park on a lead board waits for the lead and records no code", () => {
		expect(parkEscalation({ authority: "lead", actor: WORKER, rawReason: undefined })).toEqual({});
		const withCode = parkEscalation({ authority: "lead", actor: WORKER, rawReason: "risk" });
		expect("error" in withCode).toBe(true);
	});

	test("a person's park is the brake and records no code", () => {
		expect(parkEscalation({ authority: "person", actor: PERSON, rawReason: undefined })).toEqual({});
		const withCode = parkEscalation({ authority: "person", actor: PERSON, rawReason: "risk" });
		expect("error" in withCode).toBe(true);
	});
});

describe("the ledger record", () => {
	test("keeps one line, clips it, and sanitizes a break", () => {
		expect(escalationWhy("  why\nnot  ")).toBe("why not");
		expect(escalationWhy("")).toBe("escalated to the person");
		const long = escalationWhy("x".repeat(MAX_ESCALATION_WHY + 5));
		expect(long).toHaveLength(MAX_ESCALATION_WHY);
		expect(long.endsWith("…")).toBe(true);
	});

	test("validates every field, refusing a missing reason or card shape", () => {
		expect(isEscalationRecord(record())).toBe(true);
		expect(isEscalationRecord(record({ card: undefined }))).toBe(true);
		for (const bad of [
			undefined,
			null,
			{},
			{ ...record(), id: "" },
			{ ...record(), reason: "nope" },
			{ ...record(), why: "" },
			{ ...record(), why: "x".repeat(MAX_ESCALATION_WHY + 1) },
			{ ...record(), by: "" },
			{ ...record(), at: 1.5 },
			{ ...record(), card: 4 },
		]) {
			expect(isEscalationRecord(bad)).toBe(false);
		}
	});

	test("writes one file per entry under escalations/, oldest first, and skips malformed files", async () => {
		const teamDir = scratchDir(temps, "pi-escalation-ledger-");
		await recordEscalation(teamDir, {
			id: "200-b",
			trigger: "ask",
			reason: "risk",
			why: "the rollback is risky",
			by: "tom",
			at: 200,
		});
		await recordEscalation(teamDir, {
			id: "100-a",
			trigger: "park",
			reason: "judgment",
			why: "waiting on a ruling",
			by: "billing-core",
			at: 100,
			card: "4",
		});
		expect(readdirSync(escalationDirOf(teamDir)).sort()).toEqual(["100-a.json", "200-b.json"]);
		writeFileSync(join(escalationDirOf(teamDir), "999-bad.json"), '{"id":"bad"}', "utf-8");
		const entries = await readEscalations(teamDir);
		expect(entries.map((entry) => entry.id)).toEqual(["100-a", "200-b"]);
		expect(entries[0]?.card).toBe("4");
	});

	test("a park records only when the card carries an escalation mark", async () => {
		const teamDir = scratchDir(temps, "pi-escalation-park-");
		const plain = await recordParkEscalation(teamDir, { id: "4", waiting: { why: "later" } }, "core", NOW);
		expect(plain).toBeUndefined();
		expect(await readEscalations(teamDir)).toEqual([]);
		const marked = await recordParkEscalation(
			teamDir,
			{ id: "4", waiting: { why: "later", escalation: { trigger: "park", reason: "context" } } },
			"core",
			NOW,
		);
		expect(marked).toMatchObject({ trigger: "park", reason: "context", card: "4", by: "core", at: NOW });
		expect((await readEscalations(teamDir)).map((entry) => entry.id)).toEqual([marked?.id ?? ""]);
	});

	test("validates an escalation mark on a park", () => {
		expect(isEscalationMark({ trigger: "park", reason: "context" })).toBe(true);
		for (const bad of [undefined, null, {}, { trigger: "ask" }, { trigger: "park", reason: "nope" }]) {
			expect(isEscalationMark(bad)).toBe(false);
		}
		const parsed = normalizeWaiting("later", undefined, "core", false, NOW, undefined, {
			trigger: "decision",
			reason: "authority",
		});
		expect(parsed).toEqual({
			waiting: {
				why: "later",
				by: "core",
				at: NOW,
				escalation: { trigger: "decision", reason: "authority" },
			},
		});
		expect(parsed).toHaveProperty("waiting");
		if ("waiting" in parsed) expect(isWaiting(parsed.waiting)).toBe(true);
		expect(isWaiting({ why: "later", by: "core", at: NOW, escalation: { trigger: "park", reason: "nope" } })).toBe(
			false,
		);
	});
});

describe("the interventions report", () => {
	const records: EscalationRecord[] = [
		record({ id: "30-c", trigger: "ask", reason: "judgment", why: "ask one", at: 30, card: undefined }),
		record({ id: "20-b", trigger: "park", reason: "judgment", why: "park", at: 20, card: "4" }),
		record({ id: "15-a", trigger: "decision", reason: "authority", why: "lead refused", at: 15, card: "14" }),
		record({ id: "10-d", trigger: "park", reason: "judgment", why: "again", at: 10, card: "4" }),
		record({ id: "5-e", trigger: "ask", reason: "risk", why: "ask two", at: 5, card: undefined }),
	];

	test("groups by reason in vocabulary order and counts each card inside it", () => {
		const summary = summarizeEscalations(records);
		expect(summary.total).toBe(5);
		expect(summary.byReason).toEqual([
			{ reason: "authority", count: 1, cards: [{ card: "#14", count: 1 }] },
			{
				reason: "judgment",
				count: 3,
				cards: [
					{ card: "#4", count: 2 },
					{ card: "ask", count: 1 },
				],
			},
			{ reason: "risk", count: 1, cards: [{ card: "ask", count: 1 }] },
		]);
		expect(summary.byCard).toEqual([
			{ card: "#4", count: 2 },
			{ card: "#14", count: 1 },
			{ card: "ask", count: 2 },
		]);
	});

	test("prints structural gates separately, then escalations by reason with per-card counts", () => {
		const text = formatInterventions({ plan: 2, review: 1, land: 0 }, records);
		expect(text).toBe(
			[
				"structural gates: plan 2 · review 1 · land 0",
				"agent escalations: 5",
				"  authority 1 — #14 1",
				"  judgment 3 — #4 2, ask 1",
				"  risk 1 — ask 1",
			].join("\n"),
		);
	});

	test("says none without inventing a reason row", () => {
		expect(formatInterventions({ plan: 0, review: 0, land: 3 }, [])).toBe(
			"structural gates: plan 0 · review 0 · land 3\nagent escalations: 0\n  none",
		);
	});

	test("names the ledger directory from the one exported constant", () => {
		expect(escalationDirOf("/team")).toBe(join("/team", ESCALATION_DIR_NAME));
	});
});

/**
 * What `contract` may record: a plan of this repository whose own ledger says `approved`, proved by the
 * same `stateOf` the plan extension uses.
 *
 * The flow pinned here is the bug: a plan written by `plan write` and never presented is refused, naming
 * `plan` action `present` with the file, and the same file is accepted once its ledger carries approval.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEDGER_SCHEMA, type PlanLedger, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { planTextDigest } from "@gavin-hu/pi-bytefly/lib/record/plans/text.ts";
import { planDigestAt, planForContract } from "./artifact.ts";

const NAME = "2026-12-18-1803-rate-limit.md";
const BODY = "# Rate limit\n\n## Goal\nThe API answers 429.\n";

let planDir = "";

beforeEach(() => {
	planDir = mkdtempSync(join(tmpdir(), "pi-artifact-"));
});

afterEach(() => {
	rmSync(planDir, { recursive: true, force: true });
});

function planFile(overrides: Partial<PlanLedger> = {}): string {
	const ledger: PlanLedger = {
		schema: LEDGER_SCHEMA,
		revision: 1,
		sections: {},
		deviations: [],
		...overrides,
	};
	return `${BODY}\n${renderLedger(ledger)}`;
}

function put(content: string, name = NAME): string {
	const path = join(planDir, name);
	writeFileSync(path, content);
	return path;
}

function refusalOf(content: string): string {
	const path = put(content);
	const check = planForContract(planDir, path);
	if (!("error" in check)) throw new Error("expected a refusal, the plan was accepted");
	return check.error;
}

describe("contract needs an approved plan", () => {
	test("an unsigned plan is refused, naming plan present with the file and approval before contract", () => {
		const error = refusalOf(planFile());
		expect(error).toContain(NAME);
		expect(error).toContain("unsigned");
		expect(error).toContain("`plan` action `present`");
		expect(error).toContain("approval precedes `contract`");
		expect(error).toContain("not `card present`");
	});

	test("write -> contract without present -> refusal -> approve -> the same file is accepted", () => {
		const path = put(planFile());
		const before = planForContract(planDir, path);
		expect("error" in before).toBe(true);
		if ("error" in before) expect(before.error).toContain("`plan` action `present`");

		writeFileSync(path, planFile({ approved: { at: "2026-12-18T10:04:13.149Z", sections: {} } }));
		const after = planForContract(planDir, path);
		expect("error" in after).toBe(false);
		if ("error" in after) return;
		expect(after.record).toBe(NAME);

		// A bare name resolves inside the same store, as `contract` receives it from a caller.
		expect(planForContract(planDir, NAME)).toEqual({ record: NAME });
	});

	test("an unreadable ledger names its line and message and the write -> present path", () => {
		const error = refusalOf("# A plan\n\nNo ledger.");
		expect(error).toContain("line 1");
		expect(error).toContain("holds none");
		expect(error).toContain("`plan` action `write`");
		expect(error).toContain("`plan` action `present`");
	});

	test("a closed plan is refused and names a new plan", () => {
		const error = refusalOf(
			planFile({
				approved: { at: "2026-12-18T10:04:13.149Z", sections: {} },
				closed: { at: "2026-12-18T11:00:00.000Z", unproven: [] },
			}),
		);
		expect(error).toContain("closed");
		expect(error).toContain("new plan");
		expect(error).toContain("`plan` action `write`");
	});
});

describe("a card's plan digest only reads a plan of this store", () => {
	test("hashes a contained plan and skips a path outside the store, a symlink and an oversized file", () => {
		const path = put(BODY, NAME);
		expect(planDigestAt(planDir, NAME)).toBe(planTextDigest(BODY));

		const outside = join(planDir, "..", "outside.md");
		writeFileSync(outside, "# Outside\n");
		try {
			expect(planDigestAt(planDir, outside)).toBeUndefined();
		} finally {
			rmSync(outside, { force: true });
		}

		if (process.platform !== "win32") {
			const link = join(planDir, "linked.md");
			try {
				symlinkSync(path, link);
				expect(planDigestAt(planDir, "linked.md")).toBeUndefined();
			} finally {
				rmSync(link, { force: true });
			}
		}

		const big = join(planDir, "big.md");
		writeFileSync(big, "");
		truncateSync(big, 4 * 1024 * 1024 + 1);
		expect(planDigestAt(planDir, "big.md")).toBeUndefined();
	});
});

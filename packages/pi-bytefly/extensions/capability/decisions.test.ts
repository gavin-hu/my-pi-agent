/**
 * The readable decision faces: deterministic short ids, selector and session-key summaries,
 * listing lines and the revoke argument resolver.
 */

import { describe, expect, test } from "bun:test";
import type { CapabilityRule } from "./profile.ts";
import {
	decisionLine,
	decisionRecords,
	resolveDecision,
	ruleSummary,
	sessionKeySummary,
	type DecisionRecord,
} from "./decisions.ts";

const packageGrant: CapabilityRule = {
	effect: "package.run",
	tier: "allow",
	program: "npx",
	package: "pkg",
	pinned: false,
	ruleId: "capability:package.run:unpinned:npx:pkg",
	repo: "/repo",
	createdAt: "2026-12-30T12:34:00.000Z",
};

const unknownDenial: CapabilityRule = {
	effect: "unknown",
	tier: "deny",
	program: "git",
	verb: "commit",
	ruleId: "capability:unknown:git:commit",
	repo: "/repo",
	createdAt: "2026-12-30T12:35:00.000Z",
};

const sessions = {
	allowed: ["capability:unknown:abc123"],
	denied: ["capability:package.run:unpinned:npx:pkg"],
};

function record(shortId: string, id?: string): DecisionRecord {
	return {
		kind: "grant",
		shortId,
		summary: "package.run(unpinned) npx pkg",
		...(id === undefined ? {} : { id }),
	};
}

describe("decision short ids", () => {
	test("gives every decision kind a stable 8-hex id in display order", () => {
		const state = { grants: [packageGrant], denials: [unknownDenial] };
		const records = decisionRecords(state, sessions);
		expect(records.map((entry) => entry.kind)).toEqual(["grant", "deny", "session", "denied"]);
		for (const entry of records) expect(entry.shortId).toMatch(/^[0-9a-f]{8}$/);
		expect(new Set(records.map((entry) => entry.shortId)).size).toBe(4);
		expect(decisionRecords(state, sessions).map((entry) => entry.shortId)).toEqual(
			records.map((entry) => entry.shortId),
		);
	});

	test("ignores display metadata but separates kind, section and repository", () => {
		const base = decisionRecords({ grants: [packageGrant], denials: [] }, { allowed: [], denied: [] })[0]
			?.shortId;
		const reworded = { ...packageGrant, createdAt: "2027-01-01T00:00:00.000Z", clause: "new clause" };
		expect(decisionRecords({ grants: [reworded], denials: [] }, { allowed: [], denied: [] })[0]?.shortId).toBe(
			base,
		);
		const otherRepo = decisionRecords(
			{ grants: [{ ...packageGrant, repo: "/other" }], denials: [] },
			{ allowed: [], denied: [] },
		)[0]?.shortId;
		expect(otherRepo).not.toBe(base);
		const sameSelectorDenial = decisionRecords(
			{ grants: [], denials: [{ ...packageGrant, tier: "deny" }] },
			{ allowed: [], denied: [] },
		)[0]?.shortId;
		expect(sameSelectorDenial).not.toBe(base);
	});

	test("keeps a legacy rule without a ruleId listable and removable by its parsed rule", () => {
		const legacy: CapabilityRule = {
			effect: "package.run",
			tier: "allow",
			program: "npx",
			package: "pkg",
			pinned: false,
			repo: "/repo",
		};
		const [entry] = decisionRecords({ grants: [legacy], denials: [] }, { allowed: [], denied: [] });
		expect(entry?.shortId).toMatch(/^[0-9a-f]{8}$/);
		expect(entry?.id).toBeUndefined();
		expect(entry?.rule).toEqual(legacy);
	});
});

describe("readable summaries", () => {
	test("prints rules by their selector, mirroring atom labels", () => {
		expect(ruleSummary({ effect: "fs.write", tier: "allow", scope: "outside", path: "/etc/hosts" })).toBe(
			"fs.write(outside) /etc/hosts",
		);
		expect(
			ruleSummary({
				effect: "process.exec",
				tier: "allow",
				origin: "external",
				program: "/tmp/run.sh",
				privileged: true,
			}),
		).toBe("process.exec(external, privileged) /tmp/run.sh");
		expect(ruleSummary(packageGrant)).toBe("package.run(unpinned) npx pkg");
		expect(ruleSummary(unknownDenial)).toBe("unknown(git commit)");
		expect(ruleSummary({ effect: "net.write", tier: "allow", host: "example.test" })).toBe(
			"net.write example.test",
		);
		expect(ruleSummary({ effect: "git.remote", tier: "ask", forced: true })).toBe("git.remote(forced)");
		expect(ruleSummary({ effect: "git.destructive", tier: "deny", verb: "clean" })).toBe(
			"git.destructive(clean)",
		);
		expect(ruleSummary({ effect: "resource.walk", tier: "deny" })).toBe("resource.walk");
		expect(ruleSummary({ effect: "fs.read", tier: "allow" })).toBe("fs.read(any) *");
	});

	test("prints session keys without exposing the internal prefix or mangling a drive path", () => {
		expect(sessionKeySummary("capability:fs.write:outside:C:\\temp\\x")).toBe("fs.write(outside) C:\\temp\\x");
		expect(sessionKeySummary("capability:package.run:unpinned:npx:pkg")).toBe("package.run(unpinned) npx pkg");
		expect(sessionKeySummary("capability:unknown:git:commit")).toBe("unknown git commit");
		expect(sessionKeySummary("capability:process.exec:external:/tmp/run.sh:abcd")).toBe(
			"process.exec(external) /tmp/run.sh abcd",
		);
		expect(sessionKeySummary("capability:mcp:search:destructive")).toBe("mcp search destructive");
		expect(sessionKeySummary("capability:git.remote")).toBe("git.remote");
		expect(sessionKeySummary("custom-key")).toBe("custom-key");
	});
});

describe("decision lines and resolution", () => {
	test("prints short id, summary and repository metadata without the internal key", () => {
		const records = decisionRecords({ grants: [packageGrant], denials: [unknownDenial] }, sessions);
		const lines = records.map(decisionLine);
		expect(lines[0]).toBe(
			`grant    ${records[0]?.shortId}  package.run(unpinned) npx pkg · repo /repo · 2026-12-30T12:34:00.000Z`,
		);
		expect(lines[1]).toBe(
			`deny     ${records[1]?.shortId}  unknown(git commit) · repo /repo · 2026-12-30T12:35:00.000Z`,
		);
		expect(lines[2]).toBe(`session  ${records[2]?.shortId}  unknown abc123`);
		expect(lines[3]).toBe(`denied   ${records[3]?.shortId}  package.run(unpinned) npx pkg`);
		for (const line of lines) expect(line).not.toContain("capability:");
	});

	test("resolves an exact short id, internal id, unique prefix or reports ambiguity", () => {
		const entries = [record("abc12345", "capability:one"), record("abcdef01", "capability:two")];
		expect(resolveDecision(entries, "abc12345")).toEqual({ status: "one", record: entries[0] as DecisionRecord });
		expect(resolveDecision(entries, "ABC12345")).toEqual({ status: "one", record: entries[0] as DecisionRecord });
		expect(resolveDecision(entries, "capability:two")).toEqual({ status: "one", record: entries[1] as DecisionRecord });
		expect(resolveDecision(entries, "xyz")).toEqual({ status: "none" });
		expect(resolveDecision(entries, "abc")).toEqual({ status: "ambiguous", matches: entries });
		const unique = [record("abc12345"), record("def67890")];
		expect(resolveDecision(unique, "abc")).toEqual({ status: "one", record: unique[0] as DecisionRecord });
		expect(resolveDecision(entries, "")).toEqual({ status: "none" });
	});
});

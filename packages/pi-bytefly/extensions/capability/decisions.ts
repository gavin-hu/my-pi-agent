/**
 * Readable faces for saved capability decisions: a deterministic short id, a selector summary,
 * and a resolver that maps what a person typed back to the stored rule or branch key.
 *
 * Capability-local on purpose: the stored `ruleId` and branch key stay the identity the policy
 * reads; the short id is derived on display so no config migration is needed.
 */

import { createHash } from "node:crypto";
import type { CapabilityState } from "./config.ts";
import type { CapabilityRule } from "./profile.ts";

/** Which line family a pinned decision belongs to, matching the `/capability grants` labels. */
export type DecisionKind = "grant" | "deny" | "session" | "denied";

/** One listed decision: its display id, readable summary and the stored identity behind it. */
export interface DecisionRecord {
	kind: DecisionKind;
	shortId: string;
	/** The internal rule id or session key, when the entry carries one. */
	id?: string;
	summary: string;
	repo?: string;
	createdAt?: string;
	/** The parsed repository rule, for exact removal including legacy entries without a `ruleId`. */
	rule?: CapabilityRule;
}

/** What the branch carries for this session, already replayed by `allowedKeys`/`deniedKeys`. */
export interface SessionDecisions {
	allowed: readonly string[];
	denied: readonly string[];
}

/** A query over listed decisions: exactly one record, none, or several that need a longer id. */
export type DecisionResolution =
	| { status: "one"; record: DecisionRecord }
	| { status: "none" }
	| { status: "ambiguous"; matches: readonly DecisionRecord[] };

function shortIdOf(seed: string): string {
	return createHash("sha256").update(seed).digest("hex").slice(0, 8);
}

/** The stable selector half of a rule, leaving out display metadata like `createdAt` and `clause`. */
function selectorSeed(rule: CapabilityRule): string {
	return JSON.stringify({
		effect: rule.effect,
		tier: rule.tier,
		scope: rule.scope,
		path: rule.path,
		origin: rule.origin,
		program: rule.program,
		privileged: rule.privileged,
		package: rule.package,
		pinned: rule.pinned,
		host: rule.host,
		forced: rule.forced,
		verb: rule.verb,
		marker: rule.marker,
	});
}

/** A selector as one readable line, mirroring the atom labels `/capability explain` prints. */
export function ruleSummary(rule: CapabilityRule): string {
	switch (rule.effect) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			return `${rule.effect}(${rule.scope ?? "any"}) ${rule.path ?? "*"}`;
		case "process.exec": {
			const privileged = rule.privileged === true ? ", privileged" : "";
			return `${rule.effect}(${rule.origin ?? "any"}${privileged}) ${rule.program ?? "*"}`;
		}
		case "package.run": {
			const pin = rule.pinned === undefined ? "any" : rule.pinned ? "pinned" : "unpinned";
			return `${rule.effect}(${pin}) ${rule.program ?? "*"} ${rule.package ?? "*"}`;
		}
		case "net.read":
		case "net.write":
			return rule.host === undefined ? rule.effect : `${rule.effect} ${rule.host}`;
		case "git.remote":
			if (rule.forced === true) return `${rule.effect}(forced)`;
			if (rule.forced === false) return `${rule.effect}(not forced)`;
			return rule.effect;
		case "git.destructive":
			return `${rule.effect}(${rule.verb ?? "any"})`;
		case "resource.walk":
			return rule.effect;
		case "unknown": {
			const parts = [rule.program ?? "any"];
			if (rule.verb !== undefined) parts.push(rule.verb);
			if (rule.marker !== undefined) parts.push(rule.marker);
			return `${rule.effect}(${parts.join(" ")})`;
		}
	}
	return rule.effect;
}

/** A session key as one readable line, keeping colons inside a filesystem path. */
export function sessionKeySummary(key: string): string {
	const raw = key.startsWith("capability:") ? key.slice("capability:".length) : key;
	const colon = raw.indexOf(":");
	const effect = colon < 0 ? raw : raw.slice(0, colon);
	const rest = colon < 0 ? "" : raw.slice(colon + 1);
	if (rest === "") return effect;
	switch (effect) {
		case "fs.read":
		case "fs.write":
		case "fs.delete": {
			const split = rest.indexOf(":");
			if (split < 0) return `${effect}(${rest})`;
			return `${effect}(${rest.slice(0, split)}) ${rest.slice(split + 1)}`;
		}
		case "package.run": {
			const parts = rest.split(":");
			const pin = parts[0] ?? "";
			const program = parts[1] ?? "";
			const spec = parts.slice(2).join(":");
			return `${effect}(${pin}) ${[program, spec].filter((part) => part !== "").join(" ")}`.trimEnd();
		}
		case "process.exec": {
			const split = rest.indexOf(":");
			const origin = split < 0 ? rest : rest.slice(0, split);
			const tail = split < 0 ? "" : rest.slice(split + 1);
			return `${effect}(${origin})${tail === "" ? "" : ` ${tail.replaceAll(":", " ")}`}`;
		}
		case "mcp":
			return `mcp ${rest.replaceAll(":", " ")}`;
		default:
			return `${effect} ${rest.replaceAll(":", " ")}`;
	}
}

function repositoryDecision(kind: "grant" | "deny", rule: CapabilityRule): DecisionRecord {
	const section = kind === "grant" ? "grants" : "denials";
	const shortId = shortIdOf(`repository|${section}|${rule.repo ?? ""}|${rule.ruleId ?? ""}|${selectorSeed(rule)}`);
	return {
		kind,
		shortId,
		...(rule.ruleId === undefined ? {} : { id: rule.ruleId }),
		summary: ruleSummary(rule),
		...(rule.repo === undefined ? {} : { repo: rule.repo }),
		...(rule.createdAt === undefined ? {} : { createdAt: rule.createdAt }),
		rule,
	};
}

function sessionDecision(kind: "session" | "denied", key: string): DecisionRecord {
	return {
		kind,
		shortId: shortIdOf(`session|${kind}|${key}`),
		id: key,
		summary: sessionKeySummary(key),
	};
}

/** Every saved decision in display order: repository grants, denials, then session allows, denials. */
export function decisionRecords(
	state: Pick<CapabilityState, "grants" | "denials">,
	sessions: SessionDecisions,
): DecisionRecord[] {
	return [
		...state.grants.map((rule) => repositoryDecision("grant", rule)),
		...state.denials.map((rule) => repositoryDecision("deny", rule)),
		...sessions.allowed.map((key) => sessionDecision("session", key)),
		...sessions.denied.map((key) => sessionDecision("denied", key)),
	];
}

/** One listed line: label, short id, readable summary, and repository metadata for stored rules. */
export function decisionLine(record: DecisionRecord): string {
	const label = record.kind.padEnd(9);
	const meta =
		record.kind === "grant" || record.kind === "deny"
			? ` · repo ${record.repo ?? "any repository"} · ${record.createdAt ?? "legacy"}`
			: "";
	return `${label}${record.shortId}  ${record.summary}${meta}`;
}

/** Resolve a person's revoke argument: short id, exact internal id, or a unique short-id prefix. */
export function resolveDecision(records: readonly DecisionRecord[], query: string): DecisionResolution {
	const trimmed = query.trim();
	if (trimmed === "") return { status: "none" };
	const lower = trimmed.toLowerCase();
	const exactShort = records.filter((record) => record.shortId.toLowerCase() === lower);
	if (exactShort.length === 1) return { status: "one", record: exactShort[0] as DecisionRecord };
	if (exactShort.length > 1) return { status: "ambiguous", matches: exactShort };
	const exactId = records.filter((record) => record.id === trimmed);
	if (exactId.length === 1) return { status: "one", record: exactId[0] as DecisionRecord };
	if (exactId.length > 1) return { status: "ambiguous", matches: exactId };
	const prefixed = records.filter((record) => record.shortId.toLowerCase().startsWith(lower));
	if (prefixed.length === 1) return { status: "one", record: prefixed[0] as DecisionRecord };
	if (prefixed.length > 1) return { status: "ambiguous", matches: prefixed };
	return { status: "none" };
}

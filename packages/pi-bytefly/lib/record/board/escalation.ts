/**
 * What an agent escalation to the person records, and the report that reads it.
 *
 * One vocabulary for the record, the report and the page: a session that parks a card on a person's
 * pen, a lead that refuses its own decision, and a send addressed to `person` all name one of four
 * codes and one line saying why the previous level could not decide. The ledger is one file per
 * escalation under `<team>/escalations/`, written beside the human queue and read by `team state`.
 *
 * `board/` reaches only the floor and `host/`, so the file I/O for this ledger lives here as it does in
 * the human queue. The vocabulary is the shared part: the card's `Waiting`, the mail's send fields and
 * the state report import this list rather than spelling four codes each.
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { clipText, sanitizeLine } from "../../base/text.ts";
import { asRecord } from "../../base/value.ts";
import { listJson, readJsonAs, writeJsonAtomic } from "../../host/files.ts";
import type { BoardAuthority } from "./settings.ts";
import type { Actor } from "./contract.ts";
import { isPerson } from "./sign.ts";

/** The closed reason vocabulary: why an agent could not settle this one level below. */
export const ESCALATION_REASONS = ["authority", "judgment", "context", "risk"] as const;

/** One fixed reason code an escalation records. */
export type EscalationReason = (typeof ESCALATION_REASONS)[number];

/** What the agent's act was asking the person for. */
export const ESCALATION_TRIGGERS = ["ask", "park", "decision"] as const;

/** One kind of escalation door. */
export type EscalationTrigger = (typeof ESCALATION_TRIGGERS)[number];

/** The longest one line of why an escalation happened, matching a park's `why` cap. */
export const MAX_ESCALATION_WHY = 200;

/** The directory one team root files its escalation ledger in. */
export const ESCALATION_DIR_NAME = "escalations";

/** Whether `value` is one of the closed reason codes. */
export function isEscalationReason(value: unknown): value is EscalationReason {
	return typeof value === "string" && (ESCALATION_REASONS as readonly string[]).includes(value);
}

/** Whether `value` is one of the three escalation triggers. */
export function isEscalationTrigger(value: unknown): value is EscalationTrigger {
	return typeof value === "string" && (ESCALATION_TRIGGERS as readonly string[]).includes(value);
}

/** What a park carries when it escalates: the trigger and the code it chose. */
export interface EscalationMark {
	trigger: EscalationTrigger;
	reason: EscalationReason;
}

/** Whether `value` is an escalation mark a park may carry. */
export function isEscalationMark(value: unknown): value is EscalationMark {
	const mark = asRecord(value);
	if (mark === undefined) return false;
	return isEscalationTrigger(mark.trigger) && isEscalationReason(mark.reason);
}

/** One ledger entry: who escalated what, with which code, and the line saying why. */
export interface EscalationRecord {
	id: string;
	trigger: EscalationTrigger;
	reason: EscalationReason;
	why: string;
	by: string;
	at: number;
	card?: string;
}

/** Whether `value` is one escalation ledger entry this build can read. */
export function isEscalationRecord(value: unknown): value is EscalationRecord {
	const record = asRecord(value);
	if (record === undefined) return false;
	if (typeof record.id !== "string" || record.id === "") return false;
	if (!isEscalationTrigger(record.trigger) || !isEscalationReason(record.reason)) return false;
	if (typeof record.why !== "string" || record.why === "" || record.why.length > MAX_ESCALATION_WHY) return false;
	if (typeof record.by !== "string" || record.by === "") return false;
	if (typeof record.at !== "number" || !Number.isInteger(record.at)) return false;
	if (record.card !== undefined && (typeof record.card !== "string" || record.card === "")) return false;
	return true;
}

/** The refusal sentence for a missing or unknown reason, naming the whole vocabulary. */
function reasonSentence(trigger: EscalationTrigger, raw: unknown): string {
	const codes = ESCALATION_REASONS.join(", ");
	if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
		const act =
			trigger === "ask" ? "a send to person" : trigger === "decision" ? "a lead's refusal to decide" : "a park";
		return `${act} needs \`reason\`: one of ${codes} — say why the previous level could not decide.`;
	}
	const shown = typeof raw === "string" ? clipText(sanitizeLine(raw), 40) : String(raw);
	return `\`reason\` "${shown}" is not an escalation code; use one of ${codes}.`;
}

/**
 * Normalize the reason field a tool publishes, or say why it is not a code.
 *
 * Absent is allowed here: whether the send or park is an escalation is decided by its own door, and
 * this settles only the value when one was named.
 */
export function normalizeReason(raw: unknown): { value?: EscalationReason } | { error: string } {
	if (raw === undefined) return {};
	const value = typeof raw === "string" ? raw.trim() : raw;
	if (!isEscalationReason(value)) return { error: reasonSentence("ask", raw) };
	return { value };
}

/** The reason a person-addressed send must carry, or the refusal that names the four codes. */
export function askReason(raw: unknown): { reason: EscalationReason } | { error: string } {
	if (isEscalationReason(raw)) return { reason: raw };
	return { error: reasonSentence("ask", raw) };
}

/** What a park decides about its escalation: a mark to record, nothing, or the refusal. */
export type ParkEscalation = { escalation?: EscalationMark } | { error: string };

/**
 * Whether a park is an escalation, and the code it must carry.
 *
 * Effective authority is the card's own (`effectiveAuthority`), already clamped under the board's.
 * A person's park is the brake and records no code; a worker's park on a lead board waits for the
 * lead and records none either. A session parking on a person's pen escalates as `park`; the seat
 * parking a card whose effective authority is the lead's is refusing its own decision, so `decision`.
 */
export function parkEscalation(input: {
	authority: BoardAuthority;
	actor: Pick<Actor, "id" | "seat">;
	rawReason: unknown;
}): ParkEscalation {
	const { authority, actor, rawReason } = input;
	if (isPerson(actor)) {
		if (rawReason !== undefined) {
			return { error: "a person's park is the brake and records no escalation reason code." };
		}
		return {};
	}
	if (authority === "person") {
		if (!isEscalationReason(rawReason)) return { error: reasonSentence("park", rawReason) };
		return { escalation: { trigger: "park", reason: rawReason } };
	}
	if (actor.seat !== undefined) {
		if (!isEscalationReason(rawReason)) return { error: reasonSentence("decision", rawReason) };
		return { escalation: { trigger: "decision", reason: rawReason } };
	}
	if (rawReason !== undefined) {
		return { error: "a worker's park on a lead board waits for the lead and records no escalation reason code." };
	}
	return {};
}

/** One settled line saying why an escalation happened. */
export function escalationWhy(text: string): string {
	const line = sanitizeLine(text).trim();
	return clipText(line === "" ? "escalated to the person" : line, MAX_ESCALATION_WHY);
}

/** The escalation ledger directory under a team root. */
export function escalationDirOf(teamDir: string): string {
	return join(teamDir, ESCALATION_DIR_NAME);
}

/** One entry's file in the ledger. */
export function escalationFileOf(teamDir: string, id: string): string {
	return join(escalationDirOf(teamDir), `${id}.json`);
}

/** What a write needs to mint one ledger entry; `id` is supplied when a message owns it too. */
export interface EscalationInput {
	id?: string;
	trigger: EscalationTrigger;
	reason: EscalationReason;
	why: string;
	by: string;
	at: number;
	card?: string;
}

/** Append one escalation to the team ledger. */
export async function recordEscalation(teamDir: string, input: EscalationInput): Promise<EscalationRecord> {
	const record: EscalationRecord = {
		id: input.id ?? `${input.at}-${randomBytes(4).toString("hex")}`,
		trigger: input.trigger,
		reason: input.reason,
		why: escalationWhy(input.why),
		by: input.by,
		at: input.at,
		...(input.card === undefined ? {} : { card: input.card }),
	};
	await writeJsonAtomic(escalationFileOf(teamDir, record.id), record);
	return record;
}

/** Record the escalation a successful park carry, when it asked the person. */
export async function recordParkEscalation(
	teamDir: string,
	card: { id: string; waiting?: { why: string; escalation?: EscalationMark } },
	by: string,
	at: number,
): Promise<EscalationRecord | undefined> {
	const waiting = card.waiting;
	const mark = waiting?.escalation;
	if (waiting === undefined || mark === undefined) return undefined;
	return await recordEscalation(teamDir, {
		trigger: mark.trigger,
		reason: mark.reason,
		why: waiting.why,
		by,
		at,
		card: card.id,
	});
}

/** Every readable escalation, oldest first: files this build cannot read are left out, never repaired. */
export async function readEscalations(teamDir: string): Promise<EscalationRecord[]> {
	const dir = escalationDirOf(teamDir);
	const records: EscalationRecord[] = [];
	for (const file of await listJson(dir)) {
		const record = readJsonAs(join(dir, file), isEscalationRecord);
		if (record !== undefined) records.push(record);
	}
	return records.sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));
}

/** The two structural gate counts and the agent escalations, kept apart on purpose. */
export interface EscalationGates {
	plan: number;
	review: number;
	land: number;
}

/** One card's count inside a reason group: `#4 2`, or `ask 1` for a record with no card. */
export interface EscalationCardCount {
	card: string;
	count: number;
}

/** One reason's escalations, with the cards they came from. */
export interface EscalationReasonGroup {
	reason: EscalationReason;
	count: number;
	cards: readonly EscalationCardCount[];
}

/** The report's two halves: totals per reason, and totals per card across reasons. */
export interface EscalationSummary {
	total: number;
	byReason: readonly EscalationReasonGroup[];
	byCard: readonly EscalationCardCount[];
}

function cardLabelOf(record: EscalationRecord): string {
	return record.card === undefined ? record.trigger : `#${record.card}`;
}

function cardOrder(left: EscalationCardCount, right: EscalationCardCount): number {
	const parse = (label: string): number | undefined => {
		const match = /^#(\d+)$/.exec(label);
		return match === null ? undefined : Number(match[1]);
	};
	const a = parse(left.card);
	const b = parse(right.card);
	if (a !== undefined && b !== undefined) return a - b;
	if (a !== undefined) return -1;
	if (b !== undefined) return 1;
	return left.card.localeCompare(right.card);
}

/** Aggregate escalations by reason (vocabulary order) and by card, deterministically. */
export function summarizeEscalations(records: readonly EscalationRecord[]): EscalationSummary {
	const reasons = new Map<EscalationReason, Map<string, number>>();
	const cards = new Map<string, number>();
	for (const record of records) {
		const label = cardLabelOf(record);
		cards.set(label, (cards.get(label) ?? 0) + 1);
		const group = reasons.get(record.reason) ?? new Map<string, number>();
		group.set(label, (group.get(label) ?? 0) + 1);
		reasons.set(record.reason, group);
	}
	const byReason: EscalationReasonGroup[] = [];
	for (const reason of ESCALATION_REASONS) {
		const group = reasons.get(reason);
		if (group === undefined) continue;
		const entries = [...group.entries()].map(([card, count]) => ({ card, count })).sort(cardOrder);
		byReason.push({
			reason,
			count: entries.reduce((sum, entry) => sum + entry.count, 0),
			cards: entries,
		});
	}
	const byCard = [...cards.entries()].map(([card, count]) => ({ card, count })).sort(cardOrder);
	return { total: records.length, byReason, byCard };
}

/**
 * The interventions block `team state` appends: structural gates as counts only, then the agent
 * escalations grouped by reason with each reason's per-card counts.
 */
export function formatInterventions(gates: EscalationGates, records: readonly EscalationRecord[]): string {
	const summary = summarizeEscalations(records);
	const lines = [
		`structural gates: plan ${gates.plan} · review ${gates.review} · land ${gates.land}`,
		`agent escalations: ${summary.total}`,
	];
	if (summary.total === 0) lines.push("  none");
	for (const group of summary.byReason) {
		const cards = group.cards.map((entry) => `${entry.card} ${entry.count}`).join(", ");
		lines.push(`  ${group.reason} ${group.count} — ${cards}`);
	}
	return lines.join("\n");
}

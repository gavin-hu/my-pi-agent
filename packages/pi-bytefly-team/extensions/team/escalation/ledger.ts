/**
 * The escalation ledger: the normalizers that validate a code or a park, and the one file per entry
 * under `<team>/escalations/`.
 *
 * The vocabulary lives in `lib/record/board/escalation.ts`, the shared part every entry imports; the
 * ledger is team-only work, so its writing and reading live here (#1825). A session that parks a card
 * on a person's pen, a lead that refuses its own decision and a send addressed to `person` all record
 * through this module, and `team state` reads the same files back.
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { clipText, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { listJson, readJsonAs, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import {
	ESCALATION_DIR_NAME,
	ESCALATION_REASONS,
	type EscalationMark,
	type EscalationReason,
	type EscalationTrigger,
	isEscalationReason,
	isEscalationTrigger,
} from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import type { BoardAuthority } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { isPerson } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";

/** The longest one line of why an escalation happened, matching a park's `why` cap. */
export const MAX_ESCALATION_WHY = 200;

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

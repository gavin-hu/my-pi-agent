/**
 * What an agent escalation to the person records: the closed vocabulary the record, the report and
 * the page all share.
 *
 * A session that parks a card on a person's pen, a lead that refuses its own decision, and a send
 * addressed to `person` all name one of four codes and one line saying why the previous level could
 * not decide. The card's `Waiting`, the mail's send fields and the state report import this list
 * rather than spelling four codes each.
 *
 * The ledger I/O, the normalizers and the interventions report live in the team extension's
 * `escalation/ledger.ts` and `escalation/report.ts` since #1825; this module keeps the vocabulary.
 */

import { asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";

/** The closed reason vocabulary: why an agent could not settle this one level below. */
export const ESCALATION_REASONS = ["authority", "judgment", "context", "risk"] as const;

/** One fixed reason code an escalation records. */
export type EscalationReason = (typeof ESCALATION_REASONS)[number];

/** What the agent's act was asking the person for. */
export const ESCALATION_TRIGGERS = ["ask", "park", "decision"] as const;

/** One kind of escalation door. */
export type EscalationTrigger = (typeof ESCALATION_TRIGGERS)[number];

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

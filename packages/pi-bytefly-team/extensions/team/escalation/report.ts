/**
 * The interventions report `team state` appends: structural gates as counts only, then the agent
 * escalations grouped by reason with each reason's per-card counts.
 *
 * Pure: it reads the ledger records a caller already has and answers one string; the ledger and its
 * vocabulary live beside it in `ledger.ts` and `lib/record/board/escalation.ts` (#1825).
 */

import { ESCALATION_REASONS, type EscalationReason } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import type { EscalationRecord } from "./ledger.ts";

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

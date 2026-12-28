/**
 * The policy contribution contract: what a facet pack adds to base policy.
 *
 * Base knows only its own tools. A facet contributes its tools' effect rows, its action tables, the
 * plan-mode rules a class cannot express, and its routing exemptions. The contract is pure data and
 * functions: a caller asks the bus once at session start, caches the merged table in its closure, and
 * every later verdict and effect lookup stays synchronous.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ROUTE_EXEMPT } from "../routing.ts";
import { EFFECTS, type Effect, type PolicyTable } from "./effect-table.ts";
import type { Rule } from "./mode-stack.ts";
import { VERBS, type Verbs } from "./verbs.ts";

/** EventBus channel: base policy asks every loaded extension for its contribution at session start. */
export const POLICY_CONTRIBUTION_CHANNEL = "my-pi-agent/policy-contribution";

/** One facet's answer to the policy bus: any subset of the policy surfaces it owns. */
export interface PolicyContribution {
	/** Tool name -> effect row, including an action-shaped tool's own classifier. */
	readonly effects?: Readonly<Record<string, Effect>>;
	/** Action tables owned by this facet, so tree-work questions can judge their calls. */
	readonly verbs?: readonly Verbs<string>[];
	/** Plan-mode rules for this facet's tools where the effect class is not enough. */
	readonly planRules?: readonly Rule[];
	/** Routing exemptions this facet states, keyed by tool name. */
	readonly routeExempt?: Readonly<Record<string, string>>;
}

/** Payload on {@link POLICY_CONTRIBUTION_CHANNEL}: the one door a facet answers through. */
export interface PolicyContributionEvent {
	/** Add one facet's policy contribution. */
	add(contribution: PolicyContribution): void;
}

/** Merge contributions over base into one cached table. */
export function buildPolicyTable(contributions: readonly PolicyContribution[] = []): PolicyTable {
	const effects: Record<string, Effect> = { ...EFFECTS };
	const verbs: Verbs<string>[] = [...VERBS];
	const routeExempt: Record<string, string> = { ...ROUTE_EXEMPT };
	for (const contribution of contributions) {
		for (const [tool, effect] of Object.entries(contribution.effects ?? {})) effects[tool] = effect;
		for (const actionTable of contribution.verbs ?? []) verbs.push(actionTable);
		Object.assign(routeExempt, contribution.routeExempt);
	}
	return { effects, verbs, routeExempt };
}

/** Ask every loaded extension for its policy contribution, synchronously over `pi.events`. */
export function collectPolicyContributions(pi: Pick<ExtensionAPI, "events">): readonly PolicyContribution[] {
	const collected: PolicyContribution[] = [];
	const events = pi.events as unknown as { emit?: (channel: string, data: unknown) => void } | undefined;
	if (typeof events?.emit !== "function") return collected;
	events.emit(POLICY_CONTRIBUTION_CHANNEL, {
		add: (contribution: PolicyContribution) => {
			collected.push(contribution);
		},
	});
	return collected;
}

/** Answer contribution requests with one static contribution; returns the unsubscribe. */
export function registerPolicyContribution(
	pi: Pick<ExtensionAPI, "events">,
	contribution: PolicyContribution,
): () => void {
	const events = pi.events as unknown as
		| {
				on?: (channel: string, handler: (data: unknown) => void) => () => void;
		  }
		| undefined;
	if (typeof events?.on !== "function") return () => {};
	return events.on(POLICY_CONTRIBUTION_CHANNEL, (data: unknown) => {
		if (typeof data !== "object" || data === null) return;
		const add = (data as { add?: unknown }).add;
		if (typeof add !== "function") return;
		add(contribution);
	});
}

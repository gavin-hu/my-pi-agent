/**
 * The comparison an opening asks for, shared by the review session and the page address.
 *
 * Both doors accept the six preset words or a pair of sides, and both owe the same refusal when a
 * word names no comparison, a side is too long, no base resolves, or the two sides read the same
 * thing. Keeping the whole ask in one place is what makes `/review`, the tool and an address
 * resolve one scope rather than three near-copies of the rules.
 */

import { NO_BASE } from "../../diff/read.ts";
import {
	MAX_BASE_LENGTH,
	NO_COMPARISON,
	parsePreset,
	parseSide,
	presetScope,
	resolveComparison,
	type ReviewPreset,
	type ReviewScope,
} from "../../diff/scope.ts";
import type { ReviewCurrent } from "./current.ts";

/** What a door asks for: a preset word or a pair of sides, any of which may be absent. */
export interface OpeningAsk {
	scope?: string | null;
	from?: string | null;
	to?: string | null;
}

/** The comparison an ask resolves to, or the sentence both doors print for the refusal. */
export type OpeningOutcome =
	| { kind: "scope"; scope: ReviewScope; preset?: ReviewPreset }
	| { kind: "refused"; reason: string };

/** Resolve one ask against the session's current review reader. */
export async function resolveOpening(current: ReviewCurrent, input: OpeningAsk): Promise<OpeningOutcome> {
	const word = input.scope ?? null;
	const preset = parsePreset(word);
	if (word !== null && preset === undefined) {
		return { kind: "refused", reason: `"${word}" is not a comparison this page offers` };
	}
	for (const ref of [input.from, input.to]) {
		if (ref !== null && ref !== undefined && ref.length > MAX_BASE_LENGTH) {
			return {
				kind: "refused",
				reason: `a side is ${ref.length} characters; the longest accepted is ${MAX_BASE_LENGTH}`,
			};
		}
	}
	const from = parseSide(input.from);
	const to = parseSide(input.to);
	let defaultRef: string | undefined;
	// Only a comparison that names `default` — `change`, `branch`, or a pair that leaves its left side
	// to it — needs the repository's base branch. `last`, `uncommitted`, `staged` and `worktree` name
	// both sides themselves, so a repository whose base cannot be detected still opens them.
	const needsBase = preset === undefined ? from === undefined : presetScope(preset, undefined) === undefined;
	if (needsBase) {
		const answered = await current.reader().baseRef();
		if (answered.kind === "failed") return { kind: "refused", reason: answered.message };
		defaultRef = answered.ref;
	}
	// One rule for both doors, in `resolveComparison`: a bare open is the whole change and says so,
	// and a pair a reader typed is honoured as typed and named when it equals a preset (#1640).
	const asked = resolveComparison(
		{
			...(preset === undefined ? {} : { preset }),
			...(from === undefined ? {} : { from }),
			...(to === undefined ? {} : { to }),
		},
		defaultRef,
	);
	if (asked.kind === "no-base") return { kind: "refused", reason: NO_BASE };
	if (asked.kind === "compares-nothing") return { kind: "refused", reason: NO_COMPARISON };
	return {
		kind: "scope",
		scope: asked.scope,
		...(asked.preset === undefined ? {} : { preset: asked.preset }),
	};
}

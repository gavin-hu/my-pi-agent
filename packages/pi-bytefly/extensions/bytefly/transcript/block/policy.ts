/**
 * The per-tool policy the tool-block frame reads.
 *
 * One table replaces the scattered tool-name checks: the frame asks what a tool is
 * (result-on-call, pack-drawn, compacted, shell, write, folded error, list noun)
 * instead of naming it again at each branch. A tool absent from the table gets the
 * generic policy, which is how a tool with no renderer of its own reads.
 */

/** What one item of a list result is called on the call line. */
export type ListNoun = "hit" | "entry";

/** Everything the frame needs to know about one tool name. */
export interface ToolPolicy {
	/** The call body carries the result, so the call frame rails it. */
	resultOnCall: boolean;
	/** The pack draws the body itself rather than framing the host renderer. */
	packDrawn: boolean;
	/** The result is a list capped at rest by the frame. */
	compacted: boolean;
	/** The result is a shell run whose outcome lives on the call line. */
	shell: boolean;
	/** The call reports a write summary on its line. */
	write: boolean;
	/** A failed result shows the kit error line instead of the host renderer. */
	foldedError: boolean;
	/** The noun a list call line names its count with, when the tool is a list. */
	listNoun?: ListNoun;
}

const FALLBACK: ToolPolicy = {
	resultOnCall: false,
	packDrawn: false,
	compacted: false,
	shell: false,
	write: false,
	foldedError: false,
};

const TOOL_POLICIES: Readonly<Record<string, ToolPolicy>> = {
	edit: { ...FALLBACK, resultOnCall: true, packDrawn: true },
	write: { ...FALLBACK, resultOnCall: true, write: true },
	grep: { ...FALLBACK, compacted: true, listNoun: "hit" },
	find: { ...FALLBACK, compacted: true, listNoun: "entry" },
	ls: { ...FALLBACK, compacted: true, listNoun: "entry" },
	bash: { ...FALLBACK, shell: true },
	powershell: { ...FALLBACK, shell: true },
	read: { ...FALLBACK, foldedError: true },
};

/** The policy for `toolName`, or the generic fallback for a tool with no entry. */
export function policyFor(toolName: string): ToolPolicy {
	return Object.hasOwn(TOOL_POLICIES, toolName) ? (TOOL_POLICIES[toolName] ?? FALLBACK) : FALLBACK;
}

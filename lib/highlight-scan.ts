/**
 * The character reads every tokenizer shares, and the step budget that bounds one pass.
 *
 * A tokenizer walks a line with an index it has to advance. A branch that leaves the index where
 * it was spins forever, and the page that asked for the highlight never returns — on the same
 * thread the agent runs on, since the browse server renders a page inside the request (#1036 was
 * one such branch, a YAML sign before a digit). So every scan loop spends a step from a budget its
 * caller holds, and a spent budget ends the scan instead of the agent.
 *
 * The budget is a value, never module state: Pi loads each extension with its own module cache, so
 * a module variable here would be one copy per extension, and `test/boundaries.test.ts` holds
 * `lib/` to that. `createBudget` returns the one a caller passes through its scan.
 */

/**
 * Steps one highlight pass may take before it answers the plain lines instead.
 *
 * Sized over the page's own caps rather than over a guess: `maxTextLines` is 5000 lines and
 * `maxFileBytes` 1 MiB, so a real file spends about one step per character — half this. A scanner
 * that stops advancing reaches the limit in a fraction of a second and the page draws plain.
 */
export const SCAN_STEP_BUDGET = 2_000_000;

/**
 * What a surface says when its pass went plain: one sentence, so a code page and a diff row cannot
 * describe the same fallback two ways.
 */
export const HIGHLIGHT_PLAIN_NOTE = "Highlighting took too long, so the code is shown as plain text.";

/** One pass's step allowance: what it may spend, what it has spent, and whether it ran out. */
export interface ScanBudget {
	/** The most steps this pass may take. */
	readonly limit: number;
	/** Steps taken so far. */
	used: number;
	/** Whether a scan asked for a step it did not have, so its answer is partial. */
	spent: boolean;
}

/** A budget for one pass; the default is {@link SCAN_STEP_BUDGET}. */
export function createBudget(limit: number = SCAN_STEP_BUDGET): ScanBudget {
	return { limit, used: 0, spent: false };
}

/**
 * Take one step, answering `false` once the pass is out of steps.
 *
 * A scan loop is `while (i < line.length && spendStep(budget))`: the loop that ends early is one
 * that was given no step, so an advancing scan is untouched and a stuck one terminates, with
 * `spent` telling the caller its partial markup is to be discarded.
 */
export function spendStep(budget: ScanBudget): boolean {
	if (budget.used >= budget.limit) {
		budget.spent = true;
		return false;
	}
	budget.used += 1;
	return true;
}

export function isDigit(ch: string): boolean {
	return ch >= "0" && ch <= "9";
}

function isHex(ch: string): boolean {
	return isDigit(ch) || (ch >= "a" && ch <= "f") || (ch >= "A" && ch <= "F");
}

export function isIdentStart(ch: string): boolean {
	return ch === "_" || ch === "$" || (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

export function isIdentPart(ch: string): boolean {
	return isIdentStart(ch) || isDigit(ch);
}

/** Consume a CSS name, which additionally allows `-` (properties, at-rules). */
export function readCssName(line: string, from: number): number {
	let i = from;
	while (i < line.length && (isIdentPart(line[i]) || line[i] === "-")) i++;
	return i;
}

/** The next non-space character at or after `from`, or `""` at end of line. */
export function nextNonSpace(line: string, from: number): string {
	for (let i = from; i < line.length; i++) {
		const ch = line[i];
		if (ch !== " " && ch !== "\t") return ch;
	}
	return "";
}

/** The index of the closing `quote`, honoring `\` escapes, or `-1`. */
export function findQuote(line: string, from: number, quote: string): number {
	for (let i = from; i < line.length; i++) {
		const ch = line[i];
		if (ch === "\\") {
			i++;
			continue;
		}
		if (ch === quote) return i;
	}
	return -1;
}

/** Consume a numeric literal (hex, decimal, fraction, exponent, BigInt), sign included. */
export function readNumber(line: string, from: number): number {
	let i = line[from] === "+" || line[from] === "-" ? from + 1 : from;
	if (line[i] === "0" && (line[i + 1] === "x" || line[i + 1] === "X")) {
		i += 2;
		while (i < line.length && (isHex(line[i]) || line[i] === "_")) i++;
	} else {
		while (i < line.length && (isDigit(line[i]) || line[i] === "_")) i++;
		if (line[i] === ".") {
			i++;
			while (i < line.length && (isDigit(line[i]) || line[i] === "_")) i++;
		}
		if (line[i] === "e" || line[i] === "E") {
			i++;
			if (line[i] === "+" || line[i] === "-") i++;
			while (i < line.length && isDigit(line[i])) i++;
		}
	}
	if (line[i] === "n") i++;
	return i;
}

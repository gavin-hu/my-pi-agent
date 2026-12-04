/**
 * A plan file a previous build wrote: the v1 promise block, and the body it came with.
 *
 * One copy, because two suites read it — the review's gap rows and the page's payload — and a second
 * hand-written block would be a fixture that drifts from the format it stands for. The migration is
 * the only reader of this format now, so the fixture is the block as `parseRecord` accepted it.
 */

/** A v1 file: the promise block, and the body it was written above. */
export function v1File(body: string): string {
	return [
		"---",
		"plan: 1",
		'outcome: "A store past its bound is reaped in one pass."',
		"checks:",
		'  - claim: "the 20 removed are named"',
		"    run: bun test prune.test.ts",
		"not_doing:",
		'  - "not changing the default"',
		"revision: 1",
		"deviations:",
		"  []",
		"comments:",
		"  []",
		"---",
		"",
		body,
	].join("\n");
}

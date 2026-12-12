/**
 * `extensions/subagent/extension.test.ts`: 524 lines, 14 setups.
 *
 * 511 -> 535: `formatToolCall` took a column budget instead of a `preview` flag, and the row it
 * builds is now fitted to the columns the block has rather than to 40/60/200 chosen for one
 * terminal. The growth is that argument's proof — a wide row grows, a narrow one clips — and it is
 * paid out of the ceiling's room, not by adding an entry.
 *
 * 535 -> 524 for #1695: two shapes leave, so the batch, the hand-off, the starvation and the
 * accounting cases are graphs — and the parallel/chain pair that duplicated them is one case each.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = {
	file: "packages/pi-bytefly/extensions/subagent/extension.test.ts",
	lines: 524,
	setups: 14,
} as const;

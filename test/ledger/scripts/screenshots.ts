/**
 * `scripts/screenshots.test.ts`: 673 lines, 13 setups.
 *
 * 674 -> 673 for #1729: the hero's turn now fills its window, so the row above the Goal rail is
 * the turn rule rather than a spare row, and the suite asserts the whole gap between them is blank
 * — one line where the old claim and its message took two.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = { file: "scripts/screenshots.test.ts", lines: 673, setups: 13 } as const;

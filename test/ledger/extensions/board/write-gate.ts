/**
 * `extensions/board/write-gate.test.ts`: 450 lines, 8 setups.
 *
 * The last 18 are #1597's: the derived `git` row was implemented and unproven, so the suite gained the
 * writer's refusal in both lanes it can be refused from, and the execute lane's positive half. The
 * height rises rather than the suite splitting because the eight worlds are this table's own rows.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = { file: "extensions/board/write-gate.test.ts", lines: 450, setups: 8 } as const;

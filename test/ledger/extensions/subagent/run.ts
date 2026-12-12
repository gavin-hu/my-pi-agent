/**
 * `extensions/subagent/run.test.ts`: 464 lines, 3 setups.
 *
 * 452 -> 464: a run record now keeps the directory a task named, so the suite asserts both halves —
 * the child spawned at that path, and the record carrying it only when it differs from the session's.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = { file: "packages/pi-bytefly/extensions/subagent/run.test.ts", lines: 463, setups: 3 } as const;

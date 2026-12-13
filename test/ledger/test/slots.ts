/**
 * `test/slots.test.ts`: 422 lines, 4 setups.
 *
 * The row arrived with #1726, which gave the "a bare run" world one more case: the suite sat at 398
 * of the 400-line bar, so the next case in it is the one that names it. A split by capability — the
 * machine's directory and the process-liveness worlds are not leases — is what would delete this file.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = { file: "test/slots.test.ts", lines: 422, setups: 4 } as const;

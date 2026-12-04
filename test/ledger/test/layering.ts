/**
 * `test/layering.test.ts`: 518 lines, 2 setups.
 *
 * The root contracts, measured from #746 on. Each grew while the bar read only the suites
 * beside an extension, and `tool-render` reaching 503 is the proof that silence was not safe:
 * this card split it, which is why there is no entry for it here.
 * `test/layering.test.ts` is one suite by necessity: the ladder, the surface rule, the public
 * modules and the request matrix are one question — which edge is allowed — asked four ways.
 */

/** The row the suite-size ledger reads; a split deletes this file and edits nothing else. */
export const row = { file: "test/layering.test.ts", lines: 494, setups: 2 } as const;

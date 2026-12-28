/**
 * The one deferred facade for the bus's record layer.
 *
 * The mail store defers the record shapes so a mail-only start pays nothing for the parsers, and the
 * one `import()` that loads them lives in `mail/store/bus.ts` (`recordTypes`). The record's shared half
 * and the team's pane/claim half are two modules now (`record.ts` and `pane.ts`), so this facade
 * re-exports both under one target and every caller keeps the single deferred load (#1825).
 */

export type { SessionMode, SessionRecord } from "./record.ts";
export { parseSessionRecord, seenOf } from "./record.ts";
export type { ClaimRecord, Pane } from "./pane.ts";
export { claimsWithLiveLabels, paneOf, parseClaimRecord, samePane } from "./pane.ts";

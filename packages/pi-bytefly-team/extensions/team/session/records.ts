/**
 * The one deferred facade for the bus's record layer.
 *
 * The mail store defers the record shapes so a mail-only start pays nothing for the parsers, and the
 * one `import()` that loads them lives in `mail/store.ts` (`recordTypes`). The record's shared half
 * and the team's half are two modules now, so this facade re-exports both under one target and
 * every caller keeps the single deferred load (#1825).
 */

export type { SessionMode, SessionRecord } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
export { parseSessionRecord, seenOf } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
export type { ClaimRecord, Pane } from "./record.ts";
export { claimsWithLiveLabels, paneOf, parseClaimRecord, samePane } from "./record.ts";

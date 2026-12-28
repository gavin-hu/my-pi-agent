/**
 * The round's deferred module record, as a leaf every consumer can name.
 *
 * Each field is the real module's type, so reading a handle needs no cast. The modules that reach
 * this record do not import it for a broad contract: method-only callers depend on
 * `card/session-base.ts`, and the few consumers needing a slice declare that slice, so these
 * type-only edges close no import cycle.
 */

import type { Lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";

/** The round's one record of deferred modules, behind a field per module. */
export interface BoardDeferred {
	archive: Lazy<typeof import("./card/archive.ts")>;
	boardContext: Lazy<typeof import("./board-context.ts")>;
	claims: Lazy<typeof import("./card/claims.ts")>;
	dispatch: Lazy<typeof import("./card/dispatch.ts")>;
	ended: Lazy<typeof import("./ended.ts")>;
	join: Lazy<typeof import("./roster/join.ts")>;
	landing: Lazy<typeof import("./card/landing.ts")>;
	leadContext: Lazy<typeof import("./lead-context.ts")>;
	listing: Lazy<typeof import("./card/listing.ts")>;
	modeState: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts")>;
	notice: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")>;
	notices: Lazy<typeof import("./card/notices.ts")>;
	policy: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/host/policy.ts")>;
	proof: Lazy<typeof import("./card/proof.ts")>;
	repoState: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/host/git/read.ts")>;
	runtime: Lazy<typeof import("./runtime.ts")>;
	seatLease: Lazy<typeof import("./card/seat-text.ts")>;
	self: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")>;
	staleNote: Lazy<typeof import("./stale-note.ts")>;
	stateRead: Lazy<typeof import("./state-read.ts")>;
	storePaths: Lazy<typeof import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")>;
	teammate: Lazy<typeof import("./roster/name.ts")>;
	worktreeGate: Lazy<typeof import("./card/worktree.ts")>;
	writeGate: Lazy<typeof import("./write-gate.ts")>;
	writes: Lazy<typeof import("./card/writes.ts")>;
}

/** One deferred module, as the consumer that named it reads it. */
export async function moduleOf<T>(lazy: Lazy<T>): Promise<T> {
	return await lazy.get();
}

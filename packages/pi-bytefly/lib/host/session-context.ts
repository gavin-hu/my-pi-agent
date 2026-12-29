/**
 * The minimal part of a Pi context that names its session when a host read needs it.
 *
 * One structural shape so a host seam and a test can ask for a session id without importing the whole
 * extension context; `record/session/self.ts` delegates here rather than keeping a second reader.
 */

/** The part of a Pi context that identifies its session when a worktree read needs it. */
export interface SessionContextLike {
	sessionManager?: { getSessionId?(): string };
}

/** The session id a context carries, or `undefined` when the context or manager cannot give one. */
export function sessionIdOf(ctx: SessionContextLike | undefined): string | undefined {
	try {
		const id = ctx?.sessionManager?.getSessionId?.();
		return typeof id === "string" && id !== "" ? id : undefined;
	} catch {
		return undefined;
	}
}

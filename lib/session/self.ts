/**
 * This process's own session, as the host answers it: the id it filed the transcript under, and the
 * name a person typed for it.
 *
 * Two questions with one shape, because they are the same fact from two sides: an id is how a session
 * is filed — a bus record, a card's owner, a resume — and a name is how a person reads it. Neither is
 * guessed here, and a host that refuses the call is a session with no id rather than an error: a
 * session that cannot name itself still works.
 *
 * Separate from `who.ts` on purpose: that module is spliced into a page and reaches no host type,
 * while both of these take the host's context. Nothing here is stored, and nothing is derived.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

/** The name a person gave this session, or `undefined` when the host holds none. */
export function sessionNameOf(ctx: Pick<ExtensionContext, "sessionManager">): string | undefined {
	try {
		return ctx.sessionManager.getSessionName();
	} catch {
		return undefined;
	}
}

/** The id the host filed this session under, or `undefined` when it reports none. */
export function sessionIdOf(ctx: Pick<ExtensionContext, "sessionManager">): string | undefined {
	try {
		const id = ctx.sessionManager.getSessionId();
		return typeof id === "string" && id !== "" ? id : undefined;
	} catch {
		return undefined;
	}
}

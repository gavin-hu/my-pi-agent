/**
 * The one-change door raw fixture helpers ring so a surface fixture can push the frame a write
 * owes without importing one another.
 */

type Listener = () => void | Promise<void>;

const listeners = new Set<Listener>();

/** Subscribe to fixture-side writes; returns the unsubscribe. */
export function onFixtureChange(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Tell every active surface fixture that a file it draws was written. */
export async function notifyFixtureChange(): Promise<void> {
	for (const listener of [...listeners]) await listener();
}

/** Ring every active surface fixture without awaiting, for a synchronous helper. */
export function notifyFixtureChangeSoon(): void {
	for (const listener of [...listeners]) void Promise.resolve(listener()).catch(() => undefined);
}

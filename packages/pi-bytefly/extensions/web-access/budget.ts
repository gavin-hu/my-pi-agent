/**
 * The call budget module's deferred load, shared by `web_fetch` and `web_search`.
 *
 * Both tools build one budget per call and dispose it in `finally`, and neither imports the
 * budget module at module scope: the extension's entry registers tools before the runtime load,
 * so the one deferral lives here rather than inside the fetch tool.
 */

/** The budget module's shape, named once: the entry defers it, so this is a type read of it. */
type BudgetModule = typeof import("@gavin-hu/pi-bytefly/lib/host/budget.ts");

/**
 * The call budget, deferred until a tool call needs it.
 *
 * The registry caches a dynamic import, so the second tool pays no second load, and no memo
 * sits beside this one.
 */
export function loadBudget(): Promise<BudgetModule> {
	return import("@gavin-hu/pi-bytefly/lib/host/budget.ts");
}

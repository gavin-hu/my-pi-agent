/**
 * The terminal e2e package's shared options: terminal size, case budget and locator wait budget.
 */

/** The terminal columns every case draws at. */
export const COLUMNS = 120;

/** The terminal rows every case draws at. */
export const ROWS = 36;

/** One case's budget, handed to Node's test runner. */
export const CASE_TIMEOUT_MS = 120_000;

/** How long one semantic locator waits for a rendered fact before it reds. */
export const TEXT_TIMEOUT_MS = 20_000;

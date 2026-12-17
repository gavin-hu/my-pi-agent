/**
 * The terminal e2e package's shared options: frame size, case budget and paint budgets.
 */

/** The terminal columns every case draws at. */
export const COLUMNS = 120;

/** The terminal rows every case draws at. */
export const ROWS = 36;

/** One case's budget, handed to Bun test by the verify:e2e runner. */
export const CASE_TIMEOUT_MS = 15_000;

/** How long one frame wait polls for a rendered fact before it reds. */
export const FRAME_WAIT_MS = 2_000;

/** How long a frame is allowed to paint after an action before it is read. */
export const FRAME_PAINT_MS = 2_000;

/** The poll interval used while waiting for a frame fact. */
export const FRAME_POLL_MS = 10;

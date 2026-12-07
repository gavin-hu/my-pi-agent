import { afterEach, beforeEach, setDefaultTimeout } from "bun:test";
import { CASE_BUDGET_MS } from "./budget.ts";
import { beginRun } from "./slots/lease.ts";

/**
 * The run's one budget, and the seven env vars a case may not leak.
 *
 * There is no lock here any more: capacity is leased per expensive child (`./slots/`), taken by the
 * browser helper and by `withSlot` where a suite spawns, so a run that only reads strings waits for
 * nothing. What the preload still owns is the pair of things every invocation needs and no suite can
 * state for itself — the case budget, because `setDefaultTimeout` is the only way a bare `bun test
 * <path>` and `bun run check` agree, and the env snapshot, because the process environment is shared
 * between files that `--isolate` gives fresh module registries.
 */
setDefaultTimeout(CASE_BUDGET_MS);

/**
 * Two bare runs on one box announce each other, once.
 *
 * A run is not an expensive child, so this claims no seat and cannot starve the browser pool: it writes
 * one record beside the slots, reads the others, and prints one line when another run is live. The line
 * is a report, never a gate — a machine that cannot be written to, or a suite run somewhere with no slot
 * directory, must not fail because of it.
 */
beginRun();

/**
 * Restore environment variables that tests mutate.
 *
 * `--isolate` gives each test file a fresh module registry but the process
 * environment is shared, so a test that sets `PI_CODING_AGENT_DIR` (or any
 * other key) without restoring it can leak into a later file. Snapshotting and
 * restoring around every test keeps the suite order-independent.
 *
 * The snapshot is also cleared for the test itself: this suite runs inside a
 * worktree session, which exports `PI_WORKTREE_ROOT`, and an inherited root
 * would silently re-root every test that resolves an effective cwd. A test that
 * wants isolation sets the key itself.
 */
const TRACKED = [
	"PI_CODING_AGENT_DIR",
	"PI_CODING_AGENT_SESSION_DIR",
	"PI_WORKTREE_ROOT",
	"PI_WORKTREE_BRANCH",
	"PI_WORKTREE_MAIN",
] as const;

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
	saved = {};
	for (const key of TRACKED) {
		saved[key] = process.env[key];
		delete process.env[key];
	}
});

afterEach(() => {
	for (const key of TRACKED) {
		const value = saved[key];
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

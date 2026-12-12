/**
 * Configuration for the watch half.
 *
 * The `watch` section of the shared `bytefly.json` (global then project, project wins), with
 * its defaults and its clamp here and its load in `../config.ts`, which owns the entry's one
 * deferral of the document: both halves read it at the same session start (card #1193).
 */

import { clampInteger } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { type ConfigLoader, loadSection } from "../config.ts";

export interface WatchConfig {
	/** Allow starting watchers; false refuses `add`. Default: true. */
	enabled: boolean;
	/** Show the status chips while watchers run or a match is unreported. */
	showStatus: boolean;
	/** Wake the agent with one triggered turn when any watcher matches. */
	wakeOnMatch: boolean;
	/** Live watchers kept before `add` is refused. */
	maxWatchers: number;
	/**
	 * Records kept in the table, running and finished together.
	 *
	 * Every finished watcher still holds its matches and raw lines, and nothing made the table
	 * shrink: a session that added, watched a command finish, and added again grew it for as
	 * long as it ran. Past this many records, `add` drops the oldest finished ones.
	 */
	maxRecords: number;
	/** Matches kept per watcher before the oldest are dropped. */
	maxMatches: number;
	/** Raw lines kept per watcher for the `logs` action. */
	maxLogLines: number;
	/**
	 * Bytes kept per watcher for the `logs` action.
	 *
	 * A count is not a size: `LineSplitter` emits lines up to 1 MiB, so `maxLogLines` alone let one
	 * watcher hold gigabytes of them. The tail is held to this many bytes of whole lines, except
	 * that the newest line is kept even when it alone is over — a tail that emptied itself would
	 * read as a broken watcher rather than as a bound that held.
	 */
	maxLogBytes: number;
	/** Lines returned to the model by `matches`/`logs` when unspecified. */
	matchLines: number;
	/**
	 * Longest prefix of a line a pattern or exclude is run against.
	 *
	 * A pattern is model-authored and matched synchronously on the poll clock, so the prefix is a
	 * time budget as well as an input budget: `LineSplitter` emits up to 1 MiB a line and every
	 * surface clips one to 200 characters, while the work grows with the square of the prefix. One
	 * unselective line measured ~145 ms at 16 KiB and ~9 ms at the shipped 4 KiB. This bounds what
	 * a line can cost; it does not make a pattern safe.
	 */
	matchChars: number;
	/** File poll interval. */
	pollMs: number;
}

export const DEFAULT_CONFIG: WatchConfig = {
	enabled: true,
	showStatus: true,
	wakeOnMatch: false,
	maxWatchers: 20,
	maxRecords: 50,
	maxMatches: 200,
	maxLogLines: 500,
	maxLogBytes: 1_048_576,
	matchLines: 50,
	matchChars: 4_096,
	pollMs: 500,
};

/** Normalize one merged config object over the running base. */
export function normalizeConfig(raw: Record<string, unknown> | undefined, base: WatchConfig): WatchConfig {
	if (!raw) return base;
	return {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
		showStatus: typeof raw.showStatus === "boolean" ? raw.showStatus : base.showStatus,
		wakeOnMatch: typeof raw.wakeOnMatch === "boolean" ? raw.wakeOnMatch : base.wakeOnMatch,
		maxWatchers: clampInteger(raw.maxWatchers, base.maxWatchers, 1, 200),
		maxRecords: clampInteger(raw.maxRecords, base.maxRecords, 1, 1000),
		maxMatches: clampInteger(raw.maxMatches, base.maxMatches, 1, 5000),
		maxLogLines: clampInteger(raw.maxLogLines, base.maxLogLines, 1, 5000),
		maxLogBytes: clampInteger(raw.maxLogBytes, base.maxLogBytes, 1_024, 8_388_608),
		matchLines: clampInteger(raw.matchLines, base.matchLines, 1, 2000),
		// Never above 1 MiB, the largest line the splitter emits, so the cap is a bound and
		// not a wish; never below a screenful, so a reader's line still matches whole.
		matchChars: clampInteger(raw.matchChars, base.matchChars, 1_024, 262_144),
		pollMs: clampInteger(raw.pollMs, base.pollMs, 100, 60_000),
	};
}

/** Load the effective `watch` config for a working directory. */
export const loadConfig = (cwd: string, load?: ConfigLoader): Promise<WatchConfig> =>
	loadSection(cwd, "watch", DEFAULT_CONFIG, normalizeConfig, load);

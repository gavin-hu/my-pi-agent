/**
 * Shared temp-directory and environment helpers.
 *
 * `withAgentDir` wraps the save/restore pattern for `PI_CODING_AGENT_DIR` so
 * tests cannot leak the variable between runs, and `ALL_EXTENSIONS_ENV` is the
 * environment that loads the whole pack.
 */

import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/**
 * The environment a session needs to load every extension the manifest
 * declares: nothing disabled. A harness that registers every factory applies
 * this, so a surface that silently came back empty cannot pass a doc guard.
 */
export const ALL_EXTENSIONS_ENV: Record<string, string> = {
	[ENV_DISABLED_EXTENSIONS]: "",
};

/** A fresh temp directory under the OS temp root. */
export function tempDir(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * The mode this machine actually gives a file it is asked to write owner-only.
 *
 * A case that asserts a file's mode is asserting what `mode: 0o600` does *here*, and
 * that is the process umask applied to it: `0o600` under a normal umask, something
 * else under a masking one, and one value for every file on a filesystem with no
 * POSIX modes. Probing a control file in the same world means the case can compare the
 * product's file with the environment's own answer — which still fails a write that
 * names no mode, because the control keeps `0o600` — instead of failing as if the
 * product were wrong when the machine is the thing that differs.
 *
 * The directory is chmodded to `0o700` because `mkdtemp`'s own mode is masked by the
 * same umask this is here to survive: under a hostile one the directory would be
 * unusable and the probe would answer an error rather than a mode.
 */
export function modeOfOwnerOnlyWrite(prefix = "pi-mode-probe-"): number {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	try {
		chmodSync(dir, 0o700);
		const probe = join(dir, "probe");
		writeFileSync(probe, "", { mode: 0o600 });
		return statSync(probe).mode & 0o777;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/**
 * A temp directory a suite's tracker removes at teardown: `makeTempTracker().track`
 * plus a prefix, which is the one line every suite that makes a working directory
 * repeats.
 */
/** A temp file at the shared config's own name, holding `contents`; the tracker removes it. */
export function wroteConfig(tracker: { track: (dir: string) => string }, prefix: string, contents: string): string {
	const path = join(scratchDir(tracker, prefix), SHARED_CONFIG_FILE);
	writeFileSync(path, contents);
	return path;
}

export function scratchDir(tracker: { track: (dir: string) => string }, prefix: string): string {
	return tracker.track(tempDir(prefix));
}

/** Point `PI_CODING_AGENT_DIR` at a temp dir, returning a restore callback. */
export function useAgentDir(prefix = "pi-agent-"): { dir: string; restore: () => void } {
	const original = process.env.PI_CODING_AGENT_DIR;
	const dir = tempDir(prefix);
	process.env.PI_CODING_AGENT_DIR = dir;
	return {
		dir,
		restore: () => {
			if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = original;
		},
	};
}

/** Run `fn` with `PI_CODING_AGENT_DIR` pointed at a temp dir, always restoring. */
export async function withAgentDir<T>(fn: (dir: string) => Promise<T> | T, prefix = "pi-agent-"): Promise<T> {
	const { dir, restore } = useAgentDir(prefix);
	try {
		return await fn(dir);
	} finally {
		restore();
	}
}

/**
 * Set environment variables for a block, restoring the previous values after.
 * A `undefined` value deletes the variable. Use this instead of writing to
 * `process.env` in a test; the `test/gates/rules/conventions.ts` scan rejects direct
 * writes.
 */
export function useEnv(vars: Record<string, string | undefined>): { restore: () => void } {
	const saved = new Map<string, string | undefined>();
	for (const [key, value] of Object.entries(vars)) {
		saved.set(key, process.env[key]);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	return {
		restore: () => {
			for (const [key, value] of saved) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		},
	};
}

/** Run `fn` with `vars` applied, always restoring the previous environment. */
export async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
	const { restore } = useEnv(vars);
	try {
		return await fn();
	} finally {
		restore();
	}
}

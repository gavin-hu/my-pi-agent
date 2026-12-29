/**
 * The CodeGraph execution seam.
 *
 * One injectable runner over `pi.exec("codegraph", ...)`: tests replace it with a fake and
 * never spawn the real CLI. Every spawn overlays the local-only environment
 * (`DO_NOT_TRACK=1`, `CODEGRAPH_TELEMETRY=0`) for the synchronous child start and restores
 * the process environment immediately, the same way the git runner overlays its env.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { withProcessEnv } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { findExecutable } from "@gavin-hu/pi-bytefly/lib/host/executable.ts";

export interface CodeResult {
	stdout: string;
	stderr: string;
	code: number;
	killed?: boolean;
	truncated?: boolean;
}

/** The one human-readable failure detail a CodeGraph result carries. */
export function failureDetail(result: CodeResult): string {
	return result.stderr.trim() || result.stdout.trim() || `codegraph exited with code ${result.code}`;
}

export interface RunCodeOptions {
	cwd: string;
	timeoutMs?: number;
	maxBuffer?: number;
	signal?: AbortSignal;
	/** Extra environment for this spawn, overlaid after the telemetry-off defaults. */
	env?: Readonly<Record<string, string>>;
}

export type RunCode = (args: string[], options: RunCodeOptions) => Promise<CodeResult>;

/** Environment every CodeGraph spawn overlays: no telemetry leaves the machine. */
export const CODE_RUNNER_ENV: Readonly<Record<string, string>> = {
	DO_NOT_TRACK: "1",
	CODEGRAPH_TELEMETRY: "0",
};

/** Whether an executable `codegraph` is on the host's PATH, checked without spawning it. */
export function codegraphOnPath(env: NodeJS.ProcessEnv = process.env): boolean {
	return findExecutable("codegraph", { env }) !== undefined;
}

/** Run codegraph through `pi.exec`, overlaying telemetry-off env around the child start. */
export function createCodeRunner(pi: Pick<ExtensionAPI, "exec">): RunCode {
	return async (args, options) => {
		const overlay: Record<string, string> = { ...CODE_RUNNER_ENV, ...(options.env ?? {}) };
		const pending = withProcessEnv(overlay, () =>
			pi.exec("codegraph", args, {
				cwd: options.cwd,
				...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
				...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
				...(options.signal === undefined ? {} : { signal: options.signal }),
			}),
		);
		const result = await pending;
		return {
			stdout: result.stdout,
			stderr: result.stderr,
			code: result.code,
			killed: result.killed,
			...(result.truncated ? { truncated: true } : {}),
		};
	};
}

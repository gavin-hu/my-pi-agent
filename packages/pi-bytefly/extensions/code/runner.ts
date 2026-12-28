/**
 * The CodeGraph execution seam.
 *
 * One injectable runner over `pi.exec("codegraph", ...)`: tests replace it with a fake and
 * never spawn the real CLI. Every spawn overlays the local-only environment
 * (`DO_NOT_TRACK=1`, `CODEGRAPH_TELEMETRY=0`) for the synchronous child start and restores
 * the process environment immediately, the same way the git runner overlays its env.
 */

import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export interface CodeResult {
	stdout: string;
	stderr: string;
	code: number;
	killed?: boolean;
	truncated?: boolean;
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
	const pathValue = env.PATH ?? env.Path ?? "";
	const dirs = pathValue.split(delimiter).filter((dir) => dir !== "");
	const names =
		process.platform === "win32"
			? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
					.split(";")
					.filter((ext) => ext !== "")
					.map((ext) => `codegraph${ext.toLowerCase()}`)
			: ["codegraph"];
	for (const dir of dirs) {
		for (const name of names) {
			const candidate = join(dir, name);
			try {
				if (!statSync(candidate).isFile()) continue;
				accessSync(candidate, constants.X_OK);
				return true;
			} catch {
				// Not an executable here; keep looking.
			}
		}
	}
	return false;
}

/** Run codegraph through `pi.exec`, overlaying telemetry-off env around the child start. */
export function createCodeRunner(pi: Pick<ExtensionAPI, "exec">): RunCode {
	return async (args, options) => {
		const saved: Array<[string, string | undefined]> = [];
		let pending: ReturnType<ExtensionAPI["exec"]>;
		const overlay: Record<string, string> = { ...CODE_RUNNER_ENV, ...(options.env ?? {}) };
		try {
			for (const [key, value] of Object.entries(overlay)) {
				saved.push([key, process.env[key]]);
				process.env[key] = value;
			}
			pending = pi.exec("codegraph", args, {
				cwd: options.cwd,
				...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
				...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
				...(options.signal === undefined ? {} : { signal: options.signal }),
			});
		} finally {
			for (const [key, value] of saved) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		}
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

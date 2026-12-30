/**
 * Resolving a target and launching the OS-native handler.
 *
 * `buildCommand` is pure, so the command each platform runs is asserted without a
 * process; the `@` unwrapping it follows is `lib/path.ts`'s, shared with `/browse`.
 * `openTarget` takes an injectable spawn so a test launches nothing. Opening is
 * best-effort: the caller decides what to do with a failure, which is reported through
 * `onError` rather than thrown, since the launcher reports a start failure and a nonzero
 * exit asynchronously.
 */

import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { launchDetached } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import { normalizeTarget } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import {
	fileOpener,
	hostPlatform,
	type OpenCommand,
	type OpenMode,
} from "@gavin-hu/pi-bytefly/lib/host/platform.ts";

export type { OpenMode };

export type NativeCommand = OpenCommand;

/** Resolve a requested target against `cwd`, raising a readable error when it is absent. */
export function resolveTarget(cwd: string, raw: string, options: { mention?: boolean } = {}): string {
	const target = normalizeTarget(raw, options) || ".";
	const abs = isAbsolute(target) ? target : resolve(cwd, target);
	if (!existsSync(abs)) throw new Error(`Path does not exist: ${abs}`);
	return abs;
}

/** The command that opens or reveals `target` on `platform`: WSL uses wslview, Linux xdg-open. */
export function buildCommand(
	mode: OpenMode,
	target: string,
	platform: NodeJS.Platform = process.platform,
	env: NodeJS.ProcessEnv = process.env,
	wsl?: boolean,
): NativeCommand {
	return fileOpener(mode, target, hostPlatform({ platform, env, ...(wsl === undefined ? {} : { wsl }) }));
}

/** The child surface `openTarget` listens on; an injected launcher may return none. */
export interface LauncherChild {
	on(event: "error", listener: (error: Error) => void): unknown;
	on(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
	on(event: "spawn", listener: () => void): unknown;
}

/** A launcher seam; the default is the shared detached launch, so one body owns it. */
export type SpawnFn = (command: string, args: string[]) => LauncherChild | undefined;

export interface OpenTargetOptions {
	/** Platform to build the command for; defaults to the running one. */
	platform?: NodeJS.Platform;
	/** Environment for the WSL decision; defaults to this process's. */
	env?: NodeJS.ProcessEnv;
	/** Override the WSL decision (tests). */
	wsl?: boolean;
	/** Override the launcher (tests). */
	spawn?: SpawnFn;
	/** Called once when the handler cannot start, or exits non-zero where that is meaningful. */
	onError?: (error: Error) => void;
}

/**
 * Start the native handler for `target`, detached so it outlives the session.
 *
 * Resolves once the OS process has started, and rejects when it cannot start. A handler that exits
 * non-zero after starting is reported through `onError`, because the tool answer has already been
 * returned by then; a start failure rejects so the tool call itself answers with the failure
 * instead of claiming the path opened.
 */
export function openTarget(mode: OpenMode, target: string, options: OpenTargetOptions = {}): Promise<void> {
	const { command, args, exitMeansFailure } = buildCommand(mode, target, options.platform, options.env, options.wsl);
	const launch = options.spawn ?? launchDetached;

	return new Promise<void>((resolve, reject) => {
		let settled = false;
		let reported = false;
		const fail = (error: Error, asRejection: boolean): void => {
			if (asRejection && !settled) {
				settled = true;
				reported = true;
				reject(error);
				return;
			}
			if (reported) return;
			reported = true;
			options.onError?.(error);
		};

		try {
			const child = launch(command, args);
			if (!child) {
				settled = true;
				resolve();
				return;
			}
			child.on("spawn", () => {
				if (settled) return;
				settled = true;
				resolve();
			});
			child.on("error", (error) => fail(toError(error), !settled));
			if (exitMeansFailure) {
				child.on("exit", (code, signal) => {
					const error = signal
						? new Error(`the OS handler was stopped by ${signal}`)
						: code !== 0 && code !== null
							? new Error(`the OS handler exited with status ${code}`)
							: undefined;
					if (error) fail(error, !settled);
				});
			}
		} catch (error) {
			fail(toError(error), true);
		}
	});
}

function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

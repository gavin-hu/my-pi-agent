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
import { dirname, isAbsolute, resolve } from "node:path";
import { launchDetached } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import { normalizeTarget } from "@gavin-hu/pi-bytefly/lib/base/path.ts";

/** Whether to open the target itself or reveal it in the file manager. */
export type OpenMode = "open" | "reveal";

export interface NativeCommand {
	command: string;
	args: string[];
	/**
	 * Whether a non-zero exit means the target was not opened. Windows
	 * `explorer` can exit non-zero after a successful open, so it opts out.
	 */
	exitMeansFailure: boolean;
}

/** Resolve a requested target against `cwd`, raising a readable error when it is absent. */
export function resolveTarget(cwd: string, raw: string, options: { mention?: boolean } = {}): string {
	const target = normalizeTarget(raw, options) || ".";
	const abs = isAbsolute(target) ? target : resolve(cwd, target);
	if (!existsSync(abs)) throw new Error(`Path does not exist: ${abs}`);
	return abs;
}

/** The command that opens or reveals `target` on `platform`. */
export function buildCommand(
	mode: OpenMode,
	target: string,
	platform: NodeJS.Platform = process.platform,
): NativeCommand {
	if (platform === "darwin") {
		return mode === "reveal"
			? { command: "open", args: ["-R", target], exitMeansFailure: true }
			: { command: "open", args: [target], exitMeansFailure: true };
	}
	if (platform === "win32") {
		// `explorer` opens with the default handler without routing the path
		// through cmd, which would expand `%NAME%` inside it.
		return mode === "reveal"
			? { command: "explorer", args: [`/select,${target}`], exitMeansFailure: false }
			: { command: "explorer", args: [target], exitMeansFailure: false };
	}
	// Linux et al. xdg-open has no "select" verb, so reveal opens the parent.
	return {
		command: "xdg-open",
		args: [mode === "reveal" ? dirname(target) : target],
		exitMeansFailure: true,
	};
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
	const { command, args, exitMeansFailure } = buildCommand(mode, target, options.platform);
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

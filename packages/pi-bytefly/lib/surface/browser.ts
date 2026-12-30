/**
 * Opening a page in the default browser, cross-platform — and saying when it did not.
 *
 * Shared by `file-browse` (`/browse`), `board` (`/board`), and `plan` (the browser
 * review and its read-only view). `browserCommand` is pure, so the command each
 * platform runs and the URL it carries are asserted without a process.
 * `openPageInBrowser` answers the two decisions a caller makes — the project's
 * switch, and whether the turn is answered from outside the terminal — and hands a
 * launcher failure back through `onFailure`.
 *
 * Opening is still best-effort: the URL is printed either way. What is not
 * best-effort is the silence. A launcher that cannot start reports an `'error'`
 * event asynchronously, and one that starts and refuses reports a non-zero exit;
 * neither reaches a `try` block, so both are listened for here, once.
 */

import { spawn } from "node:child_process";
import { messageOf } from "../base/errors.ts";
import { isRemoteTurn, type UIContextCarrier } from "../host/interaction.ts";
import { hostPlatform, urlOpener, type OpenCommand } from "../host/platform.ts";
import { detachedSpawnOptions } from "../host/spawn.ts";

/**
 * The command that opens `url` on `platform`.
 *
 * The platform's opener and `$BROWSER` priority live in `host/platform.ts`; Windows hands the URL
 * to `explorer` rather than `cmd /c start` so a URL's `&` cannot split it, and WSL gets `wslview`
 * because `xdg-open` there usually exists and opens nothing.
 */
export function browserCommand(
	url: string,
	platform: NodeJS.Platform = process.platform,
	env: NodeJS.ProcessEnv = process.env,
	wsl?: boolean,
): OpenCommand {
	return urlOpener(url, hostPlatform({ platform, env, ...(wsl === undefined ? {} : { wsl }) }), env);
}

/** What a launched child reports: a start failure, or how it ended. */
export interface LauncherChild {
	on(event: "error", listener: (error: Error) => void): unknown;
	on(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
	on(event: "spawn", listener: () => void): unknown;
}

/** A launcher seam; the default spawns the command detached so the tab outlives the session. */
export type Launch = (command: string, args: string[]) => LauncherChild | undefined;

/** The URL a launch was asked to open: every command this module builds carries it last. */
export function urlLauncher(sink: (url: string) => void): Launch {
	return (_command, args) => {
		sink(args.at(-1) ?? "");
		return undefined;
	};
}

/** What the policy decided, before any launcher failure is known. */
type OpenOutcome = "opened" | "skipped-remote" | "skipped-off";

/** The decision a page makes, and where its launcher comes from. */
interface OpenPageOptions {
	/** The project's `serve.autoOpen`: whether a page opens a tab at all. */
	autoOpen: boolean;
	/** Whether this turn is answered from outside the terminal (`isRemoteTurn`). */
	remote: boolean;
	/** The launcher; a test hands one in so nothing is started. */
	launch?: Launch;
	platform?: NodeJS.Platform;
	env?: NodeJS.ProcessEnv;
	/** Override the WSL decision (tests); otherwise derived from the platform and env. */
	wsl?: boolean;
	/** Called at most once, with the launcher's own words, when no tab opened. */
	onFailure?: (reason: string) => void;
}

/**
 * Spawn an OS handler detached, so the application outlives the session: a tab for a
 * page here, an application for a file in `file-open`. The handler's output belongs to
 * the browser or the launcher, never to the transcript, so it is discarded.
 */
export function launchDetached(command: string, args: string[]): LauncherChild {
	const child = spawn(command, args, detachedSpawnOptions());
	child.unref();
	return child;
}

/**
 * Open `url` in the browser, or say why the page is showing a URL instead.
 *
 * A remote turn is skipped before the switch is read: a WeChat or SSH session has no
 * browser in front of the person, so a tab there is one nobody sees. The returned
 * outcome is the policy's answer; a launcher that fails afterwards arrives through
 * `onFailure`, which is why the return value is not the last word.
 */
export function openPageInBrowser(url: string, options: OpenPageOptions): OpenOutcome {
	if (options.remote) return "skipped-remote";
	if (!options.autoOpen) return "skipped-off";
	const launch = options.launch ?? launchDetached;
	// A start failure and a non-zero exit both arrive asynchronously, and both can fire
	// for one launch: the first one is the report.
	let reported = false;
	const report = (reason: string): void => {
		if (reported) return;
		reported = true;
		options.onFailure?.(reason);
	};
	try {
		const { command, args, exitMeansFailure } = browserCommand(url, options.platform, options.env, options.wsl);
		const child = launch(command, args);
		child?.on("error", (error) => report(messageOf(error)));
		child?.on("exit", (code) => {
			if (exitMeansFailure && code !== null && code !== 0) report(`${command} exited with code ${code}`);
		});
	} catch (error) {
		report(messageOf(error));
	}
	return "opened";
}

/** What a page tells `openPageFor`: what to call itself, and where its launcher comes from. */
interface OpenPageForOptions {
	/** The word the notices begin with — the page's own name, so two openers read apart. */
	label: string;
	/** The project's `serve.autoOpen`: whether a page opens a tab at all. */
	autoOpen: boolean;
	/** The launcher; a test hands one in so nothing is started. */
	launch?: Launch;
	/** A caller's own opener: it receives the URL, and nothing spawns. */
	open?: (url: string) => void;
}

/** The notice channel, narrowed to the one verb a page opener needs. */
function notifyOf(ctx: UIContextCarrier): (text: string, level: "warning" | "info") => void {
	const ui = ctx.ui as { notify?: (text: string, level?: string) => void } | undefined;
	return (text, level) => ui?.notify?.(text, level);
}

/**
 * Open a page for the person who asked for it, and say the one thing the printed URL
 * cannot: that no tab came, and why.
 *
 * This is the whole of what three pages were spelling out — the launcher seam, the
 * turn's locality, and two notices — so that the wording stays one wording. A caller
 * that rewrites its address first (a view in a query) rewrites it before it asks.
 */
export function openPageFor(ctx: UIContextCarrier, url: string, options: OpenPageForOptions): OpenOutcome {
	const { label } = options;
	const notify = notifyOf(ctx);
	const launch = options.open === undefined ? options.launch : urlLauncher(options.open);
	const outcome = openPageInBrowser(url, {
		autoOpen: options.autoOpen,
		remote: isRemoteTurn(ctx),
		...(launch === undefined ? {} : { launch }),
		onFailure: (reason) => notify(`${label}: could not open the browser (${reason}) — open ${url}`, "warning"),
	});
	if (outcome === "skipped-remote") notify(`${label}: the browser needs the local machine — open ${url}`, "info");
	return outcome;
}

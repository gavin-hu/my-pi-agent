/**
 * The one-time first-run notice: an install that has neither bytefly's header
 * (`quietStartup: true`) nor a bytefly theme is told where those two rows live.
 *
 * Shown once per agent directory, in interactive sessions only, and never
 * written into the settings files: the notice names the door (`/bytefly
 * settings`, then `/reload`) rather than taking it. A read-only agent directory
 * leaves the marker absent, so the worst case is one notice per session rather
 * than an error.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { writeJsonFile } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { type NoticeMessage, noticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";

/** The file name under `<agent-dir>/bytefly/`. */
export const WELCOME_FILE = "welcome.json";

/** Where the marker lives for an agent directory. */
export function welcomeMarkerPath(agentDir: string): string {
	return join(agentDir, "bytefly", WELCOME_FILE);
}

/** The app settings facts the decision reads. */
export interface WelcomeSettings {
	readonly quietStartup?: unknown;
	readonly theme?: unknown;
}

/** Whether a bytefly theme is selected: the pack's themes all share the prefix. */
function byteflyTheme(theme: unknown): boolean {
	return typeof theme === "string" && theme.startsWith("bytefly-");
}

/**
 * Whether the first-run notice is owed: neither the bytefly header nor a
 * bytefly theme is on. Either one alone says the reader already found the look,
 * so they are not asked again.
 */
export function welcomeWanted(settings: WelcomeSettings): boolean {
	return settings.quietStartup !== true && !byteflyTheme(settings.theme);
}

/** The notice: one sentence naming the two rows and the reload. */
export function welcomeNotice(): NoticeMessage {
	return noticeMessage({
		content:
			"bytefly: turn on Startup screen and pick a Theme in `/bytefly settings`, then `/reload`, for the header and palette in the screenshots.",
		details: { source: "bytefly", title: "Welcome to bytefly", severity: "info" },
	});
}

/** Host seams for the first-run notice. */
export interface WelcomeDeps {
	/** Agent directory holding the marker; defaults to Pi's agent directory. */
	readonly agentDir?: string;
}

/**
 * Register the one-time welcome. Interactive sessions only, so a headless run
 * posts nothing; the marker is written before the message, so a write that
 * fails repeats the notice rather than the error.
 */
export function registerWelcome(pi: ExtensionAPI, deps: WelcomeDeps = {}): void {
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		const agentDir = deps.agentDir ?? getAgentDir();
		const marker = welcomeMarkerPath(agentDir);
		if (existsSync(marker)) return;
		const settings: WelcomeSettings = pi.getSettings?.() ?? {};
		if (!welcomeWanted(settings)) return;
		try {
			writeJsonFile(marker, { seen: true });
		} catch {
			// A read-only agent dir repeats the notice next session; nothing breaks.
		}
		pi.sendMessage(welcomeNotice());
	});
}

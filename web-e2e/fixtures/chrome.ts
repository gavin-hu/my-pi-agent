/**
 * The browser e2e package's Chrome lifecycle: find the machine's Chrome and launch it once per file.
 */

import { existsSync } from "node:fs";
import { type Browser, chromium } from "@playwright/test";

/** Where Chrome usually lives, plus the `PI_CHROME` override. */
const CHROME_CANDIDATES = [
	process.env.PI_CHROME,
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
	"/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
	"/usr/bin/google-chrome",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
	"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
].filter((path): path is string => Boolean(path));

/** The Chrome (or Chromium) binary this machine has, or nothing when it has none. */
export function findChrome(): string | undefined {
	for (const candidate of CHROME_CANDIDATES) if (existsSync(candidate)) return candidate;
	return undefined;
}

/** Launch the machine's headless Chrome; a caller skips its suite when {@link findChrome} is undefined. */
export async function launchChrome(executablePath: string): Promise<Browser> {
	return chromium.launch({ executablePath, headless: true });
}

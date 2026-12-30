/**
 * Opening a page: which command each platform builds, and the decisions and failure reports around
 * a launch. No process is started — the launch seam records and answers from an EventEmitter.
 */

import { EventEmitter } from "node:events";
import { describe, expect, test } from "bun:test";
import { browserCommand, openPageInBrowser, type LauncherChild } from "./browser.ts";

function fakeChild(): { node: EventEmitter; child: LauncherChild } {
	const node = new EventEmitter();
	return { node, child: node as unknown as LauncherChild };
}

describe("browserCommand", () => {
	test("picks each platform's opener and gives $BROWSER priority", () => {
		expect(browserCommand("https://example.test", "darwin", {})).toEqual({
			command: "open",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
		expect(browserCommand("https://example.test", "win32", {})).toEqual({
			command: "explorer",
			args: ["https://example.test"],
			exitMeansFailure: false,
		});
		expect(browserCommand("https://example.test", "linux", {}, false)).toEqual({
			command: "xdg-open",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
		expect(browserCommand("https://example.test", "linux", { BROWSER: "firefox --private-window" })).toEqual({
			command: "firefox",
			args: ["--private-window", "https://example.test"],
			exitMeansFailure: true,
		});
	});

	test("uses wslview on WSL", () => {
		expect(browserCommand("https://example.test", "linux", { WSL_DISTRO_NAME: "Ubuntu" }, true)).toEqual({
			command: "wslview",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
	});
});

describe("openPageInBrowser", () => {
	test("skips a remote turn and a switched-off page without launching", () => {
		let launched = false;
		const launch = () => {
			launched = true;
			return undefined;
		};
		expect(openPageInBrowser("https://example.test", { autoOpen: true, remote: true, launch })).toBe("skipped-remote");
		expect(openPageInBrowser("https://example.test", { autoOpen: false, remote: false, launch })).toBe("skipped-off");
		expect(launched).toBe(false);
	});

	test("reports a launcher error or a failing opener once, and ignores explorer's exit", () => {
		const errors: string[] = [];
		const failing = fakeChild();
		openPageInBrowser("https://example.test", {
			autoOpen: true,
			remote: false,
			platform: "linux",
			wsl: false,
			launch: () => failing.child,
			onFailure: (reason) => errors.push(reason),
		});
		failing.node.emit("error", new Error("no opener"));
		failing.node.emit("error", new Error("again"));
		expect(errors).toEqual(["no opener"]);

		const exits: string[] = [];
		const explorer = fakeChild();
		openPageInBrowser("https://example.test", {
			autoOpen: true,
			remote: false,
			platform: "win32",
			wsl: false,
			launch: () => explorer.child,
			onFailure: (reason) => exits.push(reason),
		});
		explorer.node.emit("exit", 1, null);
		expect(exits).toEqual([]);

		const linuxExit: string[] = [];
		const xdg = fakeChild();
		openPageInBrowser("https://example.test", {
			autoOpen: true,
			remote: false,
			platform: "linux",
			wsl: false,
			launch: () => xdg.child,
			onFailure: (reason) => linuxExit.push(reason),
		});
		xdg.node.emit("exit", 3, null);
		expect(linuxExit).toEqual(["xdg-open exited with code 3"]);
	});

	test("records the command and arguments handed to the launcher", () => {
		const launched: Array<{ command: string; args: string[] }> = [];
		openPageInBrowser("https://example.test", {
			autoOpen: true,
			remote: false,
			platform: "darwin",
			wsl: false,
			launch: (command, args) => {
				launched.push({ command, args });
				return fakeChild().child;
			},
		});
		expect(launched).toEqual([{ command: "open", args: ["https://example.test"] }]);
	});
});

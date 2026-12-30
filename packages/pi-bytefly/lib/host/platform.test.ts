/**
 * The host platform facts: every answer comes from its parameters, so the suite covers all three
 * hosts and WSL from one machine.
 */

import { describe, expect, test } from "bun:test";
import {
	fileModesEnforced,
	fileOpener,
	hostPlatform,
	isWsl,
	pathFold,
	preferredShell,
	spawnShell,
	startTokenCommands,
	systemRoots,
	tempCandidates,
	urlOpener,
	windowsPowerShell,
} from "./platform.ts";

const wslProc = () => "Linux version 6.6.0-microsoft-standard-WSL2";

describe("hostPlatform", () => {
	test("answers WSL from the environment markers without reading /proc/version", () => {
		const markers = [{ WSL_DISTRO_NAME: "Ubuntu" }, { WSL_INTEROP: "/run/WSL/1_interop" }];
		for (const env of markers) {
			let read = false;
			const facts = hostPlatform({
				platform: "linux",
				env,
				procVersion: () => {
					read = true;
					return undefined;
				},
			});
			expect(facts).toEqual({ platform: "linux", wsl: true });
			expect(read).toBe(false);
		}
	});

	test("reads /proc/version when the markers are absent, and only on Linux", () => {
		expect(isWsl({}, "linux", wslProc)).toBe(true);
		expect(isWsl({}, "linux", () => "Linux version 6.8.0-generic")).toBe(false);
		expect(isWsl({}, "linux", () => undefined)).toBe(false);
		expect(isWsl({}, "darwin", wslProc)).toBe(false);
		expect(isWsl({}, "win32", wslProc)).toBe(false);
	});

	test("keeps an injected wsl answer without consulting env or /proc", () => {
		expect(hostPlatform({ platform: "linux", env: {}, wsl: false, procVersion: wslProc }).wsl).toBe(false);
		expect(hostPlatform({ platform: "linux", env: {}, wsl: true }).wsl).toBe(true);
	});
});

describe("platform path and shell facts", () => {
	test("folds case only on Windows", () => {
		expect(pathFold("win32")("C:\\Users\\A")).toBe("c:\\users\\a");
		expect(pathFold("linux")("/Home/A")).toBe("/Home/A");
		expect(pathFold("darwin")("/Users/A")).toBe("/Users/A");
	});

	test("names system roots per platform", () => {
		expect(systemRoots("win32")).toEqual(["C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)"]);
		expect(systemRoots("linux")).toContain("/etc");
		expect(systemRoots("darwin")).toContain("/System");
	});

	test("adds POSIX /tmp to the temp candidates off Windows", () => {
		expect(tempCandidates("linux", "/var/tmp")).toEqual(["/var/tmp", "/tmp"]);
		expect(tempCandidates("linux", "/tmp")).toEqual(["/tmp"]);
		expect(tempCandidates("win32", "C:\\Temp")).toEqual(["C:\\Temp"]);
	});

	test("names the shell a job spawns in, and the preferred explain shell", () => {
		expect(spawnShell("win32")).toBe("cmd");
		expect(spawnShell("linux")).toBe("posix");
		expect(spawnShell("darwin")).toBe("posix");
		expect(preferredShell("win32")).toBe("powershell");
		expect(preferredShell("linux")).toBe("posix");
	});

	test("enforces owner-only file modes only where the platform has mode bits", () => {
		expect(fileModesEnforced("win32")).toBe(false);
		expect(fileModesEnforced("linux")).toBe(true);
		expect(fileModesEnforced("darwin")).toBe(true);
	});
});

describe("startTokenCommands", () => {
	test("asks ps on POSIX", () => {
		expect(startTokenCommands(4242, "linux")).toEqual([
			{ file: "ps", args: ["-p", "4242", "-o", "lstart="] },
		]);
		expect(startTokenCommands(4242, "darwin")).toEqual([
			{ file: "ps", args: ["-p", "4242", "-o", "lstart="] },
		]);
	});

	test("asks Windows PowerShell, then pwsh, with the pid in the script", () => {
		const commands = startTokenCommands(4242, "win32");
		expect(commands.map((command) => command.file)).toEqual(["powershell.exe", "pwsh"]);
		for (const command of commands) {
			expect(command.args).toContain("-NoProfile");
			expect(command.args.at(-1)).toContain("Get-Process -Id 4242");
			expect(command.args.at(-1)).toContain("StartTime");
		}
	});
});

describe("windowsPowerShell", () => {
	test("prefers powershell on PATH, falls back to pwsh, then the bare name", () => {
		const find = (found: string[]) => (name: string) => found.find((entry) => entry.startsWith(name));
		expect(windowsPowerShell({}, find(["powershell", "pwsh"]))).toBe("powershell");
		expect(windowsPowerShell({}, find(["pwsh"]))).toBe("pwsh");
		expect(windowsPowerShell({}, () => undefined)).toBe("powershell.exe");
	});
});

describe("urlOpener", () => {
	test("honours $BROWSER everywhere, before the platform's own opener", () => {
		expect(urlOpener("https://example.test", { platform: "win32", wsl: false }, { BROWSER: "firefox --new-tab" })).toEqual({
			command: "firefox",
			args: ["--new-tab", "https://example.test"],
			exitMeansFailure: true,
		});
	});

	test("picks the platform's opener, and explorer's exit is not a failure", () => {
		expect(urlOpener("https://example.test", { platform: "darwin", wsl: false }, {})).toEqual({
			command: "open",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
		expect(urlOpener("https://example.test", { platform: "win32", wsl: false }, {})).toEqual({
			command: "explorer",
			args: ["https://example.test"],
			exitMeansFailure: false,
		});
		expect(urlOpener("https://example.test", { platform: "linux", wsl: false }, {})).toEqual({
			command: "xdg-open",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
	});

	test("uses wslview on WSL, where xdg-open usually opens nothing", () => {
		expect(urlOpener("https://example.test", { platform: "linux", wsl: true }, {})).toEqual({
			command: "wslview",
			args: ["https://example.test"],
			exitMeansFailure: true,
		});
	});
});

describe("fileOpener", () => {
	test("opens and reveals per platform", () => {
		expect(fileOpener("open", "/tmp/a.txt", { platform: "darwin", wsl: false })).toEqual({
			command: "open",
			args: ["/tmp/a.txt"],
			exitMeansFailure: true,
		});
		expect(fileOpener("reveal", "/tmp/a.txt", { platform: "darwin", wsl: false })).toEqual({
			command: "open",
			args: ["-R", "/tmp/a.txt"],
			exitMeansFailure: true,
		});
		expect(fileOpener("open", "C:\\tmp\\a.txt", { platform: "win32", wsl: false })).toEqual({
			command: "explorer",
			args: ["C:\\tmp\\a.txt"],
			exitMeansFailure: false,
		});
		expect(fileOpener("reveal", "C:\\tmp\\a.txt", { platform: "win32", wsl: false })).toEqual({
			command: "explorer",
			args: ["/select,C:\\tmp\\a.txt"],
			exitMeansFailure: false,
		});
		expect(fileOpener("open", "/tmp/a.txt", { platform: "linux", wsl: false })).toEqual({
			command: "xdg-open",
			args: ["/tmp/a.txt"],
			exitMeansFailure: true,
		});
		expect(fileOpener("reveal", "/tmp/dir/a.txt", { platform: "linux", wsl: false })).toEqual({
			command: "xdg-open",
			args: ["/tmp/dir"],
			exitMeansFailure: true,
		});
	});

	test("uses wslview on WSL and reveals the parent there too", () => {
		expect(fileOpener("open", "/mnt/c/a.txt", { platform: "linux", wsl: true })).toEqual({
			command: "wslview",
			args: ["/mnt/c/a.txt"],
			exitMeansFailure: true,
		});
		expect(fileOpener("reveal", "/mnt/c/dir/a.txt", { platform: "linux", wsl: true })).toEqual({
			command: "wslview",
			args: ["/mnt/c/dir"],
			exitMeansFailure: true,
		});
	});
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { findExecutable, pathDirs, windowsPowerShell } from "./executable.ts";

describe("pathDirs", () => {
	test("reads PATH or Windows' Path and drops empty entries", () => {
		expect(pathDirs({ PATH: ["/a", "", "/b"].join(delimiter) })).toEqual(["/a", "/b"]);
		expect(pathDirs({ Path: "/opt/bin" })).toEqual(["/opt/bin"]);
		expect(pathDirs({})).toEqual([]);
	});

	test("prefers powershell on PATH, falls back to pwsh, then the bare name", () => {
		const find = (found: string[]) => (name: string) => found.find((entry) => entry.startsWith(name));
		expect(windowsPowerShell({}, find(["powershell", "pwsh"]))).toBe("powershell");
		expect(windowsPowerShell({}, find(["pwsh"]))).toBe("pwsh");
		expect(windowsPowerShell({}, () => undefined)).toBe("powershell.exe");
	});
});

describe("findExecutable", () => {
	let dir = "";
	let bin = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-executable-"));
		bin = join(dir, "bin");
		mkdirSync(bin);
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("returns the first executable file on PATH and skips a non-executable one", () => {
		const file = join(bin, process.platform === "win32" ? "tool.exe" : "tool");
		writeFileSync(file, "");
		if (process.platform !== "win32") chmodSync(file, 0o755);
		expect(findExecutable("tool", { env: { PATH: bin } })).toBe(file);
		if (process.platform !== "win32") {
			chmodSync(file, 0o644);
			expect(findExecutable("tool", { env: { PATH: bin } })).toBeUndefined();
		}
		expect(findExecutable("tool", { env: { PATH: join(dir, "empty") } })).toBeUndefined();
	});

	test("finds a program through Windows' Path spelling", () => {
		const file = join(bin, "tool.exe");
		writeFileSync(file, "");
		if (process.platform !== "win32") chmodSync(file, 0o755);
		expect(
			findExecutable("tool", { env: { Path: bin }, path: undefined, platform: "win32", names: ["tool.exe"] }),
		).toBe(file);
	});

	test("uses the caller's PATH directories, candidate names and platform", () => {
		const file = join(bin, "tool.exe");
		writeFileSync(file, "");
		if (process.platform !== "win32") chmodSync(file, 0o755);
		expect(findExecutable("tool", { path: [bin], platform: "win32", names: ["tool.exe"], env: {} })).toBe(file);
		expect(findExecutable("tool", { path: [bin], platform: "linux", names: ["tool"], env: {} })).toBeUndefined();
	});

	test("splits PATH with the injected platform's delimiter", () => {
		const file = join(bin, "tool.exe");
		writeFileSync(file, "");
		if (process.platform !== "win32") chmodSync(file, 0o755);
		expect(
			findExecutable("tool", {
				env: { PATH: `${join(dir, "missing")};${bin}` },
				platform: "win32",
				names: ["tool.exe"],
			}),
		).toBe(file);
	});
});

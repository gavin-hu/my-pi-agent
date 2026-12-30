import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import { buildCommand, openTarget, resolveTarget, type LauncherChild } from "./open.ts";

function child(): { node: EventEmitter; spawn: LauncherChild } {
	const node = new EventEmitter();
	return { node, spawn: node as unknown as LauncherChild };
}

describe("resolveTarget", () => {
	test("unwraps a mention for a command but keeps a literal leading @ for a tool path", () => {
		expect(resolveTarget(process.cwd(), "@README.md")).toBe(resolve(process.cwd(), "README.md"));
		expect(() => resolveTarget(process.cwd(), "@README.md", { mention: false })).toThrow("Path does not exist");
	});
});

describe("buildCommand", () => {
	test("builds the open and reveal command per platform", () => {
		expect(buildCommand("open", "/tmp/a.txt", "darwin")).toEqual({
			command: "open",
			args: ["/tmp/a.txt"],
			exitMeansFailure: true,
		});
		expect(buildCommand("reveal", "/tmp/a.txt", "darwin")).toEqual({
			command: "open",
			args: ["-R", "/tmp/a.txt"],
			exitMeansFailure: true,
		});
		expect(buildCommand("open", "C:\\tmp\\a.txt", "win32")).toEqual({
			command: "explorer",
			args: ["C:\\tmp\\a.txt"],
			exitMeansFailure: false,
		});
		expect(buildCommand("reveal", "C:\\tmp\\a.txt", "win32")).toEqual({
			command: "explorer",
			args: ["/select,C:\\tmp\\a.txt"],
			exitMeansFailure: false,
		});
		expect(buildCommand("reveal", "/tmp/dir/a.txt", "linux", {}, false)).toEqual({
			command: "xdg-open",
			args: ["/tmp/dir"],
			exitMeansFailure: true,
		});
	});

	test("uses wslview on WSL instead of the Linux xdg-open", () => {
		expect(buildCommand("open", "/mnt/c/a.txt", "linux", { WSL_DISTRO_NAME: "Ubuntu" }, true)).toEqual({
			command: "wslview",
			args: ["/mnt/c/a.txt"],
			exitMeansFailure: true,
		});
		expect(buildCommand("reveal", "/mnt/c/dir/a.txt", "linux", { WSL_DISTRO_NAME: "Ubuntu" }, true)).toEqual({
			command: "wslview",
			args: ["/mnt/c/dir"],
			exitMeansFailure: true,
		});
	});
});

describe("openTarget", () => {
	test("resolves once the OS handler has spawned", async () => {
		const { node, spawn } = child();
		const errors: Error[] = [];
		const launch = openTarget("open", "/tmp/file.txt", {
			platform: "darwin",
			spawn: () => spawn,
			onError: (error) => errors.push(error),
		});
		node.emit("spawn");
		await launch;
		expect(errors).toEqual([]);
	});

	test("rejects when the launcher cannot start, without reporting a second notice", async () => {
		const { node, spawn } = child();
		const errors: Error[] = [];
		const launch = openTarget("open", "/tmp/file.txt", {
			platform: "darwin",
			spawn: () => spawn,
			onError: (error) => errors.push(error),
		});
		node.emit("error", new Error("missing handler"));
		await expect(launch).rejects.toThrow("missing handler");
		expect(errors).toEqual([]);
	});

	test("rejects a synchronous launcher failure", async () => {
		const launch = openTarget("open", "/tmp/file.txt", {
			platform: "darwin",
			spawn: () => {
				throw new Error("spawn failed");
			},
		});
		await expect(launch).rejects.toThrow("spawn failed");
	});

	test("reports a non-zero exit after the handler started", async () => {
		const { node, spawn } = child();
		const errors: Error[] = [];
		const launch = openTarget("open", "/tmp/file.txt", {
			platform: "darwin",
			spawn: () => spawn,
			onError: (error) => errors.push(error),
		});
		node.emit("spawn");
		await launch;
		node.emit("exit", 1, null);
		expect(errors.map((error) => error.message)).toEqual(["the OS handler exited with status 1"]);
	});
});

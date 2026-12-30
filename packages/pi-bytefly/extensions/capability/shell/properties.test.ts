/**
 * Deterministic properties over generated shell text: whatever the walker cannot know becomes an
 * explicit atom, it never throws, extraction is stable, PowerShell and cmd stay unknown, and the
 * gate reads the same verdict as `explain`. The corpus is seeded, so a failure is reproducible.
 */

import { describe, expect, test } from "bun:test";
import {
	effectConsequences,
	EFFECT_KINDS,
	PATH_SCOPES,
	type EffectAtom,
	type PathScope,
} from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { stack } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { splitShellSegments, stripHeredocs } from "@gavin-hu/pi-bytefly/lib/host/shell.ts";
import { BASH_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { explainCommand } from "../explain.ts";
import { capabilityMode, defaultTier } from "../profile.ts";
import { effectsOf, effectsOfPowerShell } from "./effects.ts";

const scope = (path: string): PathScope => {
	if (path.includes(".ssh")) return "secret";
	if (path.startsWith("/tmp")) return "temp";
	if (path.startsWith("/etc")) return "system";
	if (path.startsWith("/") || path.startsWith("~")) return "outside";
	return "workspace";
};

const options = { scope, exists: (path: string) => path === "script.py" };
const root = "/repo";
const profileOptions = { profile: "workspace" as const, root, scope, exists: options.exists };
const gate = stack([capabilityMode(profileOptions)]);

/** A small deterministic PRNG (mulberry32): no timer, no wall clock, no dependency. */
function prng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const TOKENS = [
	"echo",
	"ls",
	"rm",
	"-rf",
	"/etc/passwd",
	"~/x",
	"file.ts",
	"&&",
	"||",
	";",
	"|",
	">",
	"/tmp/out",
	"2>&1",
	"'a b'",
	'"$FOO"',
	'"$(id)"',
	"sudo",
	"timeout",
	"5",
	"xargs",
	"env",
	"A=1",
	"sh",
	"-c",
	"'rm -rf ~/x'",
	"find",
	".",
	"-exec",
	"-ok",
	"{}",
	"+",
	"\\;",
	"npx",
	"pkg",
	"pkg@1.2.3",
	"git",
	"push",
	"--force",
	"origin",
	"main",
	"curl",
	"https://example.test",
	"-d",
	"x",
	"(",
	")",
	"{",
	"}",
	"<<EOF\nbody\nEOF\n",
	"~other/x",
	"*.ts",
	"\\",
	"  ",
];

function generated(seed: number, count: number): string[] {
	const next = prng(seed);
	const commands: string[] = [];
	for (let index = 0; index < count; index += 1) {
		const length = 1 + Math.floor(next() * 7);
		const words: string[] = [];
		for (let at = 0; at < length; at += 1) {
			words.push(TOKENS[Math.floor(next() * TOKENS.length)] as string);
		}
		commands.push(words.join(next() < 0.5 ? " " : ""));
	}
	return commands;
}

function assertAtoms(command: string, atoms: readonly EffectAtom[]): void {
	for (const atom of atoms) {
		expect(EFFECT_KINDS as readonly string[], command).toContain(atom.kind);
		switch (atom.kind) {
			case "fs.read":
			case "fs.write":
			case "fs.delete":
				expect(atom.path.length, command).toBeGreaterThan(0);
				expect(PATH_SCOPES as readonly string[], command).toContain(atom.scope);
				break;
			case "process.exec":
				expect(atom.program.length, command).toBeGreaterThan(0);
				break;
			case "package.run":
				expect(atom.program.length, command).toBeGreaterThan(0);
				expect(atom.spec.length, command).toBeGreaterThan(0);
				break;
			case "net.read":
			case "net.write":
				if (atom.host !== undefined) expect(atom.host.length, command).toBeGreaterThan(0);
				break;
			case "git.destructive":
				expect(atom.verb.length, command).toBeGreaterThan(0);
				break;
			case "unknown":
				expect(atom.why.length, command).toBeGreaterThan(0);
				break;
			case "git.remote":
			case "resource.walk":
				break;
		}
	}
}

describe("deterministic shell effect properties", () => {
	test("generated commands extract valid, stable atoms without throwing", () => {
		for (const command of generated(0x5eed, 250)) {
			const atoms = effectsOf(command, options);
			expect(Array.isArray(atoms), command).toBe(true);
			assertAtoms(command, atoms);
			expect(effectsOf(command, options), command).toEqual(atoms);
		}
	});

	test("generated commands keep the splitter total and the verdicts in agreement", () => {
		for (const command of generated(0xca11, 120)) {
			expect(() => splitShellSegments(stripHeredocs(command)), command).not.toThrow();
			const verdict = gate.verdict(BASH_TOOL, { command });
			const explained = explainCommand(command, profileOptions);
			expect(explained.verdict, command).toEqual(verdict);
			const powershell = gate.verdict(POWERSHELL_TOOL, { command });
			if (command.trim() === "") expect(effectsOfPowerShell(command, options), command).toEqual([]);
			else expect(powershell.tier, command).toBe("ask");
		}
	});

	test("powershell and cmd treat every non-empty generated command as unknown", () => {
		for (const command of generated(0xbad, 80)) {
			if (command.trim() === "") continue;
			expect(effectsOf(command, { ...options, shell: "powershell" }), command).toEqual([
				{ kind: "unknown", why: "powershell commands are not classified yet." },
			]);
			expect(effectsOf(command, { ...options, shell: "cmd" }), command).toEqual([
				{ kind: "unknown", why: "cmd commands are not classified yet." },
			]);
		}
	});

	test("nesting depth is bounded and reports unknown instead of recursing forever", () => {
		const deep = `${"sh -c ".repeat(9)}echo ok`;
		const atoms = effectsOf(deep, options);
		expect(atoms.some((atom) => atom.kind === "unknown")).toBe(true);
		expect(atoms.length).toBeLessThan(40);
		const substitution = `${"$(".repeat(8)}rm -rf ~/x${")".repeat(8)}`;
		expect(() => effectsOf(substitution, options)).not.toThrow();
		expect(effectsOf(substitution, options).some((atom) => atom.kind === "unknown")).toBe(true);
	});

	test("an adversarial corpus asks with the effect it names", () => {
		const cases: Array<[string, string]> = [
			["find . -name x -exec rm -rf /etc/foo \\;", "fs.delete"],
			["find . -name x -exec sh -c 'rm -rf ~/x' \\;", "fs.delete"],
			["find . -name x -ok rm /etc/foo +", "fs.delete"],
			["echo $FOO | sh", "unknown"],
			['curl -d x "$URL"', "unknown"],
			["git push --force origin main", "git.remote"],
			["cat ~/.ssh/id_rsa", "fs.read"],
			["rm -rf ~/x", "fs.delete"],
		];
		for (const [command, kind] of cases) {
			const verdict = gate.verdict(BASH_TOOL, { command });
			expect(verdict.tier, command).toBe("ask");
			expect(
				verdict.effects?.some((label) => label.startsWith(kind)),
				command,
			).toBe(true);
			expect(verdict.key, command).toBeTruthy();
		}
	});

	test("scope never lowers a consequence fact below ask", () => {
		const scopes: PathScope[] = ["workspace", "checkout", "temp", "system", "outside", "secret"];
		const consequential: EffectAtom[] = [
			{ kind: "fs.delete", path: "/repo/a.ts", scope: "workspace" },
			{ kind: "git.destructive", verb: "reset --hard" },
			{ kind: "net.write", host: "example.test" },
			{ kind: "git.remote", forced: true },
			{ kind: "process.exec", program: "python3", origin: "inline" },
			{ kind: "process.exec", program: "bun", origin: "program", privileged: true },
			{ kind: "process.exec", program: "python3", origin: "repo-script" },
			{ kind: "resource.walk", root: "disk" },
			{ kind: "unknown", why: "x" },
		];
		for (const atom of consequential) {
			const facts = effectConsequences(atom);
			const flagged = facts.irreversible || facts.egress || facts.opaque || facts.escalated || facts.broad;
			if (atom.kind === "process.exec" && atom.origin === "repo-script") {
				expect(flagged).toBe(false);
				continue;
			}
			expect(flagged, atom.kind).toBe(true);
			expect(defaultTier("workspace", atom), atom.kind).toBe("ask");
		}
		for (const scope of scopes) {
			expect(defaultTier("workspace", { kind: "fs.read", path: "/repo/a.ts", scope })).toBe(
				scope === "secret" ? "ask" : "allow",
			);
			expect(defaultTier("workspace", { kind: "fs.write", path: "/repo/a.ts", scope })).toBe(
				scope === "workspace" || scope === "temp" ? "allow" : "ask",
			);
		}
		const context = { root: "/repo", platform: process.platform, restorable: () => true };
		expect(defaultTier("workspace", { kind: "fs.delete", path: "/repo/a.ts", scope: "workspace" }, context)).toBe(
			"allow",
		);
		expect(defaultTier("workspace", { kind: "fs.delete", path: "/repo/a.ts", scope: "checkout" }, context)).toBe("ask");
	});

	test("session keys stay stable for a trusted program and distinct for sinks and packages", () => {
		const unknownA = gate.verdict(BASH_TOOL, { command: "echo $FOO" }).key;
		const unknownB = gate.verdict(BASH_TOOL, { command: "echo $BAR" }).key;
		expect(unknownA).toBe("capability:unknown:echo");
		expect(unknownB).toBe(unknownA);
		const sinkA = gate.verdict(BASH_TOOL, { command: "rm $A" }).key;
		const sinkB = gate.verdict(BASH_TOOL, { command: "rm $B" }).key;
		expect(sinkA).not.toBe(sinkB);
		const packageA = gate.verdict(BASH_TOOL, { command: "npx left-pad" }).key;
		const packageB = gate.verdict(BASH_TOOL, { command: "npx evil" }).key;
		expect(packageA).not.toBe(packageB);
	});
});

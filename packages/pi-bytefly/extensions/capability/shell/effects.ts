/**
 * What a shell command touches, as effects rather than command families.
 *
 * The grammar is `lib/host/shell.ts`'s; this walker turns its segments, wrappers, pipes, redirections
 * and application names into effect atoms a policy can judge. Wrappers are transparent, inline code is
 * ordinary process execution, scripts are classified by where they live, and anything the walker
 * cannot classify becomes `unknown` instead of an implicit allow. PowerShell and cmd are not guessed
 * at: a non-empty command there is `unknown`, which the profile asks about.
 *
 * Value-only and free of I/O: path scope and script existence arrive through `EffectOptions`, so a
 * fixture table answers them without a filesystem.
 */

import { posix } from "node:path";
import type { ShellFlavor } from "@gavin-hu/pi-bytefly/lib/host/platform.ts";
import {
	atomLabel,
	type EffectAtom,
	type PathScope,
	type ProcessOrigin,
	type UnknownMarker,
	type UnknownSink,
} from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import {
	bare,
	nestedShellBodies,
	normalizeShellSegment,
	redirectionTargets,
	SHELL_INTERPRETERS,
	SHELL_WRAPPERS,
	splitShellSegments,
	stripHeredocs,
	unwrapShellCommand,
	wordsOf,
	type ShellSegment,
} from "@gavin-hu/pi-bytefly/lib/host/shell.ts";
import { looksLikePath } from "./scope.ts";

/** How the walker answers what it cannot know from the command text alone. */
export interface EffectOptions {
	/** Which surface a path lands on; defaults by path shape. */
	scope?: (path: string) => PathScope;
	/** Whether an interpreter's script path is a file in the workspace. */
	exists?: (path: string) => boolean;
	/** Whether a script path is a file elsewhere in the repository checkout or a sibling worktree. */
	repoExists?: (path: string) => boolean;
	/** Which shell speaks the command; defaults to POSIX. */
	shell?: ShellFlavor;
}

/** Flags that hand an interpreter a program on its command line. */
const CODE_FLAGS: Record<string, readonly string[]> = {
	node: ["-e", "--eval", "-p", "--print"],
	nodejs: ["-e", "--eval", "-p", "--print"],
	bun: ["-e", "--eval", "-p"],
	deno: ["-e", "eval"],
	python: ["-c"],
	python2: ["-c"],
	python3: ["-c"],
	ruby: ["-e"],
	perl: ["-e", "-E"],
	php: ["-r"],
	lua: ["-e"],
	luajit: ["-e"],
	osascript: ["-e"],
};

/** Interpreters whose flags bundle, so `perl -ne` carries code the way `-e` does. */
const BUNDLED = new Set(["perl", "perl5", "ruby"]);

/** Reads where the program arrives on stdin. */
const STDIN = new Set(["-", "/dev/stdin"]);

/** Editors that change their target instead of streaming a result, and the flag that says so. */
const IN_PLACE: Record<string, RegExp> = {
	sed: /^-[a-zA-Z]*i/,
	perl: /^-[a-zA-Z]*i/,
	perl5: /^-[a-zA-Z]*i/,
	gsed: /^-[a-zA-Z]*i/,
};

/** Whole commands that write their argument, so the argument is the file an edit would have written. */
const WRITERS = new Set(["tee", "truncate", "sponge"]);

/** Commands whose operands are removed. */
const DELETE_COMMANDS = new Set(["rm", "rmdir", "unlink", "shred"]);

/** Commands whose operands are created or rewritten. */
const WRITE_COMMANDS = new Set(["mkdir", "touch", "chmod", "chown"]);

/** Fetchers whose output is code rather than data when a shell is on the other end of the pipe. */
const FETCHERS = new Set(["curl", "wget", "http", "aria2c", "fetch"]);

/** Programs whose first non-flag word names a subcommand, so a trust grant can name it. */
const SUBCOMMAND_PROGRAMS = new Set(["bun", "cargo", "deno", "git", "go", "npm", "pnpm", "poetry", "uv", "yarn"]);

/** Shell grammar words that are not programs, so their uncertainty is not grantable. */
const RESERVED_WORDS = new Set([
	"for",
	"while",
	"until",
	"if",
	"then",
	"else",
	"elif",
	"fi",
	"do",
	"done",
	"case",
	"esac",
	"in",
	"{",
	"}",
	"!",
]);

/** Runners that fetch a package and run it, which is only safe once the package is pinned. */
const RUNNERS = new Set(["npx", "bunx", "uvx", "pipx"]);

/** Package-manager subcommands that run an unnamed package the same way. */
const RUNNER_SUBCOMMANDS = new Set(["x", "dlx"]);

/** `bun`'s own verbs, so `bun test` is not read as a script named `test`. */
const BUN_SUBCOMMANDS = new Set([
	"add",
	"audit",
	"build",
	"create",
	"exec",
	"init",
	"install",
	"link",
	"outdated",
	"pm",
	"remove",
	"run",
	"test",
	"unlink",
	"update",
	"upgrade",
	"why",
	"x",
]);

/** Programs whose non-flag operands are files read. */
const READERS = new Set([
	"cat",
	"head",
	"tail",
	"less",
	"more",
	"strings",
	"nl",
	"tac",
	"od",
	"xxd",
	"base64",
	"wc",
	"sort",
	"uniq",
	"cut",
	"grep",
	"rg",
]);

/** Recursive walkers, and the flags that bound where they descend. */
const WALKERS: Record<string, readonly string[]> = {
	find: ["-maxdepth", "-xdev"],
	du: ["-d", "--max-depth", "-x", "--one-file-system"],
};

/** Walkers that descend only when a flag says so — `ls -R`, `grep -r` — and the flag that says it. */
const RECURSIVE: Record<string, RegExp> = {
	ls: /^(?:-[a-zA-Z]*R[a-zA-Z]*|--recursive)$/,
	grep: /^(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|--dereference-recursive)$/,
	rg: /^(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)$/,
};

/** Roots every volume starts at: `/` itself, the mount point, and a home named whole. */
const WHOLE_DISK = new Set(["/", "/Volumes", "~", "~/", "$HOME", "$HOME/", "${HOME}", "${HOME}/"]);

/** A home named by its one directory: `/Users/gavin`, `/home/u`, either with a trailing slash. */
const HOME_ROOT = /^\/(?:Users|home)\/[^/]+\/?$/;

/** Redirection targets that are not files. */
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "nul", "1", "2", "&1", "&2"]);

/** Flags that take the next word with them, for wrappers read before the real command. */
const TIMEOUT_VALUE_FLAGS = new Set(["-k", "--kill-after", "-s", "--signal"]);
const XARGS_VALUE_FLAGS = new Set(["-I", "-n", "-P", "-d", "-L", "-s", "-E", "-a", "-e"]);
const SSH_VALUE_FLAGS = new Set([
	"-p",
	"-i",
	"-l",
	"-o",
	"-F",
	"-J",
	"-L",
	"-R",
	"-D",
	"-W",
	"-b",
	"-c",
	"-m",
	"-O",
	"-Q",
	"-S",
	"-w",
	"-e",
]);

/** Per-command flags whose value is not a path operand. */
const SED_VALUE_FLAGS = new Set(["-e", "--expression", "-f", "--file"]);
const AWK_VALUE_FLAGS = new Set(["-f", "--file", "-v", "--assign", "-F", "-i", "--include"]);
const PERL_VALUE_FLAGS = new Set(["-e", "-E"]);
const TRUNCATE_VALUE_FLAGS = new Set(["-s", "--size", "-r", "--reference"]);
const MKDIR_VALUE_FLAGS = new Set(["-m", "--mode"]);
const COPY_VALUE_FLAGS = new Set([
	"-t",
	"--target-directory",
	"-S",
	"--suffix",
	"-m",
	"--mode",
	"-o",
	"--owner",
	"-g",
	"--group",
]);
const CHMOD_VALUE_FLAGS = new Set(["--reference"]);
const READ_VALUE_FLAGS = new Set([
	"-n",
	"-c",
	"-d",
	"-f",
	"-k",
	"-t",
	"-s",
	"-w",
	"-e",
	"-m",
	"-A",
	"-B",
	"-C",
	"--regexp",
	"--file",
	"--lines",
	"--bytes",
	"--fields",
]);

/** Whether a target is a device: compared case-blind, because cmd's is. */
function isDevice(word: string): boolean {
	return DEVICES.has(word.toLowerCase());
}

/** Default path scope when the caller supplied no resolver. */
function defaultScope(path: string): PathScope {
	return path.startsWith("/") ||
		path.startsWith("~") ||
		path.startsWith("$HOME") ||
		path.startsWith("${HOME}") ||
		/^[A-Za-z]:/.test(path)
		? "outside"
		: "workspace";
}

function scopeFor(options: EffectOptions, path: string): PathScope {
	return (options.scope ?? defaultScope)(path);
}

/** Whether a path is absolute or home-relative, so it does not depend on the shell's cwd. */
function isAnchoredPath(path: string): boolean {
	return (
		path.startsWith("/") ||
		path.startsWith("~") ||
		path.startsWith("$HOME") ||
		path.startsWith("${HOME}") ||
		/^[A-Za-z]:[\\/]/.test(path)
	);
}

/** Resolve one path word against the tracked shell cwd; undefined when cwd itself is unknown. */
function resolvePath(path: string, cwd: string | undefined): string | undefined {
	if (isAnchoredPath(path)) return path;
	if (cwd === undefined) return undefined;
	return posix.normalize(posix.join(cwd, path));
}

/** Add one file-effect atom for a non-device path, or a sink unknown when the path is dynamic. */
function addPath(
	atoms: EffectAtom[],
	kind: "fs.read" | "fs.write" | "fs.delete",
	path: string,
	options: EffectOptions,
	cwd: string | undefined,
	program?: string,
	verb?: string,
): void {
	if (!looksLikePath(path) || isDevice(path)) return;
	const markers = dynamicMarkers(path);
	if (markers.size > 0) {
		const marker = [...markers][0] as UnknownMarker;
		atoms.push({
			kind: "unknown",
			why: DYNAMIC_WHY[marker],
			marker,
			...(program === undefined ? {} : { program }),
			...(verb === undefined ? {} : { verb }),
			sink: kind,
		});
		return;
	}
	const resolved = resolvePath(path, cwd);
	if (resolved === undefined) {
		atoms.push({
			kind: "unknown",
			why: "The command's working directory could not be determined.",
			...(program === undefined ? {} : { program }),
			...(verb === undefined ? {} : { verb }),
			sink: kind,
		});
		return;
	}
	atoms.push({ kind, path: resolved, scope: scopeFor(options, resolved) });
}

/** Wrapper flags read before the command: whether it escalates privilege or reaches another machine. */
function leadingWrappers(text: string): { privileged: boolean; remote: boolean } {
	const words = wordsOf(text);
	let index = 0;
	let privileged = false;
	let remote = false;
	while (index < words.length) {
		const name = bare(words[index] ?? "");
		if (SHELL_INTERPRETERS.has(name)) break;
		if (SHELL_WRAPPERS.has(name) || name === "timeout" || name === "xargs" || name === "ssh") {
			if (name === "sudo" || name === "doas") privileged = true;
			if (name === "ssh") remote = true;
			index += 1;
			while (index < words.length) {
				const word = words[index] ?? "";
				if (name === "timeout" && TIMEOUT_VALUE_FLAGS.has(word)) {
					index += 2;
					continue;
				}
				if (name === "xargs" && XARGS_VALUE_FLAGS.has(word)) {
					index += 2;
					continue;
				}
				if (name === "ssh" && SSH_VALUE_FLAGS.has(word)) {
					index += 2;
					continue;
				}
				if (word.startsWith("-")) {
					index += 1;
					continue;
				}
				if (word.includes("=") && !word.startsWith("=")) {
					index += 1;
					continue;
				}
				break;
			}
			if (name === "timeout") index += 1;
			if (name === "ssh" && index < words.length) index += 1;
			continue;
		}
		break;
	}
	return { privileged, remote };
}

/** Carry a wrapper's privilege or remote context onto the inner call's process effects. */
function decorate(atoms: readonly EffectAtom[], context: { privileged: boolean; remote: boolean }): EffectAtom[] {
	if (!context.privileged && !context.remote) return [...atoms];
	return atoms.map((atom) => {
		if (atom.kind !== "process.exec") return atom;
		const origin = context.remote ? "external" : atom.origin;
		return {
			...atom,
			...(origin === atom.origin ? {} : { origin }),
			...(context.privileged ? { privileged: true } : {}),
		};
	});
}

/** Split one command into effect atoms. */
export function effectsOf(command: string, options: EffectOptions = {}): readonly EffectAtom[] {
	const flavor = options.shell ?? "posix";
	if (command.trim() === "") return [];
	if (flavor !== "posix") return [{ kind: "unknown", why: `${flavor} commands are not classified yet.` }];
	const atoms = dedupe(
		collect(command, options, 0, { privileged: false, remote: false, remoteContent: false, cwd: "." }),
	);
	return atoms.length === 0 ? [] : atoms;
}

/** PowerShell and cmd are a separate grammar; until they have one, a non-empty command is unknown. */
export function effectsOfPowerShell(command: string, options: EffectOptions = {}): readonly EffectAtom[] {
	return effectsOf(command, { ...options, shell: "powershell" });
}

interface Context {
	privileged: boolean;
	remote: boolean;
	remoteContent: boolean;
	cwd: string | undefined;
}

interface SegmentContext extends Context {
	segmentText: string;
	pipedIn: boolean;
	depth: number;
}

type DynamicMarker = UnknownMarker;

const DYNAMIC_WHY: Readonly<Record<DynamicMarker, string>> = {
	variable: "The command uses an unexpanded variable.",
	substitution: "The command contains command substitution.",
	glob: "The command contains a glob pattern.",
	"tilde-user": "The command uses a ~user path.",
};

/** Dynamic shell syntax that the walker cannot resolve statically, read quote-aware. */
function dynamicMarkers(segment: string): Set<DynamicMarker> {
	const markers = new Set<DynamicMarker>();
	let quote: "'" | '"' | null = null;
	let wordStart = true;
	const variable = (at: number): number => {
		const next = segment[at + 1];
		if (next === "(") {
			markers.add("substitution");
			return at + 1;
		}
		if (next === "{") {
			const close = segment.indexOf("}", at + 2);
			if (close < 0) return segment.length - 1;
			if (segment.slice(at + 2, close) !== "HOME") markers.add("variable");
			return close;
		}
		if (next !== undefined && /[A-Za-z0-9_@*#?$!-]/.test(next)) {
			if (/[A-Za-z_]/.test(next)) {
				let end = at + 2;
				while (end < segment.length && /[A-Za-z0-9_]/.test(segment[end] as string)) end += 1;
				if (segment.slice(at + 1, end) !== "HOME") markers.add("variable");
				return end - 1;
			}
			markers.add("variable");
			return at + 1;
		}
		return at;
	};
	for (let index = 0; index < segment.length; index += 1) {
		const ch = segment[index] as string;
		if (quote === "'") {
			if (ch === "'") {
				quote = null;
				wordStart = false;
			}
			continue;
		}
		if (ch === "\\") {
			index += 1;
			wordStart = false;
			continue;
		}
		if (quote === '"') {
			if (ch === '"') quote = null;
			else if (ch === "`") markers.add("substitution");
			else if (ch === "$") index = variable(index);
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			wordStart = false;
			continue;
		}
		if (ch === "`") {
			markers.add("substitution");
			wordStart = false;
			continue;
		}
		if ((ch === "<" || ch === ">") && segment[index + 1] === "(") {
			markers.add("substitution");
			index += 1;
			wordStart = false;
			continue;
		}
		if (ch === "$") {
			index = variable(index);
			wordStart = false;
			continue;
		}
		if (ch === "*" || ch === "?") {
			markers.add("glob");
			wordStart = false;
			continue;
		}
		if (ch === "[") {
			const rest = segment.slice(index + 1);
			const close = rest.search(/\s/);
			const bracket = rest.slice(0, close < 0 ? rest.length : close);
			if (bracket.includes("]")) markers.add("glob");
			wordStart = false;
			continue;
		}
		if (ch === "~" && wordStart) {
			const next = segment[index + 1];
			if (next !== undefined && next !== "/" && next !== "\\" && !/[\s;|&()<>]/.test(next)) {
				markers.add("tilde-user");
			}
			wordStart = false;
			continue;
		}
		wordStart = /[\s;|&()<>]/.test(ch);
	}
	return markers;
}

/** The cwd a `cd` segment leaves behind; undefined when it cannot be known statically. */
function nextCwd(cwd: string | undefined, args: readonly string[], dynamic: boolean): string | undefined {
	if (dynamic) return undefined;
	let literal = false;
	let target: string | undefined;
	for (const arg of args) {
		if (!literal && arg === "--") {
			literal = true;
			continue;
		}
		if (!literal && arg.startsWith("-") && arg !== "-") continue;
		target = arg;
		break;
	}
	if (target === undefined) return "~";
	if (target === "-") return undefined;
	if (target.startsWith("~") || /^[A-Za-z]:[\\/]/.test(target)) return posix.normalize(target);
	if (target.startsWith("/")) return posix.normalize(target);
	if (cwd === undefined) return undefined;
	return posix.normalize(posix.join(cwd, target));
}

/** The first sink an unresolved atom in one segment feeds, when there is one. */
function sinkOf(atoms: readonly EffectAtom[]): UnknownSink | undefined {
	for (const atom of atoms) if (atom.kind === "unknown" && atom.sink !== undefined) return atom.sink;
	return undefined;
}

/** The subcommand a trust grant can name, when the program has a known subcommand spelling. */
function verbOf(program: string, args: readonly string[]): string | undefined {
	if (program === "git") return gitInvocation(args).subcommand;
	if (!SUBCOMMAND_PROGRAMS.has(program)) return undefined;
	for (const arg of args) {
		if (arg === "--") return undefined;
		if (arg.startsWith("-")) continue;
		if (dynamicMarkers(arg).size > 0) return undefined;
		if (isAnchoredPath(arg) || arg.includes("/") || arg.includes("\\")) return undefined;
		return arg;
	}
	return undefined;
}

/** Walk one command, recursing through substitutions and wrappers. */
function collect(command: string, options: EffectOptions, depth: number, context: Context): EffectAtom[] {
	if (depth > 4) return [{ kind: "unknown", why: "nested command depth exceeded." }];
	const atoms: EffectAtom[] = [];
	const segments = splitShellSegments(stripHeredocs(command));
	let cwd = context.cwd;
	for (const [index, segment] of segments.entries()) {
		const current: Context = { ...context, cwd };
		const bodies = nestedShellBodies(segment.text);
		for (const body of bodies) atoms.push(...collect(body, options, depth + 1, current));
		const markers = dynamicMarkers(segment.text);
		const dynamic = markers.size > 0;
		const cleaned = normalizeShellSegment(segment.text);
		const words = wordsOf(cleaned);
		const head = bare(words[0] ?? "");
		const name = RESERVED_WORDS.has(head) ? "" : head;
		const verb = name === "" ? undefined : verbOf(name, words.slice(1));
		const segmentStart = atoms.length;
		for (const redirect of redirectionTargets(segment.text)) {
			addPath(
				atoms,
				redirect.write ? "fs.write" : "fs.read",
				redirect.target,
				options,
				cwd,
				name === "" ? undefined : name,
				verb,
			);
		}
		if (cleaned !== "") {
			const pipedFromFetch =
				index > 0 && segments[index - 1]?.after === "|" && isFetchSegment(segments[index - 1] as ShellSegment);
			const pipedIn = index > 0 && segments[index - 1]?.after === "|";
			const wrapper = leadingWrappers(cleaned);
			const inherited: Context = {
				privileged: context.privileged || wrapper.privileged,
				remote: context.remote || wrapper.remote,
				remoteContent: context.remoteContent || pipedFromFetch,
				cwd,
			};
			const opened = unwrapShellCommand(cleaned);
			if (opened !== undefined) {
				atoms.push(...decorate(collect(opened, options, depth + 1, inherited), inherited));
			} else {
				atoms.push(
					...classify(cleaned, options, {
						...inherited,
						segmentText: segment.text,
						pipedIn,
						depth,
					}),
				);
			}
			if (head === "cd") cwd = nextCwd(cwd, words.slice(1), dynamic);
		}
		if (dynamic) {
			const next = segments[index + 1];
			const nextHead = next === undefined ? undefined : bare(wordsOf(normalizeShellSegment(next.text))[0] ?? "");
			const pipesToInterpreter = segment.after === "|" && nextHead !== undefined && SHELL_INTERPRETERS.has(nextHead);
			const sink = pipesToInterpreter ? "pipe" : sinkOf(atoms.slice(segmentStart));
			for (const marker of markers) {
				if (marker === "substitution" && bodies.length > 0) continue;
				atoms.push({
					kind: "unknown",
					why: DYNAMIC_WHY[marker],
					marker,
					...(name === "" ? {} : { program: name }),
					...(verb === undefined ? {} : { verb }),
					...(sink === undefined ? {} : { sink }),
				});
			}
		}
	}
	return atoms;
}

/** Whether the previous segment was a network fetcher. */
function isFetchSegment(segment: ShellSegment): boolean {
	const words = wordsOf(normalizeShellSegment(segment.text));
	const head = words[0];
	return head !== undefined && FETCHERS.has(bare(head));
}

/** Read one command after wrappers, by program and arguments. */
function classify(text: string, options: EffectOptions, context: SegmentContext): EffectAtom[] {
	const words = wordsOf(text);
	const head = words[0];
	if (head === undefined) return [];
	const name = bare(head);
	if (name === "") return [{ kind: "unknown", why: "The command's program could not be determined." }];
	const args = words.slice(1);
	const verb = verbOf(name, args);
	const atoms: EffectAtom[] = [];
	const exec = (origin: ProcessOrigin = "program"): void => {
		atoms.push({
			kind: "process.exec",
			program: name,
			origin,
			...(context.privileged ? { privileged: true } : {}),
		});
	};

	if (FETCHERS.has(name)) {
		const host = hostOf(args);
		atoms.push({
			kind: isNetWrite(name, args) ? "net.write" : "net.read",
			...(host === undefined ? {} : { host }),
		});
		const output = flagValue(args, ["-o", "--output"]);
		if (output !== undefined) addPath(atoms, "fs.write", output, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (name === "git") {
		const invocation = gitInvocation(args);
		const subcommand = invocation.subcommand;
		if (subcommand === "push" || subcommand === "fetch") {
			atoms.push({
				kind: "git.remote",
				...(subcommand === "push" && gitForced(args) ? { forced: true } : {}),
			});
		}
		const verb = destructiveGitVerb(subcommand, invocation.rest);
		if (verb !== undefined) atoms.push({ kind: "git.destructive", verb });
		exec();
		return atoms;
	}

	if (isPackageRunner(name, args)) {
		const spec = packageSpec(name, args);
		if (spec !== undefined) atoms.push({ kind: "package.run", program: name, spec, pinned: pinned(spec) });
		exec();
		return atoms;
	}

	if (isInPlace(name, args)) {
		for (const file of inPlaceFiles(name, args)) addPath(atoms, "fs.write", file, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (WRITERS.has(name)) {
		const values = name === "truncate" ? TRUNCATE_VALUE_FLAGS : undefined;
		for (const operand of operands(args, values)) addPath(atoms, "fs.write", operand, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (name === "dd") {
		for (const arg of args) {
			if (arg.startsWith("if=")) addPath(atoms, "fs.read", arg.slice(3), options, context.cwd, name, verb);
			if (arg.startsWith("of=")) addPath(atoms, "fs.write", arg.slice(3), options, context.cwd, name, verb);
		}
		exec();
		return atoms;
	}

	if (DELETE_COMMANDS.has(name)) {
		for (const operand of operands(args)) addPath(atoms, "fs.delete", operand, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (name === "find") {
		if (args.includes("-delete")) {
			for (const root of findRoots(args)) addPath(atoms, "fs.delete", root, options, context.cwd, name, verb);
		}
		for (const body of findExecBodies(args)) {
			atoms.push(
				...collect(body, options, context.depth + 1, {
					privileged: context.privileged,
					remote: context.remote,
					remoteContent: context.remoteContent,
					cwd: context.cwd,
				}),
			);
		}
	}

	if (name === "cp" || name === "mv" || name === "ln") {
		const paths = operands(args, COPY_VALUE_FLAGS);
		if (paths.length >= 2) {
			const destination = paths[paths.length - 1] as string;
			const sources = paths.slice(0, -1);
			if (name === "mv") {
				for (const source of sources) addPath(atoms, "fs.delete", source, options, context.cwd, name, verb);
			} else if (name === "cp") {
				for (const source of sources) addPath(atoms, "fs.read", source, options, context.cwd, name, verb);
			}
			addPath(atoms, "fs.write", destination, options, context.cwd, name, verb);
		}
		exec();
		return atoms;
	}

	if (WRITE_COMMANDS.has(name)) {
		const values =
			name === "mkdir" ? MKDIR_VALUE_FLAGS : name === "chmod" || name === "chown" ? CHMOD_VALUE_FLAGS : undefined;
		const paths = operands(args, values);
		const files = name === "chmod" || name === "chown" ? paths.slice(1) : paths;
		for (const file of files) addPath(atoms, "fs.write", file, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (isWalk(name, args)) atoms.push({ kind: "resource.walk", root: "disk" });

	if (READERS.has(name)) {
		for (const path of readPaths(name, args)) addPath(atoms, "fs.read", path, options, context.cwd, name, verb);
		exec();
		return atoms;
	}

	if (name === "bun") {
		const subcommand = args.find((arg) => !arg.startsWith("-"));
		if (subcommand !== undefined && BUN_SUBCOMMANDS.has(subcommand)) {
			exec();
			return atoms;
		}
	}

	if (name in CODE_FLAGS || SHELL_INTERPRETERS.has(name)) {
		exec(interpreterOrigin(name, args, options, context));
		return atoms;
	}

	if (isDirectScript(head)) {
		const script = resolvePath(head, context.cwd);
		exec(script === undefined ? "unknown" : scriptOrigin(script, options));
		return atoms;
	}

	exec();
	return atoms;
}

/** Where the code an interpreter runs came from. */
function interpreterOrigin(
	name: string,
	args: readonly string[],
	options: EffectOptions,
	context: SegmentContext,
): ProcessOrigin {
	if (context.remoteContent) return "remote-content";
	if (name in CODE_FLAGS) {
		if (hasCodeFlag(name, args) || hasHeredoc(context.segmentText) || hasStdin(args)) return "inline";
		const script = scriptOf(name, args);
		if (script === undefined) return context.pipedIn ? "inline" : "unknown";
		return scriptOrigin(script, options);
	}
	if (hasShellCode(args)) return "inline";
	const script = shellScriptOf(args);
	if (script === undefined) return context.pipedIn ? "inline" : "unknown";
	return scriptOrigin(script, options);
}

/** Where a named script lives: the session workspace, the rest of the repository, or outside it. */
function scriptOrigin(script: string, options: EffectOptions): ProcessOrigin {
	if (options.exists?.(script) === true) return "workspace-script";
	if (options.repoExists?.(script) === true) return "repo-script";
	return "external";
}

function hasCodeFlag(name: string, args: readonly string[]): boolean {
	const flags = CODE_FLAGS[name] ?? [];
	if (args.some((arg) => flags.some((flag) => usesCodeFlag(arg, flag)))) return true;
	return BUNDLED.has(name) && args.some((arg) => /^-{1,2}[a-zA-Z]*[eE][a-zA-Z]*$/.test(arg));
}

function usesCodeFlag(arg: string, flag: string): boolean {
	if (arg === flag) return true;
	if (flag.startsWith("--")) return arg.startsWith(`${flag}=`);
	return /^-[A-Za-z]$/.test(flag) && arg.startsWith(flag) && arg.length > flag.length;
}

function hasStdin(args: readonly string[]): boolean {
	return args.some((arg) => STDIN.has(arg));
}

function hasHeredoc(text: string): boolean {
	return /<<-?\s*['"]?[A-Za-z_]/.test(text);
}

function hasShellCode(args: readonly string[]): boolean {
	return args.some((arg) => arg === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(arg));
}

function scriptOf(name: string, args: readonly string[]): string | undefined {
	if (name === "bun") {
		const index = args.findIndex((arg) => !arg.startsWith("-"));
		if (index < 0) return undefined;
		const subcommand = args[index] as string;
		if (!BUN_SUBCOMMANDS.has(subcommand)) return subcommand;
		if (subcommand === "run") return args.slice(index + 1).find((arg) => !arg.startsWith("-"));
		return undefined;
	}
	if (name === "deno") {
		const at = args.indexOf("run");
		return args.slice(at + 1).find((arg) => !arg.startsWith("-"));
	}
	return args.find((arg) => !arg.startsWith("-"));
}

function shellScriptOf(args: readonly string[]): string | undefined {
	return args.find((arg) => !arg.startsWith("-"));
}

/** The words a non-flag operand list holds; `valueFlags` consume their value and are not paths. */
function operands(args: readonly string[], valueFlags?: ReadonlySet<string>): string[] {
	const out: string[] = [];
	let literal = false;
	for (let index = 0; index < args.length; index++) {
		const arg = args[index] as string;
		if (literal) {
			out.push(arg);
			continue;
		}
		if (arg === "--") {
			literal = true;
			continue;
		}
		if (arg.startsWith("-")) {
			if (valueFlags?.has(arg)) index += 1;
			continue;
		}
		out.push(arg);
	}
	return out;
}

function readPaths(name: string, args: readonly string[]): string[] {
	const paths = operands(args, READ_VALUE_FLAGS);
	if (name === "grep" || name === "rg") {
		const hasPatternFlag = args.some(
			(arg) => arg === "-e" || arg === "-f" || arg.startsWith("--regexp") || arg.startsWith("--file"),
		);
		return hasPatternFlag ? paths : paths.slice(1);
	}
	return paths;
}

function isInPlace(name: string, args: readonly string[]): boolean {
	const inPlace = IN_PLACE[name];
	if (inPlace !== undefined && args.some((arg) => inPlace.test(arg))) return true;
	if (name === "awk" || name === "gawk") {
		const at = args.indexOf("-i");
		if (at >= 0 && args[at + 1] === "inplace") return true;
		return args.some((arg) => arg === "-iinplace" || arg === "-i=inplace");
	}
	return false;
}

function inPlaceFiles(name: string, args: readonly string[]): string[] {
	const paths = operands(
		args,
		name === "sed" || name === "gsed"
			? SED_VALUE_FLAGS
			: name === "perl" || name === "perl5"
				? PERL_VALUE_FLAGS
				: AWK_VALUE_FLAGS,
	);
	const hasScriptFlag =
		name === "sed" || name === "gsed"
			? args.some(
					(arg) =>
						arg === "-e" || arg === "--expression" || arg.startsWith("--expression=") || /^-[A-Za-z]*[ef]/.test(arg),
				)
			: name === "perl" || name === "perl5"
				? hasCodeFlag(name, args)
				: args.some((arg) => arg === "-f" || arg === "--file" || arg.startsWith("--file="));
	return hasScriptFlag ? paths : paths.slice(1);
}

function isPackageRunner(name: string, args: readonly string[]): boolean {
	if (RUNNERS.has(name)) return true;
	const nonFlags = args.filter((arg) => !arg.startsWith("-"));
	const subcommand = nonFlags[0];
	return subcommand !== undefined && RUNNER_SUBCOMMANDS.has(subcommand) && ["bun", "pnpm", "yarn"].includes(name);
}

function packageSpec(name: string, args: readonly string[]): string | undefined {
	const nonFlags = args.filter((arg) => !arg.startsWith("-"));
	if (RUNNERS.has(name)) return nonFlags[0];
	if (nonFlags[0] !== undefined && RUNNER_SUBCOMMANDS.has(nonFlags[0])) return nonFlags[1];
	return undefined;
}

function pinned(spec: string): boolean {
	const version = spec.startsWith("@") ? /^@[^/]+\/[^@]+@(.+)$/.exec(spec)?.[1] : /^[^@]+@(.+)$/.exec(spec)?.[1];
	if (version === undefined) return false;
	return /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version);
}

function flagValue(args: readonly string[], names: readonly string[]): string | undefined {
	for (let index = 0; index < args.length; index++) {
		const arg = args[index] as string;
		if (names.includes(arg)) return args[index + 1];
		if (arg.startsWith(`${names[0] ?? ""}=`)) return arg.slice((names[0] ?? "").length + 1);
	}
	return undefined;
}

function isNetWrite(_name: string, args: readonly string[]): boolean {
	for (let index = 0; index < args.length; index++) {
		const arg = args[index] as string;
		if (
			[
				"-d",
				"--data",
				"--data-ascii",
				"--data-binary",
				"--data-raw",
				"--data-urlencode",
				"-F",
				"--form",
				"-T",
				"--upload-file",
			].includes(arg)
		)
			return true;
		if (arg.startsWith("--data") || arg.startsWith("--form")) return true;
		if (
			(arg === "-X" || arg === "--request") &&
			["POST", "PUT", "PATCH", "DELETE"].includes((args[index + 1] ?? "").toUpperCase())
		)
			return true;
	}
	return false;
}

function hostOf(args: readonly string[]): string | undefined {
	for (const arg of args) {
		if (!/^https?:\/\//i.test(arg)) continue;
		try {
			return new URL(arg).host;
		} catch {
			return undefined;
		}
	}
	return undefined;
}

interface GitInvocation {
	subcommand: string | undefined;
	rest: readonly string[];
}

/** The git subcommand and the arguments after it, skipping git's global options. */
function gitInvocation(args: readonly string[]): GitInvocation {
	const valueFlags = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
	for (let index = 0; index < args.length; index++) {
		const arg = args[index] as string;
		if (arg.startsWith("-")) {
			if (valueFlags.has(arg)) index += 1;
			continue;
		}
		return { subcommand: arg, rest: args.slice(index + 1) };
	}
	return { subcommand: undefined, rest: [] };
}

function hasFlag(args: readonly string[], predicate: (arg: string) => boolean): boolean {
	return args.some(predicate);
}

/** Known git invocations that discard work or rewrite history in place. */
function destructiveGitVerb(subcommand: string | undefined, rest: readonly string[]): string | undefined {
	switch (subcommand) {
		case "reset":
			return rest.includes("--hard") ? "reset --hard" : undefined;
		case "clean": {
			const dryRun = rest.includes("--dry-run") || rest.some((arg) => /^-[A-Za-z]*n[A-Za-z]*$/.test(arg));
			if (dryRun) return undefined;
			const force = hasFlag(rest, (arg) => arg === "--force" || /^-[A-Za-z]*f[A-Za-z]*$/.test(arg));
			return force ? "clean -f" : undefined;
		}
		case "checkout": {
			const discards = rest.includes("--") || hasFlag(rest, (arg) => arg === "." || arg === "-f" || arg === "--force");
			return discards ? "checkout --" : undefined;
		}
		case "restore": {
			const stagedOnly =
				(rest.includes("--staged") || rest.some((arg) => /^-[A-Za-z]*S[A-Za-z]*$/.test(arg))) &&
				!rest.includes("--worktree") &&
				!rest.some((arg) => /^-[A-Za-z]*W[A-Za-z]*$/.test(arg));
			return rest.length > 0 && !stagedOnly ? "restore" : undefined;
		}
		case "branch": {
			const force = hasFlag(
				rest,
				(arg) =>
					/^-[A-Za-z]*D[A-Za-z]*$/.test(arg) ||
					arg === "-f" ||
					arg === "--force" ||
					(arg === "-d" && rest.some((word) => word === "-f" || word === "--force")),
			);
			const deletes = rest.includes("-d") || rest.includes("--delete") || force;
			return deletes && force ? "branch -D" : undefined;
		}
		case "stash":
			return rest[0] === "drop" || rest[0] === "clear" ? `stash ${rest[0]}` : undefined;
		case "rm":
			return "rm";
		case "filter-branch":
			return "filter-branch";
		case "update-ref":
			return rest.includes("-d") ? "update-ref -d" : undefined;
		default:
			return undefined;
	}
}

/** A command head that names a file path rather than a bare program on PATH. */
function isDirectScript(word: string): boolean {
	return word.includes("/") || word.includes("\\") || word.startsWith(".") || /^[A-Za-z]:[\\/]/.test(word);
}

function gitForced(args: readonly string[]): boolean {
	return args.some(
		(arg) =>
			arg === "--force" ||
			arg === "-f" ||
			arg === "--force-with-lease" ||
			arg.startsWith("--force-with-lease=") ||
			arg === "--force-if-includes" ||
			(arg.startsWith("+") && arg.includes(":")),
	);
}

function findRoots(args: readonly string[]): string[] {
	const roots: string[] = [];
	for (const arg of args) {
		if (arg.startsWith("-") || arg === "!" || arg === "(") break;
		roots.push(arg);
	}
	return roots;
}

/** The find flags that hand the rest of the expression to another command until `;` or `+`. */
const FIND_EXEC = new Set(["-exec", "-execdir", "-ok", "-okdir"]);

/** Quote one word so a reconstruction of the inner command keeps its boundaries. */
function shellQuote(word: string): string {
	if (word === "") return "''";
	return /^[A-Za-z0-9_@%+=:,./{}-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
}

/** Reconstruct each command body `find -exec` runs, word by word, keeping its quoting. */
function findExecBodies(args: readonly string[]): string[] {
	const bodies: string[] = [];
	for (let index = 0; index < args.length; index += 1) {
		if (!FIND_EXEC.has(args[index] as string)) continue;
		const words: string[] = [];
		let at = index + 1;
		for (; at < args.length; at += 1) {
			const word = args[at] as string;
			if (word === ";" || word === "+") break;
			words.push(shellQuote(word));
		}
		if (words.length > 0) bodies.push(words.join(" "));
		index = at;
	}
	return bodies;
}

function bounding(word: string, flag: string): boolean {
	if (word === flag || word.startsWith(`${flag}=`)) return true;
	return flag.length === 2 && /^-[a-zA-Z]+$/.test(word) && word.includes(flag.slice(1));
}

function pathsOf(name: string, args: readonly string[]): readonly string[] {
	if (name !== "grep" && name !== "rg") return args;
	const at = args.findIndex((word) => !word.startsWith("-"));
	return at < 0 ? args : [...args.slice(0, at), ...args.slice(at + 1)];
}

function isWalk(name: string, args: readonly string[]): boolean {
	const bounds = WALKERS[name];
	const recursive = RECURSIVE[name];
	if (bounds === undefined && recursive === undefined) return false;
	if (recursive !== undefined && !args.some((word) => recursive.test(word))) return false;
	if (bounds !== undefined && args.some((word) => bounds.some((bound) => bounding(word, bound)))) return false;
	return pathsOf(name, args).some((word) => WHOLE_DISK.has(word) || HOME_ROOT.test(word));
}

function dedupe(atoms: readonly EffectAtom[]): EffectAtom[] {
	const seen = new Set<string>();
	return atoms.filter((atom) => {
		const key = atomLabel(atom);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

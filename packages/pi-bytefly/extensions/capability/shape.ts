/**
 * What a shell command *is*, as six families of "the shell was asked for a job a tool owns".
 *
 * A model that cannot find a tool does not stop; it reaches for the one interpreter every session
 * already has and writes forty lines that answer a slightly different question. The cost is not the
 * tokens: it is a result nobody reviewed, in a language the repository does not use, that is thrown
 * away without ever becoming a capability. So the shape is read before the command runs, and the
 * families are read as *families* — one rule per construct, not a list of banned spellings — so moving
 * from `python -c` to `node -e` to `ruby -e` cannot walk around the gate.
 *
 * Nothing here decides whether a command is useful. Every check below is about the *form* of the call:
 * code passed as an argument, a file edited in place, a program piped in from the network, a package
 * run without a version, a recursive walker pointed at a whole disk, or one of those hidden behind a
 * wrapper. The walk is the odd one — a read, refused for its root rather than for its kind, because no
 * filter inside the command bounds how far it descends.
 *
 * Value-only and free of I/O: the one question that needs the disk — does the script this interpreter
 * names exist — is asked through `options.exists`, which the extension answers from the checkout and a
 * suite answers from a table. That keeps the grammar testable without a filesystem, and keeps the
 * extension's one filesystem read in the extension.
 */

/** A family of program-shaped call. The name is the refusal's first line, so it reads as prose. */
export type Family =
	| "program"
	| "in-place edit"
	| "pipe to shell"
	| "unpinned runner"
	| "unwrapped"
	| "whole-disk walk";

/** One refused call: which family, the construct to quote, and the command a wrapper was hiding. */
export interface Fragment {
	family: Family;
	/** The offending segment, collapsed to one line and cut to {@link QUOTE_CHARS}. */
	quote: string;
	/** The full offending segment before quoting, for subject-word lookup. */
	source?: string;
	/** The command inside `sh -c '<code>'` or `eval`, when this fragment was found through one. */
	inner?: string;
	/** The family that command is, so a refusal can answer the wrapper with its contents. */
	inside?: Family;
}

/** How much of the offending segment a refusal quotes: one line's worth, and no more. */
export const QUOTE_CHARS = 60;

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

/** Fetchers whose output is code rather than data when a shell is on the other end of the pipe. */
const FETCHERS = new Set(["curl", "wget", "http", "aria2c", "fetch"]);

/** Shells a pipe can end in: the moment a download becomes an execution. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

/** Runners that fetch a package and run it, which is only safe once the package is pinned. */
const RUNNERS = new Set(["npx", "bunx", "uvx", "pipx"]);

/** Package-manager subcommands that run an unnamed package the same way. */
const RUNNER_SUBCOMMANDS = new Set(["x", "dlx"]);

/** `bun`'s own verbs, so `bun install` is not read as a script named `install`. */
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

/**
 * Recursive walkers, and the flags that bound where they descend.
 *
 * `find`'s two are a depth and a device; `du` takes the same two under every spelling it spells them.
 * `-prune` and `-not -path` are absent on purpose: both filter what is printed while every branch is
 * still entered.
 */
const WALKERS: Record<string, readonly string[]> = {
	find: ["-maxdepth", "-xdev"],
	du: ["-d", "--max-depth", "-x", "--one-file-system"],
};

/** Walkers that descend only when a flag says so — `ls -R`, `grep -r` — and the flag that says it. */
const RECURSIVE: Record<string, RegExp> = {
	ls: /^(?:-[a-zA-Z]*R[a-zA-Z]*|--recursive)$/,
	grep: /^(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|--dereference-recursive)$/,
};

/**
 * The roots every volume starts at: `/` itself, the mount point, and a home named whole.
 *
 * A closed list, because the refusal is a promise about the disk: `/Users/<one>` is every file that
 * session can read, while `/Users/<one>/repo` is a scope like any other.
 */
const WHOLE_DISK = new Set(["/", "/Volumes", "~", "~/", "$HOME", "$HOME/", "${HOME}", "${HOME}/"]);

/** A home named by its one directory: `/Users/gavin`, `/home/u`, either with a trailing slash. */
const HOME_ROOT = /^\/(?:Users|home)\/[^/]+\/?$/;

/** Words that wrap a command without being it; the command starts after them. */
const WRAPPERS = new Set(["env", "time", "sudo", "nice", "nohup", "command", "exec", "stdbuf", "caffeinate"]);

/** A wrapper's flags that take the next word with them: `sudo -u root node -e …` names `node`. */
const ARG_FLAGS = new Set([
	"-u",
	"--user",
	"-g",
	"--group",
	"-n",
	"--adjustment",
	"-C",
	"--chdir",
	"-p",
	"--prompt",
	"-r",
	"--role",
	"-t",
	"--type",
]);

/**
 * Redirection targets that are not files, so writing to them edits nothing.
 *
 * Both shells' spellings, because the same command reaches this gate whichever one runs it: `nul` is
 * what cmd writes to for `2>nul`, and a session on Windows writes it that way constantly.
 */
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "nul", "1", "2", "&1", "&2"]);

/** Whether a target is a device: compared case-blind, because cmd's is. */
function isDevice(word: string): boolean {
	return DEVICES.has(word.toLowerCase());
}

/** How the caller answers "does this script exist", so this module reads no disk. */
export interface ShapeOptions {
	exists?: (path: string) => boolean;
	/** Whether a path is under a temporary root, where output is not an edit. */
	temporary?: (path: string) => boolean;
}

/** One command between separators, with the operator that followed it. */
interface Segment {
	text: string;
	after: string;
}

/**
 * The first program-shaped construct in `command`, or `undefined` when every segment is a command.
 *
 * One refusal is enough to send the model back to its tools, so the first match wins. A wrapper is
 * checked before its contents, because `sh -c 'python3 -c …'` is best answered by the wrapper that
 * hid a program rather than by the program alone.
 */
export function fragmentOf(command: string, options: ShapeOptions = {}): Fragment | undefined {
	return firstFragment(command, options, 0);
}

/** One pass, with a depth for the wrappers that call back into this function. */
function firstFragment(command: string, options: ShapeOptions, depth: number): Fragment | undefined {
	if (depth > 3) return undefined;
	const segments = segmentsOf(stripHeredocs(command));
	for (const [index, segment] of segments.entries()) {
		const nested = nestedFragment(segment.text, options, depth);
		if (nested !== undefined) return nested;
		const cleaned = normalizeSegment(segment.text);
		if (cleaned === "") continue;
		const opened = unwrapped(cleaned);
		if (opened !== undefined) {
			const inner = firstFragment(opened, options, depth + 1);
			if (inner !== undefined) {
				return {
					family: "unwrapped",
					quote: quote(segment.text),
					source: inner.source ?? opened,
					inner: quote(opened),
					inside: inner.family,
				};
			}
		}
		const words = wordsOf(cleaned);
		const head = words[0];
		if (head === undefined) continue;
		if (isEdit(head, words, cleaned, options))
			return { family: "in-place edit", quote: quote(segment.text), source: segment.text };
		if (isWalk(head, words)) return { family: "whole-disk walk", quote: quote(segment.text), source: segment.text };
		if (isProgram(head, words, cleaned, pipedIn(segments, index), options))
			return { family: "program", quote: quote(segment.text), source: segment.text };
		if (isPiped(segments, index))
			return { family: "pipe to shell", quote: quote(segment.text), source: segment.text };
		if (isUnpinned(head, words))
			return { family: "unpinned runner", quote: quote(segment.text), source: segment.text };
	}
	return undefined;
}

/** A leading assignment, control keyword, group or subshell is syntax, not the command. */
function normalizeSegment(text: string): string {
	let current = text.trim();
	let opened = 0;
	while (current !== "") {
		let changed = false;
		while (current.startsWith("(")) {
			current = current.slice(1).trimStart();
			opened += 1;
			changed = true;
		}
		if (current.startsWith("{")) {
			current = current.slice(1).trimStart();
			changed = true;
		}
		if (current.startsWith("!") && /\s/.test(current[1] ?? "")) {
			current = current.slice(1).trimStart();
			changed = true;
		}
		const keyword = /^(?:if|then|else|elif|while|until|do|for)\s+/.exec(current);
		if (keyword !== null) {
			current = current.slice(keyword[0].length);
			changed = true;
		}
		if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(current)) {
			const end = firstWordEnd(current);
			if (end > 0) {
				current = current.slice(end).trimStart();
				changed = true;
			}
		}
		if (!changed) break;
	}
	if (opened > 0 && current.endsWith(")")) current = current.slice(0, -1).trimEnd();
	return current;
}

/** The index just after the first shell word, quote-aware. */
function firstWordEnd(text: string): number {
	let quoted: string | undefined;
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (quoted !== undefined) {
			if (char === quoted) quoted = undefined;
			continue;
		}
		if (char === "'" || char === '"') {
			quoted = char;
			continue;
		}
		if (/\s/.test(char ?? "")) return index;
	}
	return text.length;
}

/** The first refused construct inside `$(…)`, backticks or process substitution. */
function nestedFragment(text: string, options: ShapeOptions, depth: number): Fragment | undefined {
	for (const body of nestedBodies(text)) {
		const found = firstFragment(body, options, depth + 1);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** Command-substitution bodies in a segment, quote-aware so quoted text stays text. */
function nestedBodies(text: string): string[] {
	const bodies: string[] = [];
	let quote: "'" | '"' | undefined;
	let index = 0;
	while (index < text.length) {
		const char = text[index];
		if (quote === "'") {
			if (char === "'") quote = undefined;
			index += 1;
			continue;
		}
		if (char === "\\" && quote !== "'") {
			index += 2;
			continue;
		}
		if (quote === '"' && char === '"') {
			quote = undefined;
			index += 1;
			continue;
		}
		if (quote === undefined && (char === "'" || char === '"')) {
			quote = char;
			index += 1;
			continue;
		}
		if (char === "`") {
			const closed = backtickEnd(text, index + 1);
			if (closed !== undefined) {
				bodies.push(text.slice(index + 1, closed));
				index = closed + 1;
				continue;
			}
			index += 1;
			continue;
		}
		if ((char === "$" || char === "<" || char === ">") && text[index + 1] === "(") {
			const closed = parenEnd(text, index + 1);
			if (closed !== undefined) {
				bodies.push(text.slice(index + 2, closed));
				index = closed + 1;
				continue;
			}
			index += 2;
			continue;
		}
		index += 1;
	}
	return bodies;
}

/** The closing backtick after `start`, or undefined when the quote is unterminated. */
function backtickEnd(text: string, start: number): number | undefined {
	for (let index = start; index < text.length; index += 1) {
		if (text[index] === "\\") {
			index += 1;
			continue;
		}
		if (text[index] === "`") return index;
	}
	return undefined;
}

/** The closing parenthesis for a substitution opened at `open`, quote-aware. */
function parenEnd(text: string, open: number): number | undefined {
	let quote: "'" | '"' | undefined;
	let depth = 1;
	for (let index = open + 1; index < text.length; index += 1) {
		const char = text[index];
		if (quote === "'") {
			if (char === "'") quote = undefined;
			continue;
		}
		if (char === "\\" && quote !== "'") {
			index += 1;
			continue;
		}
		if (quote === '"' && char === '"') {
			quote = undefined;
			continue;
		}
		if (quote === undefined && (char === "'" || char === '"')) {
			quote = char;
			continue;
		}
		if (quote !== undefined) continue;
		if (char === "(") depth += 1;
		if (char === ")") {
			depth -= 1;
			if (depth === 0) return index;
		}
	}
	return undefined;
}

/** A file written from the shell: by a flag, by a writer command, or by a redirection onto a real file. */
function isEdit(head: string, words: readonly string[], text: string, options: ShapeOptions): boolean {
	const name = bare(head);
	const inPlace = IN_PLACE[name];
	if (inPlace !== undefined && words.slice(1).some((word) => inPlace.test(word))) return true;
	if (name === "awk" || name === "gawk") {
		const at = words.indexOf("-i");
		if (at > 0 && words[at + 1] === "inplace") return true;
		if (words.slice(1).some((word) => word === "-iinplace" || word === "-i=inplace")) return true;
	}
	const writes = (word: string): boolean => !isDevice(word) && !word.startsWith("&") && !(options.temporary?.(word) ?? false);
	if (WRITERS.has(name)) return words.slice(1).some((word) => !word.startsWith("-") && writes(word));
	if (name === "dd" && words.some((word) => word.startsWith("of=") && writes(word.slice(3)))) return true;
	return redirectTargets(text).some(writes);
}

/**
 * A recursive walker pointed at a whole disk: `find / -name x`, `du -sh /`, `ls -R /`, `grep -rn x /`.
 *
 * Three questions, in this order: is the command a walker at all; does the command already bound the
 * walk; and is a bare root among its paths. The middle question is the whole design, because the bound
 * has to be in the command — the walk starts before a single line of output could be read, which is why
 * the nine-minute `find /` could not be stopped by the `| head` on the end of it.
 */
function isWalk(head: string, words: readonly string[]): boolean {
	const name = bare(head);
	const bounds = WALKERS[name];
	const recursive = RECURSIVE[name];
	if (bounds === undefined && recursive === undefined) return false;
	const args = words.slice(1);
	// `ls` and `grep` read one directory until a flag says otherwise, so without it there is no walk.
	if (recursive !== undefined && !args.some((word) => recursive.test(word))) return false;
	if (bounds !== undefined && args.some((word) => bounds.some((bound) => bounding(word, bound)))) return false;
	return pathsOf(name, args).some((word) => WHOLE_DISK.has(word) || HOME_ROOT.test(word));
}

/**
 * Whether a word bounds the walk: the flag itself, `--flag=value`, or a short flag inside a bundle.
 *
 * `du -sx` is `du -s -x`, and a bound that only reads `-x` on its own would refuse a bounded walk.
 */
function bounding(word: string, flag: string): boolean {
	if (word === flag || word.startsWith(`${flag}=`)) return true;
	return flag.length === 2 && /^-[a-zA-Z]+$/.test(word) && word.includes(flag.slice(1));
}

/**
 * The words a root can be read from.
 *
 * `grep`'s pattern is the first word that is not a flag, and it is text rather than a path: a search
 * for `/` is a search, so that word is dropped before the roots are read.
 */
function pathsOf(name: string, args: readonly string[]): readonly string[] {
	if (name !== "grep") return args;
	const at = args.findIndex((word) => !word.startsWith("-"));
	return at < 0 ? args : [...args.slice(0, at), ...args.slice(at + 1)];
}

/** An interpreter given a program: inline code, stdin, a heredoc, or a script that is not on disk. */
function isProgram(
	head: string,
	words: readonly string[],
	text: string,
	piped: boolean,
	options: ShapeOptions,
): boolean {
	const name = bare(head);
	const flags = CODE_FLAGS[name];
	if (flags === undefined) return false;
	const args = words.slice(1);
	if (args.some((arg) => flags.some((flag) => usesCodeFlag(arg, flag)))) return true;
	if (BUNDLED.has(name) && args.some((arg) => /^-{1,2}[a-zA-Z]*[eE][a-zA-Z]*$/.test(arg))) return true;
	if (args.some((arg) => STDIN.has(arg))) return true;
	// A heredoc marker in this segment means the program arrives on stdin, whichever flag says so.
	if (/<<-?\s*['"]?[A-Za-z_]/.test(text)) return true;
	if (args.includes("-m")) return false;
	if (name === "bun" && (args[0] === "run" || args[0] === "test")) return false;
	const script = scriptOf(name, args);
	if (script === undefined) return piped;
	return !(options.exists?.(script) ?? false);
}

/** Whether a word carries a code flag, including an attached value (`-c…`, `--eval=…`). */
function usesCodeFlag(arg: string, flag: string): boolean {
	if (arg === flag) return true;
	if (flag.startsWith("--")) return arg.startsWith(`${flag}=`);
	return /^-[A-Za-z]$/.test(flag) && arg.startsWith(flag) && arg.length > flag.length;
}

/** The file an interpreter was pointed at, when it names one. */
function scriptOf(name: string, args: readonly string[]): string | undefined {
	if (name === "bun") {
		const subcommand = args.find((arg) => !arg.startsWith("-"));
		if (subcommand !== undefined && BUN_SUBCOMMANDS.has(subcommand)) return undefined;
	}
	if (name !== "deno") return args.find((arg) => !arg.startsWith("-"));
	const at = args.indexOf("run");
	return args.slice(at + 1).find((arg) => !arg.startsWith("-"));
}

/** Every `>`/`>>` target in a segment, outside quotes; the stream a `2>` names is not the file. */
function redirectTargets(text: string): string[] {
	const targets: string[] = [];
	const chars = [...text];
	let quoted: string | undefined;
	for (let index = 0; index < chars.length; index += 1) {
		const char = chars[index];
		if (quoted !== undefined) {
			if (char === quoted) quoted = undefined;
			continue;
		}
		if (char === "'" || char === '"') {
			quoted = char;
			continue;
		}
		if (char !== ">") continue;
		let at = index + 1;
		while (chars[at] === ">") at += 1;
		while (chars[at] === " ") at += 1;
		const rest = chars.slice(at).join("");
		targets.push(rest.split(/[\s|;<>]/)[0] ?? "");
		index = at;
	}
	return targets;
}

/** A download piped into a shell or an interpreter: the segment after it is what runs the output. */
function isPiped(segments: readonly Segment[], index: number): boolean {
	if (segments[index].after !== "|") return false;
	const sink = segments[index + 1];
	if (sink === undefined) return false;
	const head = wordsOf(segments[index].text)[0];
	const target = wordsOf(sink.text)[0];
	if (head === undefined || target === undefined) return false;
	const name = bare(target);
	return FETCHERS.has(bare(head)) && (SHELLS.has(name) || name in CODE_FLAGS);
}

/** Whether something is being piped *into* this segment. */
function pipedIn(segments: readonly Segment[], index: number): boolean {
	return index > 0 && segments[index - 1].after === "|";
}

/** A package run without a version: `npx pkg@1.2.3` is a dependency; `npx pkg` is today's release. */
function isUnpinned(head: string, words: readonly string[]): boolean {
	const name = bare(head);
	const args = words.slice(1).filter((arg) => !arg.startsWith("-"));
	if (RUNNERS.has(name)) {
		const spec = args[0];
		return spec !== undefined && !pinned(spec);
	}
	const subcommand = args[0];
	if (subcommand === undefined || !RUNNER_SUBCOMMANDS.has(subcommand)) return false;
	if (!["bun", "pnpm", "yarn"].includes(name)) return false;
	const spec = args[1];
	return spec !== undefined && !pinned(spec);
}

/** Whether a package spec names its version, and so names a dependency rather than today's release. */
function pinned(spec: string): boolean {
	const version = spec.startsWith("@") ? /^@[^/]+\/[^@]+@(.+)$/.exec(spec)?.[1] : /^[^@]+@(.+)$/.exec(spec)?.[1];
	if (version === undefined) return false;
	return /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version);
}

/** Flags that take the next word, per special wrapper. */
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

/**
 * The command a wrapper is hiding, when one is: `env A=1 python3 -c …`, `sudo -u x node -e …`,
 * `sh -c '…'`, `eval "…"`, `timeout 5 …`, `xargs …`, `ssh host …`. A wrapper that hides
 * nothing is a command like any other.
 */
function unwrapped(text: string): string | undefined {
	const words = wordsOf(text);
	const first = words[0];
	if (first === undefined) return undefined;
	const special = specialWrapper(words);
	if (special !== undefined) return special;
	let index = 0;
	while (index < words.length) {
		if (!WRAPPERS.has(bare(words[index] ?? ""))) break;
		index += 1;
		// The wrapper's own flags and assignments: `sudo -u root`, `env A=1`, `nice -n 5`.
		while (index < words.length) {
			const word = words[index] ?? "";
			if (word.startsWith("-")) {
				index += ARG_FLAGS.has(word) ? 2 : 1;
				continue;
			}
			if (word.includes("=")) {
				index += 1;
				continue;
			}
			break;
		}
	}
	const inner = words.slice(index);
	const head = inner[0];
	if (head === undefined) return undefined;
	const name = bare(head);
	const rest = inner.slice(1);
	const opens = index > 0 || SHELLS.has(name) || name === "eval";
	if (!opens) return undefined;
	const body = name === "eval" ? rest.join(" ") : SHELLS.has(name) ? shellBody(rest) : [head, ...rest].join(" ");
	return body.trim() === "" ? undefined : body;
}

/** The body of `timeout`, `xargs` or `ssh`, after its own flags and fixed positional words. */
function specialWrapper(words: readonly string[]): string | undefined {
	const name = bare(words[0] ?? "");
	if (name === "timeout") {
		const afterOptions = skipOptions(words, 1, TIMEOUT_VALUE_FLAGS);
		return joinFrom(words, afterOptions + 1);
	}
	if (name === "xargs") return joinFrom(words, skipOptions(words, 1, XARGS_VALUE_FLAGS));
	if (name === "ssh") {
		const host = skipOptions(words, 1, SSH_VALUE_FLAGS);
		return joinFrom(words, host + 1);
	}
	return undefined;
}

/** The first word after a wrapper's leading options. */
function skipOptions(words: readonly string[], start: number, valueFlags: ReadonlySet<string>): number {
	let index = start;
	while (index < words.length && (words[index] ?? "").startsWith("-")) {
		index += valueFlags.has(words[index] ?? "") ? 2 : 1;
	}
	return index;
}

/** The words from `start` joined back into a command, or undefined when nothing is left. */
function joinFrom(words: readonly string[], start: number): string | undefined {
	if (start >= words.length) return undefined;
	const body = words.slice(start).join(" ");
	return body.trim() === "" ? undefined : body;
}

/** What `sh -c` was handed: everything after the flag, including a bundled `-lc`/`-ec`. */
function shellBody(rest: readonly string[]): string {
	const at = rest.findIndex((word) => word === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(word));
	return at < 0 ? "" : rest.slice(at + 1).join(" ");
}

/** The words of one segment, with quotes stripped: `-c 'a b'` is two words. */
export function wordsOf(segment: string): string[] {
	const words: string[] = [];
	let current = "";
	let quoted: string | undefined;
	let started = false;
	for (const char of segment) {
		if (quoted !== undefined) {
			if (char === quoted) quoted = undefined;
			else current += char;
			continue;
		}
		if (char === "'" || char === '"') {
			quoted = char;
			started = true;
			continue;
		}
		if (/\s/.test(char)) {
			if (started) words.push(current);
			current = "";
			started = false;
			continue;
		}
		current += char;
		started = true;
	}
	if (started) words.push(current);
	return words;
}

/** One line between separators, outside quotes, with the operator that closed it. */
export function segmentsOf(text: string): Segment[] {
	const segments: Segment[] = [];
	let current = "";
	let quoted: string | undefined;
	const push = (operator: string) => {
		if (current.trim() !== "") segments.push({ text: current.trim(), after: operator });
		current = "";
	};
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (quoted !== undefined) {
			current += char;
			if (char === quoted) quoted = undefined;
			continue;
		}
		if (char === "'" || char === '"') {
			quoted = char;
			current += char;
			continue;
		}
		const pair = text.slice(index, index + 2);
		if (pair === "&&" || pair === "||") {
			push(pair);
			index += 1;
			continue;
		}
		if (char === "|" || char === ";" || char === "\n") {
			push(char);
			continue;
		}
		// `2>&1` and `&> f` name a stream, not a second command.
		if (char === "&" && text[index - 1] !== ">" && text[index + 1] !== ">") {
			push(char);
			continue;
		}
		current += char;
	}
	push("");
	return segments;
}

/** The command with every heredoc body removed, so a document's text is never read as a command. */
export function stripHeredocs(command: string): string {
	const lines = command.split("\n");
	const kept: string[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		kept.push(lines[index]);
		const marker = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(lines[index])?.[1];
		if (marker === undefined) continue;
		let at = index + 1;
		while (at < lines.length && lines[at].trim() !== marker) at += 1;
		index = at;
	}
	return kept.join("\n");
}

/**
 * The command name without its path or its Windows executable suffix.
 *
 * `/usr/bin/python3` is `python3`, and so is `C:\Python\python.exe`: the name is what the tables
 * below are keyed on, and Windows spells the same program with a drive letter and a suffix. Both
 * separators are accepted on every platform — a POSIX name containing `\` is priced into this, and
 * it is worth it, because the alternative is a gate that a `.exe` walks around.
 */
export function bare(word: string): string {
	const name = word.split(/[\\/]/).pop() ?? word;
	return name.toLowerCase().replace(/\.(?:exe|com)$/, "");
}

/** The offending segment as one line, cut to {@link QUOTE_CHARS}. */
export function quote(text: string): string {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > QUOTE_CHARS ? line.slice(0, QUOTE_CHARS) : line;
}

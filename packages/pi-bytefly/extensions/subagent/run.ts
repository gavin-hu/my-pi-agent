/**
 * Running one subagent subprocess.
 *
 * Spawns `pi --mode json`, folds the JSON event stream into a `SingleResult`,
 * enforces the run's deadline, streams partial updates, and cleans up the temporary
 * system-prompt file. The process factory is injectable so tests can drive a
 * scripted child.
 */

import { spawn as nodeSpawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { getAgentDir, withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import { formatDuration } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ENV_GIT_READ_ONLY } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { defaultKillTree, type KillTreeFn, killChildTree, spawnOptions } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { type AgentConfig, BUILTIN_AGENTS, formatAgentList } from "./agents.ts";
import { buildAgentArgs, composeSystemPrompt, getPiInvocation } from "./invocation.ts";
import type { RunLog } from "./log.ts";
import { toSubagentStructured } from "./result.ts";
import { applyEvent, createResult, parseJsonLine } from "./stream.ts";
import type { DispatchDefaults, RunUpdateCallback, SingleResult, SpawnFn, SubagentDetails } from "./types.ts";

export interface RunOptions {
	/** Session cwd used when the caller supplies no per-task cwd. */
	defaultCwd: string;
	/** Model/thinking inherited when the built-in agent sets none. */
	defaults: DispatchDefaults;
	agentName: string;
	task: string;
	/** Original chain step task, before `{previous}` substitution; display only. */
	taskTemplate?: string;
	cwd?: string;
	/** Resolved agent pool; defaults to the built-ins when omitted. */
	agents?: readonly AgentConfig[];
	/** 1-based chain step, recorded on the result. */
	step?: number;
	/** Force the child to a read-only tool set (plan mode). */
	readOnly?: boolean;
	signal?: AbortSignal;
	onUpdate?: RunUpdateCallback;
	/** Builds the details payload for this mode from the current results. */
	makeDetails: (results: SingleResult[]) => SubagentDetails;
	/** Process factory; defaults to `node:child_process.spawn`. */
	spawn?: SpawnFn;
	/** Tree-kill seam; defaults to `lib/spawn.ts`'s, so a test can watch the signal instead. */
	killTree?: KillTreeFn;
	/** Per-run wall-clock limit in ms; `0` or absent disables it. */
	timeoutMs?: number;
	/** Grace before a killed child is escalated to SIGKILL; a test seam, not a setting. */
	escalationMs?: number;
	/** Return an aborted result instead of throwing; the abort-path tests drive it as a seam. */
	abortAsResult?: boolean;
}

/**
 * Environment marker on a delegated child: its own process reads it and refuses to delegate
 * further, so "a child does not delegate" is a property of the dispatcher rather than of any tool
 * list. It rides in the child's environment, which every descendant inherits, so depth costs
 * nothing to count.
 *
 * Named here beside the spawn that writes it, the way `job` keeps `STATUS_ENV` beside its own
 * child: only this extension reads it, so it is not one of `lib/env.ts`'s names, which exist
 * because extensions cannot import one another.
 */
export const CHILD_ENV = "PI_SUBAGENT_CHILD";

/**
 * What a child is told when it tries to delegate. Exported so the case that holds it asserts the
 * sentence the model receives rather than a prefix of it — the sentence is the whole refusal.
 */
export const CHILD_REFUSAL =
	"A delegated child cannot delegate further: do the work here, and name in your reply anything that needs a child of its own.";

/** Whether this process is a delegated child: the marker its parent wrote into its environment. */
function isDelegatedChild(): boolean {
	return process.env[CHILD_ENV] === "1";
}

/**
 * The prompt file a child is handed, and its directory.
 *
 * The directory is created first, so a write that fails has to take it back: the caller
 * learns the path only on success, and a temp directory left behind is a leak per attempt.
 */
async function writePromptToTempFile(agentName: string, prompt: string): Promise<{ dir: string; filePath: string }> {
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-"));
	const safeName = agentName.replace(/[^\w.-]+/g, "_");
	const filePath = path.join(dir, `prompt-${safeName}.md`);
	try {
		await withFileMutationQueue(filePath, async () => {
			await fs.promises.writeFile(filePath, prompt, { encoding: "utf-8", mode: 0o600 });
		});
	} catch (error) {
		await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
	return { dir, filePath };
}

interface SpawnOutcome {
	exitCode: number;
	aborted: boolean;
	timedOut: boolean;
}

/** How long a killed child has to exit before it is killed again, hard. */
const KILL_ESCALATION_MS = 5000;

/** Why a child is being killed; a timeout fails the run, an abort rejects the call. */
type KillReason = "abort" | "timeout";

interface SpawnContext {
	command: string;
	args: string[];
	cwd: string;
	/** Whether the child's git tool is narrowed to its reading verbs. */
	readOnly: boolean;
	/** Per-run wall-clock limit in ms; `0` disables it. */
	timeoutMs: number;
	/** Grace before SIGTERM escalates to SIGKILL. */
	escalationMs?: number;
	signal?: AbortSignal;
	result: SingleResult;
	/** The run's log, when one could be opened: everything the child prints is appended to it. */
	log?: RunLog;
	onEvent: () => void;
	spawn: SpawnFn;
	killTree: KillTreeFn;
}

/** Spawn the child, parse stdout line-by-line, and resolve when it closes. */
async function spawnAndCollect(context: SpawnContext): Promise<SpawnOutcome> {
	const { LineSplitter } = await import("./lines.ts");
	const { command, args, cwd, readOnly, timeoutMs, escalationMs, signal, result, log, onEvent, spawn, killTree } =
		context;
	return new Promise<SpawnOutcome>((resolve) => {
		// The child leads its own group, so the signals below reach whatever it started and not
		// only the `pi` pid: a build it launched would otherwise outlive the run.
		// The child's own environment plus the marker: merging rather than replacing, so a variable the
		// parent already has (a proxy, a token, `PI_WORKTREE_ROOT`) still reaches it.
		const env = {
			...process.env,
			[CHILD_ENV]: "1",
			...(readOnly ? { [ENV_GIT_READ_ONLY]: "1" } : {}),
		};
		const proc = spawn(command, args, spawnOptions({ cwd, shell: false, env }));
		const splitter = new LineSplitter();
		let settled = false;
		let abortRequested = false;
		let timedOut = false;

		let killTimer: ReturnType<typeof setTimeout> | undefined;
		let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

		const signalTree = (sig: NodeJS.Signals) => {
			try {
				killChildTree(proc, sig, killTree);
			} catch {
				// Best-effort: the child may already be gone, or not be ours to signal.
			}
		};

		const kill = (reason: KillReason) => {
			if (settled) return;
			if (reason === "abort") abortRequested = true;
			else {
				timedOut = true;
				result.timedOut = true;
			}
			signalTree("SIGTERM");
			// `proc.killed` only says a signal was sent, so a child that ignores SIGTERM is alive
			// with it set — liveness here is this call's own `settled`, set when `close` fires.
			if (killTimer) clearTimeout(killTimer);
			killTimer = setTimeout(() => {
				killTimer = undefined;
				if (!settled) signalTree("SIGKILL");
			}, escalationMs ?? KILL_ESCALATION_MS);
			killTimer.unref();
		};
		const onAbort = () => kill("abort");

		const finish = (exitCode: number) => {
			if (settled) return;
			settled = true;
			if (signal) signal.removeEventListener("abort", onAbort);
			if (killTimer) clearTimeout(killTimer);
			if (timeoutTimer) clearTimeout(timeoutTimer);
			for (const line of splitter.flush()) {
				if (line.trim()) processLine(line);
				// The flush carries the stream's last line, which a writer only in the data
				// handler would lose; the file is line-shaped either way.
				log?.write(`${line}\n`);
			}
			resolve({ exitCode, aborted: abortRequested, timedOut });
		};

		const processLine = (line: string) => {
			const event = parseJsonLine(line);
			if (event && applyEvent(result, event)) onEvent();
		};

		proc.stdout?.on("data", (chunk) => {
			// The splitter holds the final partial line for the close handler. The log takes every
			// finished line here, not in `processLine`: something the child printed that is not JSON
			// is still part of the stream a person replays.
			for (const line of splitter.push(chunk)) {
				log?.write(`${line}\n`);
				processLine(line);
			}
		});

		proc.stderr?.on("data", (chunk) => {
			const text = chunk.toString();
			result.stderr += text;
			// Prefixed, so a reader of the file can tell which stream a line came from.
			log?.write(`[stderr] ${text}`);
		});

		proc.on("close", (code, signal) => {
			// A signal-terminated child has `code === null`; without this it would be
			// read as exit 0 and reported as a success with no output.
			if (code === null && signal) {
				result.stderr = result.stderr || `Terminated by ${signal}`;
				finish(1);
				return;
			}
			finish(code ?? 0);
		});
		proc.on("error", (error) => {
			result.stderr = String(error);
			finish(1);
		});

		if (signal) {
			if (signal.aborted) onAbort();
			else signal.addEventListener("abort", onAbort, { once: true });
		}
		if (timeoutMs > 0) {
			timeoutTimer = setTimeout(() => kill("timeout"), timeoutMs);
			timeoutTimer.unref();
		}
	});
}

/**
 * Run one subagent to completion.
 *
 * Never throws for a missing agent or a failing subprocess; those come back as
 * a `SingleResult` with a non-zero exit code. Throws only when the caller
 * aborts a run that had started.
 */
export async function runSingleAgent(options: RunOptions): Promise<SingleResult> {
	const spawn = options.spawn ?? nodeSpawn;
	const killTree = options.killTree ?? defaultKillTree;
	const pool = options.agents ?? BUILTIN_AGENTS;
	const agent = pool.find((candidate) => candidate.name === options.agentName);

	const result = createResult(options.agentName, options.task, {
		agentSource: agent?.source ?? "unknown",
		taskTemplate: options.taskTemplate,
		step: options.step,
		startedAt: Date.now(),
	});

	// Before an unknown agent is reported, because the rule is about this process rather than about
	// the agent named: a child told it named an unknown agent would go looking for a better one.
	if (isDelegatedChild()) {
		result.exitCode = 1;
		result.finishedAt = Date.now();
		result.errorMessage = CHILD_REFUSAL;
		result.stderr = CHILD_REFUSAL;
		return result;
	}

	if (!agent) {
		result.exitCode = 1;
		result.finishedAt = Date.now();
		result.stderr = `Unknown agent: "${options.agentName}". Available agents: ${formatAgentList(pool)}.`;
		return result;
	}

	const emit = () => {
		const details = options.makeDetails([result]);
		options.onUpdate?.({ content: [], details, structuredContent: toSubagentStructured(details) }, result);
	};

	const timeoutMs = options.timeoutMs ?? 0;
	if (timeoutMs > 0) result.timeoutMs = timeoutMs;
	// The root resolved once: `resolve` is not the identity on every platform (a drive-less `/repo`
	// becomes `C:\repo` on Windows), so a comparison against a second `resolve` of the raw value
	// answers about the spelling rather than about the directory.
	const rootCwd = path.resolve(options.defaultCwd);
	let runCwd = rootCwd;

	let tempDir: string | null = null;
	let tempPath: string | null = null;
	let log: RunLog | undefined;

	try {
		const systemPrompt = composeSystemPrompt(agent.systemPrompt, options.readOnly === true);
		if (systemPrompt.trim()) {
			try {
				const tmp = await writePromptToTempFile(agent.name, systemPrompt);
				tempDir = tmp.dir;
				tempPath = tmp.filePath;
			} catch (error) {
				// A full or unwritable TMPDIR fails this run, not the chain that asked for it.
				result.exitCode = 1;
				result.finishedAt = Date.now();
				result.errorMessage = `Could not write the agent's prompt: ${error instanceof Error ? error.message : String(error)}`;
				result.stderr = result.errorMessage;
				return result;
			}
		}

		const args = buildAgentArgs(agent, options.task, options.defaults, tempPath, options.readOnly === true);
		const invocation = getPiInvocation(args);
		runCwd = options.cwd ? path.resolve(rootCwd, options.cwd) : rootCwd;
		// The block prints a task's own directory beside it, so the record keeps the fact. Recorded
		// only when it differs: a run at the session's root names nothing the block's default does not.
		if (runCwd !== rootCwd) result.cwd = runCwd;
		// Deferred like the splitter, so a session that never delegates does not pay for the log at
		// registration. Opened before the spawn, because the child's first line waits for nothing.
		const { openRunLog } = await import("./log.ts");
		log = openRunLog(getAgentDir(), String(result.startedAt ?? Date.now()));
		const outcome = await spawnAndCollect({
			command: invocation.command,
			args: invocation.args,
			cwd: runCwd,
			readOnly: options.readOnly === true,
			timeoutMs,
			escalationMs: options.escalationMs,
			signal: options.signal,
			result,
			log,
			onEvent: emit,
			spawn,
			killTree,
		});

		result.exitCode = outcome.timedOut || outcome.aborted ? 1 : outcome.exitCode;
		result.finishedAt = Date.now();
		// A deadline fails the run rather than rejecting it: a chain then stops at
		// this step and reports why, instead of discarding the steps already done.
		if (outcome.timedOut) result.errorMessage = `Timed out after ${formatDuration(timeoutMs)}`;
		if (outcome.aborted) {
			if (options.abortAsResult) {
				result.stopReason = "aborted";
				result.errorMessage = "Aborted";
				return result;
			}
			// The partial result travels on the error: the run spent tokens before the abort, and
			// the caller's accounting publishes what the child reached rather than nothing.
			throw Object.assign(new Error("Subagent was aborted"), { result });
		}
		return result;
	} finally {
		if (log) {
			log.close();
			// Set here rather than on the way out, so a run that fails or aborts still names its file.
			result.logPath = log.path;
			result.logTruncated = log.truncated;
		}
		if (tempPath) {
			try {
				fs.unlinkSync(tempPath);
			} catch {
				/* ignore */
			}
		}
		if (tempDir) {
			try {
				fs.rmdirSync(tempDir);
			} catch {
				/* ignore */
			}
		}
	}
}

/**
 * subagent — delegate tasks to specialized subagents.
 *
 * Each invocation spawns a separate `pi --mode json` process, giving the
 * subagent an isolated context window. Three modes are supported: `single`
 * (one agent + task), `parallel` (independent tasks with bounded concurrency),
 * and `chain` (sequential steps, with `{previous}` replaced by the prior
 * output).
 *
 * Agents are the built-ins in `agents.ts` plus optional user agents loaded from
 * `<agent-dir>/agents` and project agents from the nearest `.pi/agents`; the
 * `agentScope` parameter decides which external directories are consulted.
 * Subagents inherit the dispatching session's model and thinking level.
 *
 * Load with:  pi --extension ./extensions/subagent
 */

import { createBackgroundSurface } from "./surface.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled, resolveEffectiveCwd } from "../../lib/host/env.ts";
import { failedResult, textResult } from "../../lib/host/tool-result.ts";
import {
	type AgentConfig,
	type AgentScope,
	BUILTIN_AGENTS,
	discoverAgents,
	formatAgentList,
	formatAgentNames,
} from "./agents.ts";
import { loadSubagentConfig, type SubagentConfig } from "./config.ts";
import { runChainMode, runParallelMode, runSingleMode, type ModeContext } from "./orchestrate.ts";
import { renderSubagentCall, renderSubagentResult } from "./render.ts";
import { SUBAGENT_FINISHED_CHANNEL } from "../../lib/host/events.ts";
import { finishedEvent } from "./accounting.ts";
import { runSingleAgent, type RunOptions } from "./run.ts";
import { MAX_LIVE_CHILDREN, SubagentParams, resolveMode, type SubagentArgs } from "./schema.ts";
import type { DispatchDefaults, SingleResult, SubagentDetails } from "./types.ts";

export const TOOL_NAME = "subagent";

/** Overridable runner, so tests can drive the three modes without spawning. */
interface SubagentDeps {
	run?: (options: RunOptions) => Promise<SingleResult>;
}

const AGENT_NAMES = formatAgentNames(BUILTIN_AGENTS);

const DESCRIPTION = [
	"Delegate tasks to specialized subagents with isolated context windows.",
	"Provide exactly one mode — single (`agent` + `task`), parallel (`tasks`), or chain (sequential, `{previous}` placeholder).",
	"Each runs in its own process, inheriting the current model and thinking level.",
	"A single run can start in the background (`background: true`) and is managed with `/agents`.",
	`Built-in agents: ${AGENT_NAMES}.`,
].join(" ");

const GUIDELINES = [
	"Use `subagent` for broad codebase exploration, parallel research, or isolated implementation work that would bloat the main context.",
	"Prefer `explorer` first when another agent would otherwise re-read many files, then pass its output to `planner` or `worker`.",
	"Run independent tasks with `tasks` (max 8, up to 4 at once); use `chain` only when each step needs the previous step's output.",
	"Use `background: true` only for one long task you will collect from `/agents`.",
	"Project-local agents are repository-controlled and load only when `agentScope` includes them; an untrusted project requires confirmation.",
];

/** Names referenced by a call, across all three modes. */
function requestedAgentNames(args: SubagentArgs): string[] {
	const names = new Set<string>();
	if (args.chain) for (const step of args.chain) names.add(step.agent);
	if (args.tasks) for (const task of args.tasks) names.add(task.agent);
	if (args.agent) names.add(args.agent);
	return Array.from(names);
}

export default function subagent(pi: ExtensionAPI, deps: SubagentDeps = {}): void {
	if (!isExtensionEnabled("subagent")) return;
	const runner = deps.run ?? runSingleAgent;
	// Read once per session; a call that arrives before `session_start` reads the
	// same files lazily, so the two paths cannot disagree.
	let settings: SubagentConfig | undefined;
	/**
	 * Children this session has in flight from tool calls, reserved by the call that plans
	 * them. Sibling calls run in parallel and each caps only its own concurrency, so the
	 * session's total is bounded here; `backgroundMax` counts the background board apart.
	 * One per factory, never reset on a new transcript: the call's own `finally` releases
	 * what it reserved, and a reset would release children that are still running.
	 */
	let inFlight = 0;

	/** Read the config on the frame, as the call path does when it arrives first. */
	const startSession = (ctx: ExtensionContext): void => {
		settings = loadSubagentConfig(ctx.cwd);
	};

	/**
	 * Account for each finished child, then hand the result on unchanged.
	 *
	 * Every mode (`single`, `parallel` per task, `chain` per step) calls this once
	 * per child, so one wrapper reports each run exactly once. The emit is guarded:
	 * a bus listener that throws must not fail a delegation that already ran.
	 */
	const publish = (result: SingleResult): void => {
		const event = finishedEvent(result);
		if (!event) return;
		try {
			pi.events.emit(SUBAGENT_FINISHED_CHANNEL, event);
		} catch {
			// Accounting is best-effort; the run's own result is what matters.
		}
	};
	const run = async (options: RunOptions): Promise<SingleResult> => {
		let result: SingleResult;
		try {
			result = await runner(options);
		} catch (error) {
			// An aborted child throws, but it may have spent tokens first: the partial result on
			// the error is what keeps the delegated ledger honest before the abort is rethrown.
			const partial = (error as { result?: SingleResult }).result;
			if (partial) publish(partial);
			throw error;
		}
		publish(result);
		return result;
	};

	// The background surface is registered here and built on first use: `/agents` has to exist
	// in Pi's palette from load, while the runtime, the board and the chip are paid for only by
	// a session that backgrounds a run.
	const surface = createBackgroundSurface(pi);
	surface.register();

	pi.on("session_start", (_event, ctx) => {
		surface.start(ctx);
		startSession(ctx);
	});
	pi.on("session_shutdown", () => surface.shutdown());

	pi.registerTool({
		name: TOOL_NAME,
		label: "Subagent",
		description: DESCRIPTION,
		promptSnippet: "Delegate a task to a specialized subagent with an isolated context window.",
		promptGuidelines: GUIDELINES,
		parameters: SubagentParams,
		// Deliberately no `executionMode`: sibling subagent calls are independent
		// (each spawns its own child process), so they stay parallel by default.
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const args = params as SubagentArgs;
			// A subagent is a fresh process and may not load the worktree extension, so
			// it must start in the active worktree root itself rather than the parent's
			// recorded cwd (Pi has no mutable session cwd).
			const root = resolveEffectiveCwd(ctx.cwd);
			const defaults: DispatchDefaults = {
				model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
				thinkingLevel: ctx.thinkingLevel,
			};

			const resolution = resolveMode(args);
			if ("error" in resolution) {
				const roster = discoverAgents(root, args.agentScope ?? "user").agents;
				return textResult(`${resolution.error} Available agents: ${formatAgentList(roster)}`, {
					mode: "single",
					results: [],
				} satisfies SubagentDetails);
			}

			const mode = resolution.mode;
			const agentScope: AgentScope = args.agentScope ?? "user";
			const discovery = discoverAgents(root, agentScope);
			const agents = discovery.agents;
			const requestedTotal = args.chain?.length ?? args.tasks?.length ?? 1;
			const config = settings ?? loadSubagentConfig(ctx.cwd);
			const makeDetails = (results: SingleResult[]): SubagentDetails => ({
				mode,
				results,
				total: requestedTotal,
				agentScope,
				projectAgentsDir: discovery.projectAgentsDir,
				readOnly: args.readOnly === true,
			});

			// Project agents are repository-controlled. This gate is driven only by the
			// project's trusted state — the model cannot opt out of it.
			if (agentScope !== "user" && !ctx.isProjectTrusted()) {
				const projectAgents = requestedAgentNames(args)
					.map((name) => agents.find((candidate) => candidate.name === name))
					.filter((agent): agent is AgentConfig => agent?.source === "project");
				if (projectAgents.length > 0) {
					if (!ctx.hasUI) {
						return textResult(
							"Refusing to run project-local agents without confirmation. " +
								'Trust the project or use agentScope: "user".',
							makeDetails([]),
						);
					}
					const names = projectAgents.map((agent) => agent.name).join(", ");
					const dir = discovery.projectAgentsDir ?? "(unknown)";
					const approved = await ctx.ui.confirm(
						"Run project-local agents?",
						`Agents: ${names}\nSource: ${dir}\n\nProject agents are repo-controlled. Only continue for trusted repositories.`,
					);
					if (!approved) {
						return textResult("Canceled: project-local agents not approved.", makeDetails([]));
					}
				}
			}

			if (args.background) {
				if (mode !== "single") {
					return failedResult("`background` supports single mode only.", makeDetails([]));
				}
				if (!agents.some((candidate) => candidate.name === args.agent)) {
					return failedResult(
						`Unknown agent: "${args.agent ?? ""}". Available agents: ${formatAgentList(agents)}`,
						makeDetails([]),
					);
				}
				const started = await surface.startRun(
					{
						agent: args.agent ?? "",
						task: args.task ?? "",
						cwd: args.cwd,
						readOnly: args.readOnly,
					},
					ctx.sessionManager.getBranch(),
					{
						run,
						agents,
						defaults,
						defaultCwd: root,
						timeoutMs: config.timeoutMs,
						backgroundMax: config.backgroundMax,
					},
					ctx,
				);
				if (!started.ok) {
					return failedResult(started.error, makeDetails([]));
				}
				return textResult(
					`Started ${started.run.agent} as ${started.run.id} in the background. Use /agents to inspect, collect, or cancel it.`,
					{
						...makeDetails([]),
						background: {
							runId: started.run.id,
							agent: started.run.agent,
							task: started.run.task,
							cwd: started.run.cwd,
							startedAt: started.run.startedAt,
						},
					} satisfies SubagentDetails,
				);
			}

			const context: ModeContext = {
				run,
				args,
				defaults,
				defaultCwd: root,
				signal,
				onUpdate,
				makeDetails,
				agents,
				timeoutMs: config.timeoutMs,
			};

			// A call is refused whole rather than half-run, and it reserves what it *plans*:
			// a batch of 8 holds all eight even though only MAX_CONCURRENCY of them run at
			// once, so a second call waits instead of doubling the pool.
			const planned = mode === "parallel" ? (args.tasks?.length ?? 1) : 1;
			if (inFlight + planned > MAX_LIVE_CHILDREN) {
				return failedResult(
					`Too many delegated children: ${inFlight} in flight, this call plans ${planned}, the session runs at most ${MAX_LIVE_CHILDREN}. Wait for one to finish.`,
					makeDetails([]),
				);
			}
			inFlight += planned;
			try {
				// `await` inside the `try`, not a bare `return`: a bare return would evaluate the
				// promise, run the `finally` at once, and free slots the children still occupy.
				if (mode === "chain" && args.chain) return await runChainMode(context);
				if (mode === "parallel" && args.tasks) return await runParallelMode(context);
				return await runSingleMode(context);
			} finally {
				inFlight -= planned;
			}
		},

		renderCall(args, theme, context) {
			return renderSubagentCall(args, theme, {
				cwd: context.cwd,
				lastComponent: context.lastComponent,
			});
		},

		renderResult(result, options, theme, context) {
			return renderSubagentResult(result, options, theme, context);
		},
	});
}

/**
 * subagent — delegate tasks to specialized subagents.
 *
 * Each invocation spawns a separate `pi --mode json` process, giving the
 * subagent an isolated context window. Two shapes are supported: `single`
 * (one agent + task), and `workflow` (a declared DAG: `steps[]` with `from`
 * ordering, `when` guarding, and `items` fanning out over an array a parent's
 * JSON reply held). A batch of independent runs and a chain are the same graph
 * with no `from` and with one — there is no separate shape for either (#1695).
 *
 * Agents are the built-ins in `agents.ts` plus optional user agents loaded from
 * `<agent-dir>/agents` and project agents from the nearest `.pi/agents`; the
 * `agentScope` parameter decides which external directories are consulted.
 * Subagents inherit the dispatching session's model and thinking level.
 *
 * Load with:  pi --extension ./extensions/subagent
 */

import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { SUBAGENT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { failedResult as toolFailedResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import {
	type AgentConfig,
	type AgentScope,
	BUILTIN_AGENTS,
	discoverAgents,
	formatAgentList,
	formatAgentNames,
} from "./agents.ts";
import { loadSubagentConfig, type SubagentConfig } from "./config.ts";
import { createLiveChildren } from "./live.ts";
import { runSingleMode, runWorkflowMode, type ModeContext } from "./orchestrate.ts";
import { renderSubagentCall, renderSubagentResult } from "./render.ts";
import { SubagentToolResult, toSubagentStructured } from "./result.ts";
import { SUBAGENT_FINISHED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { finishedEvent } from "./accounting.ts";
import { runSingleAgent, type RunOptions } from "./run.ts";
import { SubagentParams, resolveMode, type SubagentArgs } from "./schema.ts";
import { toRecord } from "./stream.ts";
import type { DispatchDefaults, RunRecord, SingleResult, SubagentDetails } from "./types.ts";
import { planGraph, plannedConcurrency, type PlannedGraph } from "./workflow.ts";

export const TOOL_NAME = SUBAGENT_TOOL;

/** Overridable runner, so tests can drive the shapes without spawning. */
interface SubagentDeps {
	run?: (options: RunOptions) => Promise<SingleResult>;
}

/** A failed subagent result: error text plus its structured mirror. */
function failedResult(text: string, details: SubagentDetails) {
	const full: SubagentDetails = { ...details, error: text };
	return toolFailedResult(text, full, toSubagentStructured(full));
}

const AGENT_NAMES = formatAgentNames(BUILTIN_AGENTS);

const DESCRIPTION = [
	"Delegate tasks to specialized subagents with isolated context windows.",
	"Provide exactly one mode — `agent`+`task`, or `steps`.",
	"Each runs in its own process, inheriting the current model and thinking level unless the agent defines its own model.",
	`Built-in agents: ${AGENT_NAMES}.`,
].join(" ");

const GUIDELINES = [
	"Use `subagent` for isolated implementation work or research, when a search spans several unknown files, or when repeated reads would bloat this context; a single grep/read stays local.",
	"Prefer `explorer` first, treating its reply as pointers: read the ranges it names, don't re-read what it read, then pass findings to `planner` or `worker`.",
	"Use `steps` for more than one run: independent roots batch at 4 at once.",
	"When a step's reply feeds `when`, `items` or `{id.field}`, ask it for a bare JSON object only.",
	"Project-local agents are repository-controlled and load only when `agentScope` includes them; an untrusted project requires confirmation.",
	"Pass `readOnly: true` when the child should only investigate; it gets no shell or network tools.",
];

/** Names referenced by a call, across both shapes. */
function requestedAgentNames(args: SubagentArgs): string[] {
	const names = new Set<string>();
	if (args.steps) for (const step of args.steps) names.add(step.agent);
	if (args.agent) names.add(args.agent);
	return Array.from(names);
}

export default function subagent(pi: ExtensionAPI, deps: SubagentDeps = {}): void {
	if (!isExtensionEnabled("subagent")) return;
	const runner = deps.run ?? runSingleAgent;
	// Read once per session; a call that arrives before `session_start` reads the
	// same files lazily, so the two paths cannot disagree.
	let settings: SubagentConfig | undefined;
	const live = createLiveChildren();

	/** Read the config on the frame, as the call path does when it arrives first. */
	const startSession = (ctx: ExtensionContext): void => {
		settings = loadSubagentConfig(ctx.cwd);
	};

	/**
	 * Account for each finished child, then hand the result on unchanged.
	 *
	 * Both shapes (`single` once, a workflow once per run) call this once per
	 * child, so one wrapper reports each run exactly once. The emit is guarded:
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

	pi.on("session_start", (_event, ctx) => {
		startSession(ctx);
		// The logs a session never opened still age out: the pass is deferred and nothing is
		// reported, because a start must not wait on a directory it may not need.
		void import("./prune.ts").then((prune) => prune.sweepQuietly(getAgentDir())).catch(() => undefined);
	});

	// A child leads its own process group, so nothing else stops it holding the turn of a
	// session that is gone: the pool is the one record of what to abort.
	pi.on("session_shutdown", () => live.abortAll());

	pi.registerTool({
		name: TOOL_NAME,
		label: "Subagent",
		description: DESCRIPTION,
		promptSnippet: "Delegate a task to a specialized subagent with an isolated context window.",
		promptGuidelines: GUIDELINES,
		parameters: SubagentParams,
		outputSchema: SubagentToolResult,
		// Deliberately no `executionMode`: sibling subagent calls are independent
		// (each spawns its own child process), so they stay parallel by default.
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const args = (params ?? {}) as SubagentArgs;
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
				return failedResult(`${resolution.error} Available agents: ${formatAgentList(roster)}`, {
					mode: "single",
					results: [],
				} satisfies SubagentDetails);
			}

			const mode = resolution.mode;
			// A cycle is only visible in the graph, so it is refused here — before anything is
			// reserved — and the call gets a sentence rather than a block with no rows in it.
			let workflow: PlannedGraph | undefined;
			if (mode === "workflow") {
				const planned = planGraph(args.steps ?? []);
				if ("error" in planned) {
					return failedResult(planned.error, { mode: "single", results: [] } satisfies SubagentDetails);
				}
				workflow = planned.graph;
			}
			const agentScope: AgentScope = args.agentScope ?? "user";
			const discovery = discoverAgents(root, agentScope);
			const agents = discovery.agents;
			const requestedTotal = args.steps?.length ?? 1;
			const config = settings ?? loadSubagentConfig(ctx.cwd);
			// A finished result is immutable, so its record is projected once per call; only the
			// running child(ren) are re-projected as their stream grows.
			const records = new WeakMap<SingleResult, RunRecord>();
			const recordOf = (result: SingleResult): RunRecord => {
				const cached = records.get(result);
				if (cached !== undefined) return cached;
				const record = toRecord(result);
				if (result.finishedAt !== undefined) records.set(result, record);
				return record;
			};
			const makeDetails = (results: SingleResult[]): SubagentDetails => ({
				mode,
				results: results.map(recordOf),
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
						return failedResult(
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
						return failedResult("Canceled: project-local agents not approved.", makeDetails([]));
					}
				}
			}

			// A call is refused whole rather than half-run, and it reserves what it *plans*:
			// a graph holds its widest wave (within its concurrency and run budget), and a single
			// run holds one, so a short graph does not claim the pool's whole worst case.
			const planned = mode === "workflow" && workflow ? plannedConcurrency(workflow, args.budget) : 1;
			const refusal = live.plan(planned);
			if (refusal) return failedResult(refusal, makeDetails([]));

			const child = live.open(signal);
			const context: ModeContext = {
				run,
				args,
				defaults,
				defaultCwd: root,
				signal: child.signal,
				onUpdate,
				makeDetails,
				agents,
				timeoutMs: config.timeoutMs,
			};

			try {
				// `await` inside the `try`, not a bare `return`: a bare return would evaluate the
				// promise, run the `finally` at once, and free slots the children still occupy.
				if (mode === "workflow" && workflow) return await runWorkflowMode(context, workflow);
				return await runSingleMode(context);
			} finally {
				child.close();
				live.settle(planned);
			}
		},

		renderCall(args, theme, context) {
			return renderSubagentCall(args, theme, {
				cwd: context.cwd,
				argsComplete: context.argsComplete,
				lastComponent: context.lastComponent,
			});
		},

		renderResult(result, options, theme, context) {
			return renderSubagentResult(result, options, theme, context);
		},
	});
}

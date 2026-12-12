/**
 * Plan mode in the gallery: entering it, writing the plan, and leaving it — one
 * block per action of the folded `plan` tool.
 *
 * The fixtures carry a stored plan and its reviewed steps, so the blocks show
 * the document a session actually reads.
 */

import type {
	EnterPlanModeDetails,
	ExitPlanModeDetails,
	PresentDetails,
	WritePlanDetails,
} from "@gavin-hu/pi-bytefly/extensions/plan/types.ts";
import { repoStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import type { ToolFixture } from "./types.ts";

/**
 * The plan store the fixture's plan lives in: the fake home, and this fixture's repository id.
 *
 * The `write` action saves into `<agent-dir>/repos/<id>/plans`, which is `repoStoreDir`'s shape; the
 * flat `<agent-dir>/plans/<key>` it replaced is the one this line used to name, and nothing writes it.
 */
const PLANS = repoStoreDir("/home/u/.pi/agent", "8872d3adda0e", "plans");

/** The plan's file name: stamped and slugged the way the store names one. */
const PLAN_PATH = `${PLANS}/2026-10-29-1015-add-rate-limiting.md`;

/** How the tool shows a plan: `~`-shortened, which is `shortenPath`'s rule for this fake home. */
const shown = (path: string): string => path.replace("/home/u", "~");

const ENTERED: EnterPlanModeDetails = { action: "enter", entered: true };

const WRITTEN: WritePlanDetails = {
	action: "write",
	path: PLAN_PATH,
	relativePath: shown(PLAN_PATH),
	bytes: 2140,
};

const APPROVED: PresentDetails = {
	action: "present",
	answer: "approved",
	signed: true,
	planPath: PLAN_PATH,
	relativePath: shown(PLAN_PATH),
	plan: [
		"# Add rate limiting",
		"",
		"## Goal",
		"Cap public API traffic per client to avoid overload.",
		"",
		"## Steps",
		"- [ ] Add a token-bucket limiter",
		"- [ ] Wire it into the API middleware",
		"- [ ] Add tests for burst and sustained rates",
	].join("\n"),
};

const EXITED: ExitPlanModeDetails = { action: "exit", exited: true };

/** One entry per action of the `plan` tool, in gallery order. */
export const PLAN_FIXTURES: ToolFixture[] = [
	{
		name: "plan",
		group: "package",
		label: "plan mode entered",
		args: { action: "enter" },
		result: { content: [{ type: "text", text: "You are now in plan mode." }], details: ENTERED },
	},
	{
		name: "plan-write",
		tool: "plan",
		group: "package",
		label: "a saved plan",
		// The saved path is the row's identity: a middle clip keeps its tail from where the head
		// cuts, so the file is still named at 40 columns (#738).
		identity: "rate-limiting.md",
		args: { action: "write", title: "Add rate limiting", content: "# Add rate limiting\n" },
		result: {
			content: [{ type: "text", text: `Wrote the plan to ${shown(PLAN_PATH)}` }],
			details: WRITTEN,
		},
	},
	{
		name: "plan-exit",
		tool: "plan",
		group: "package",
		label: "an approved plan",
		identity: "rate-limiting.md",
		args: { action: "present", file: PLAN_PATH },
		result: {
			content: [{ type: "text", text: "Plan approved. Plan mode is off and write access is restored." }],
			details: APPROVED,
		},
	},
	{
		name: "plan-cancel",
		tool: "plan",
		group: "package",
		label: "plan mode left without approval",
		args: { action: "cancel" },
		result: {
			content: [{ type: "text", text: "Plan mode is off and write access is restored." }],
			details: EXITED,
		},
	},
];

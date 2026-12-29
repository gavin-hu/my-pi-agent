/**
 * `/capability explain <command>`: what a command's effects are, which profile decides, and why.
 *
 * The explanation runs the same extractor and profile mode the gate runs, without executing the
 * command. It is the readable half of a decision: the effect atoms, the tier, the clause and the rule
 * that supplied it.
 */

import { atomLabel, type EffectAtom } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import type { Verdict } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { capabilityMode, type CapabilityProfileOptions } from "./profile.ts";
import { effectsOf } from "./shell/effects.ts";
import { existsIn, scopeResolver } from "./shell/scope.ts";

/** What `explain` needs: the profile options and the shell grammar the command is written in. */
export interface ExplainOptions extends CapabilityProfileOptions {
	shell?: "posix" | "powershell" | "cmd";
}

/** One explanation: the atoms the walker read and the verdict the profile returned. */
export interface Explanation {
	profile: CapabilityProfileOptions["profile"];
	shell: "posix" | "powershell" | "cmd";
	atoms: readonly EffectAtom[];
	verdict: Verdict;
}

/** Explain one command without running it. */
export function explainCommand(command: string, options: ExplainOptions): Explanation {
	const shell = options.shell ?? "posix";
	const platform = options.platform ?? process.platform;
	const scope = options.scope ?? scopeResolver({ root: options.root, platform });
	const exists = options.exists ?? existsIn(options.root, platform);
	const atoms = effectsOf(command, { scope, exists, shell });
	const mode = capabilityMode(options);
	const toolName = shell === "powershell" ? POWERSHELL_TOOL : BASH_TOOL;
	const verdict =
		mode.judge?.(toolName, { command }, undefined) ??
		({
			tier: "allow",
			why: `The command has no effects under the ${options.profile} profile.`,
			effects: [],
		} as Verdict);
	return { profile: options.profile, shell, atoms, verdict };
}

/** Render one explanation for the terminal. */
export function formatExplanation(explanation: Explanation): string {
	const effects = explanation.atoms.length === 0 ? "(none)" : explanation.atoms.map(atomLabel).join(" · ");
	const lines = [
		`profile  ${explanation.profile}`,
		`effects  ${effects}`,
		`verdict  ${explanation.verdict.tier} — ${explanation.verdict.why}`,
	];
	if (explanation.verdict.ruleId !== undefined) lines.push(`rule     ${explanation.verdict.ruleId}`);
	return lines.join("\n");
}

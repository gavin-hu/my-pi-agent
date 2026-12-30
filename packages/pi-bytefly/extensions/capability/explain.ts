/**
 * `/capability explain <command>`: what a command's effects are, which profile decides, and why.
 *
 * The explanation runs the same extractor and profile mode the gate runs, without executing the
 * command. It is the readable half of a decision: the effect atoms, the tier, the clause and the rule
 * that supplied it.
 */

import { atomLabel, type EffectAtom } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { stack, type Verdict } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { capabilityMode, judgeCommand, type CapabilityProfileOptions, type ShellFlavor } from "./profile.ts";

/** What `explain` needs: the profile options and the shell grammar the command is written in. */
export interface ExplainOptions extends CapabilityProfileOptions {
	shell?: ShellFlavor;
}

/** One explanation: the atoms the walker read and the verdict the profile returned. */
export interface Explanation {
	profile: CapabilityProfileOptions["profile"];
	shell: ShellFlavor;
	atoms: readonly EffectAtom[];
	verdict: Verdict;
}

/** Explain one command without running it, through the same extractor and verdict path as the gate. */
export function explainCommand(command: string, options: ExplainOptions): Explanation {
	const shell = options.shell ?? "posix";
	const toolName = shell === "posix" ? BASH_TOOL : POWERSHELL_TOOL;
	const decision = judgeCommand(command, { ...options, shell });
	const verdict = stack([
		capabilityMode({
			profile: options.profile,
			root: options.root,
			platform: options.platform,
			rules: options.rules,
			scope: options.scope,
			exists: options.exists,
		}),
	]).verdict(toolName, { command });
	return { profile: options.profile, shell, atoms: decision.atoms, verdict };
}

/** Render one explanation for the terminal. */
export function formatExplanation(explanation: Explanation): string {
	const effects = explanation.atoms.length === 0 ? "(none)" : explanation.atoms.map(atomLabel).join(" · ");
	const verdict = explanation.verdict;
	const lines = [`profile  ${explanation.profile}`, `effects  ${effects}`, `verdict  ${verdict.tier} — ${verdict.why}`];
	if (verdict.deciding !== undefined) lines.push(`decided  ${verdict.deciding}`);
	if (verdict.facts !== undefined && verdict.facts.length > 0) lines.push(`facts    ${verdict.facts.join(", ")}`);
	if (verdict.ruleId !== undefined) lines.push(`rule     ${verdict.ruleId}`);
	if (verdict.tier === "ask" && verdict.key !== undefined) lines.push(`key      ${verdict.key}`);
	if (verdict.tier === "ask" && verdict.selector !== undefined) {
		lines.push(`allow    ${JSON.stringify(verdict.selector)}`);
	} else if (verdict.tier === "ask" && verdict.hint !== undefined) {
		lines.push(`allow    ${verdict.hint}`);
	}
	return lines.join("\n");
}

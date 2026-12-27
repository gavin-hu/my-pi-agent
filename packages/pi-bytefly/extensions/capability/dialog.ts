/**
 * The first-refusal dialog: five choices a reader can act on, and the pure mapping from the
 * selector's answer to the gate's outcome. Headless callers never reach this module.
 */

export const GATE_CHOICES = [
	"Use the tool instead",
	"Allow this command once",
	"Allow fragments this session",
	"Turn the gate off this session",
	"Cancel",
] as const;

export type GateChoice = "use-tool" | "allow-once" | "allow-session" | "gate-off" | "cancel";

/** Map the selector's answer to what the gate does with the current call. */
export function gateChoice(answer: string | undefined): GateChoice {
	if (answer === GATE_CHOICES[1]) return "allow-once";
	if (answer === GATE_CHOICES[2]) return "allow-session";
	if (answer === GATE_CHOICES[3]) return "gate-off";
	if (answer === GATE_CHOICES[4] || answer === undefined) return "cancel";
	return "use-tool";
}

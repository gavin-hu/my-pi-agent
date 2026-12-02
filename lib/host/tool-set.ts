/**
 * The tool set the modes narrow, and the one rule that decides it.
 *
 * A mode used to own its own filter: it captured the tools it was about to hide, hid them, and
 * re-added that list on the way out. That works for one mode and fails for two — and two is the
 * ordinary state, because a team member planning a card has plan mode and the board's envelope
 * engaged at once. Each captured from whatever the other had left active, so leaving plan re-widened
 * a set the envelope had narrowed, disengaging the envelope resurrected tools plan mode still hid,
 * and either leave could drop a verb the other mode needed (#1154).
 *
 * So there is one registry per host and one rule, and the set is derived from the live one:
 *
 *     candidates = (active − the verbs this registry activated) ∪ the names it hid
 *     allowed    = every engaged owner's policy accepts the name, or an owner asked for it
 *     active'    = candidates the rule allows, then each owner's own verbs
 *     hidden'    = candidates it refuses
 *
 * Only a name this registry hid can come back, which is what keeps it a filter rather than a
 * snapshot: `question` activating itself at start, `memberTools` offering `board` with the team, and
 * a user's `/tools` choice all write the set from outside, and the next derive respects what they did
 * instead of replaying a list captured before it. A derive that changes nothing writes nothing,
 * because `setActiveTools` re-declares the tool list to the model.
 *
 * The registry lives on the host, keyed by a name in the global symbol registry — the pattern
 * `openBoardSession` uses for its session — because Pi loads each extension with an isolated module
 * cache: a module variable here would be one registry per extension, and the two modes would never
 * meet.
 *
 * Value-only: the state is the host's, and nothing in this module remembers anything.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { RolePolicy } from "./policy.ts";

/** The two calls a narrowing makes on the host's active set. */
export type ToolSetHost = Pick<ExtensionAPI, "getActiveTools" | "setActiveTools">;

/** One mode narrowing the host's set: what it allows, and the verbs it needs while it is on. */
export interface Narrowing {
	/**
	 * The name this mode answers to, so a re-engage replaces its own entry and a disengage names it.
	 *
	 * Free-form, and each mode chooses its own word: `plan`, `board-envelope`.
	 */
	owner: string;
	/** What the mode allows — the same question a tool-set filter's policy answered. */
	policy: Pick<RolePolicy, "isAllowed">;
	/** The mode's own verbs: active while it is engaged, whatever any policy says about them. */
	tools: readonly string[];
}

/** The modes narrowing one host's set, and the derives that keep the set in step with them. */
export interface ToolSetNarrowings {
	/**
	 * Narrow the set to this mode, replacing an earlier engagement under the same owner.
	 *
	 * The first engagement hides what the mode refuses; a later one re-derives, so a mode whose
	 * answer changed — the board's envelope when a card enters `execute` — moves the set with it.
	 */
	engage(narrowing: Narrowing): void;
	/** Give back what this mode hid, unless another engaged mode still hides it. */
	disengage(owner: string): void;
	/**
	 * Replace what this registry hid, and derive again from the set the host now holds.
	 *
	 * The host replaces the active set on a `/resume` and a `/tree`: it replays the tools the target
	 * branch declared, so a registry that re-added its own hidden names on top of that would widen a
	 * set nobody asked to widen. `hidden` is that branch's list when it carries one — the memory a
	 * branch has to keep, because a derive cannot recover tools a process never saw hidden. Engagements
	 * stay, because the branch says which modes are on and each mode re-engages as its own restore asks.
	 */
	reset(hidden?: readonly string[]): void;
	/**
	 * Adopt names a process that is gone hid, so the last `disengage` gives them back.
	 *
	 * The memory a branch entry carries, handed back to the registry that never saw it: only names the
	 * live set does not show are kept, each once. Seeds and nothing more — the caller's next `engage`
	 * or `disengage` derives, so the adoption and the rule that judges it land in one
	 * `setActiveTools` rather than a widen followed by a re-narrow.
	 *
	 * The engaged modes are untouched, which is what a `reset` cannot say: a restore replaces the
	 * whole list and forgets the verbs the registry activated, while an adoption is a claim about
	 * names, made by the mode that hid them.
	 */
	adopt(names: readonly string[]): void;
	/**
	 * The names this mode's own rule hid, for a branch entry to carry.
	 *
	 * A mode's hides, not the registry's: another mode engaged beside it may refuse a name this one
	 * allows, and an entry that called those its own would put them back on the restore's `reset`.
	 */
	hidden(owner: string): string[];
	/** Whether this mode is engaged — the question a door asks instead of a captured flag. */
	engaged(owner: string): boolean;
}

/** What one host's registry holds. */
interface Registry {
	/** The engaged modes, in the order they engaged, so the derived set is stable. */
	owners: Narrowing[];
	/** The names this registry hid, and only those. */
	hidden: string[];
	/** The mode verbs this registry activated, which are no longer the host's to keep. */
	added: string[];
}

/**
 * The key the registry lives under, in the global symbol registry so every module cache agrees.
 *
 * `Symbol.for` rather than a plain `Symbol()` for the reason `openBoardSession` states: two copies of
 * this module — one per extension — have to find the same entry on one host.
 */
const NARROWINGS_KEY = Symbol.for("@gavin-hu/my-pi-agent/tool-narrowings");

/** A host with this module's key on it. */
type NarrowingHost = ToolSetHost & { [NARROWINGS_KEY]?: Registry };

/** Whether two name lists say the same thing, in the same order, so a derive can skip its write. */
function sameList(one: readonly string[], other: readonly string[]): boolean {
	return one.length === other.length && one.every((name, index) => name === other[index]);
}

/**
 * The registry for one host, created on the first ask and shared by every mode that asks.
 *
 * Two extensions reach the same registry through the host, which is the only thing they share: the
 * first caller decides nothing, because the entry carries no caller.
 */
export function createToolSetNarrowings(host: ToolSetHost): ToolSetNarrowings {
	const keyed = host as NarrowingHost;
	const registry: Registry = keyed[NARROWINGS_KEY] ?? { owners: [], hidden: [], added: [] };
	keyed[NARROWINGS_KEY] = registry;

	/** What the engaged modes and the set as it stands allow, in order, written only when it moved. */
	const derive = (): void => {
		const active = host.getActiveTools();
		// The names to decide about: what the host shows bar the verbs this registry put there, plus
		// what it hid — never a list captured before somebody else wrote the set. A mode's own verb
		// stays only while a mode asks for it, which is what a leave drops.
		const own = active.filter((name) => !registry.added.includes(name));
		const candidates = [...own, ...registry.hidden.filter((name) => !own.includes(name))];
		const asked = new Set(registry.owners.flatMap((owner) => owner.tools));
		// Every engaged mode has to accept a name, and no engagement is no objection at all.
		const allowed = (name: string): boolean =>
			asked.has(name) || registry.owners.every((owner) => owner.policy.isAllowed(name));
		const kept = candidates.filter(allowed);
		const verbs = [...asked].filter((name) => !kept.includes(name));
		registry.hidden = candidates.filter((name) => !allowed(name));
		registry.added = verbs.filter((name) => !candidates.includes(name));
		const next = [...kept, ...verbs];
		if (sameList(active, next)) return;
		host.setActiveTools(next);
	};

	return {
		engage: (narrowing) => {
			registry.owners = [...registry.owners.filter((owner) => owner.owner !== narrowing.owner), narrowing];
			derive();
		},
		disengage: (owner) => {
			registry.owners = registry.owners.filter((entry) => entry.owner !== owner);
			derive();
		},
		adopt: (names) => {
			// A name the host already shows needs no memory, and one this registry hid is already there: what
			// is left is a hide no live process can see, which is the whole reason an entry exists.
			const active = host.getActiveTools();
			for (const name of names) {
				if (active.includes(name) || registry.hidden.includes(name)) continue;
				registry.hidden.push(name);
			}
		},
		reset: (hidden = []) => {
			// The host replayed a branch's tools, so nothing this registry moved is still its own: what the
			// set shows is the base, plus the list the branch carried, and the engaged modes derive again.
			registry.hidden = [...hidden];
			registry.added = [];
			derive();
		},
		hidden: (owner) => {
			const mode = registry.owners.find((entry) => entry.owner === owner);
			if (mode === undefined) return [];
			return registry.hidden.filter((name) => !mode.tools.includes(name) && !mode.policy.isAllowed(name));
		},
		engaged: (owner) => registry.owners.some((entry) => entry.owner === owner),
	};
}

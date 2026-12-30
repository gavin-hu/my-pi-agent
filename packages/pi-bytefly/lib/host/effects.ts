/**
 * The surfaces a call can land on, as a vocabulary: the seven classes a tool is filed under.
 *
 * Here rather than in `lib/policy.ts` because two different questions are built on it, and only one
 * of them is a policy: `policy.ts` decides *which grant admits a call*, and consults each tool's own
 * action table to do it (`./policy/verbs.ts` holds base's verbs; facets contribute theirs),
 * while a slot's standing records the
 * `grants` a session joined with — a fact the floor must be able to read without loading a rule. A
 * grid that lives beside the admission decision cannot be imported by the bus, which is the whole
 * reason the slot join moved to the floor (#1089).
 *
 * Value-only, and no state: one list, and the type that reads a member of it.
 */

/**
 * The six surfaces a call can land on.
 *
 * `none` is the model's own context and nothing else; `session` is this session's state outside that
 * context — a plan file, a memory store, the user's editor; `record` is the shared records in the
 * agent directory, base's own or a facet's; `tree` is a working tree, through a file tool or a
 * child; `remote` is a third party; `process` is a process this session starts; `delegate` runs
 * other tools whose own calls are judged again by the same policy.
 */
const EFFECT_CLASSES = ["none", "session", "record", "tree", "remote", "process", "delegate"] as const;

/** One surface a call can land on. */
export type EffectClass = (typeof EFFECT_CLASSES)[number];

/** Every effect kind an atom can carry, for runtime validation of configured rules. */
export const EFFECT_KINDS = [
	"fs.read",
	"fs.write",
	"fs.delete",
	"process.exec",
	"package.run",
	"net.read",
	"net.write",
	"git.remote",
	"git.destructive",
	"resource.walk",
	"unknown",
] as const;

/** One effect kind. */
export type EffectKind = (typeof EFFECT_KINDS)[number];

/** Where a path argument lands, for a policy that reads effects rather than spellings. */
export const PATH_SCOPES = ["workspace", "temp", "system", "outside", "secret"] as const;

export type PathScope = (typeof PATH_SCOPES)[number];

/** Where the code a process runs came from. */
export const PROCESS_ORIGINS = [
	"program",
	"workspace-script",
	"inline",
	"external",
	"remote-content",
	"unknown",
] as const;

export type ProcessOrigin = (typeof PROCESS_ORIGINS)[number];

/** Why a shell argument cannot be resolved statically. */
export const UNKNOWN_MARKERS = ["variable", "substitution", "glob", "tilde-user"] as const;

export type UnknownMarker = (typeof UNKNOWN_MARKERS)[number];

/** What an unresolved unknown feeds: a file sink or a pipe into an interpreter. */
export const UNKNOWN_SINKS = ["fs.read", "fs.write", "fs.delete", "pipe"] as const;

export type UnknownSink = (typeof UNKNOWN_SINKS)[number];

/** One effect a call has, named by what it touches and where. */
export type EffectAtom =
	| { kind: "fs.read" | "fs.write" | "fs.delete"; path: string; scope: PathScope }
	| { kind: "process.exec"; program: string; origin: ProcessOrigin; privileged?: boolean }
	| { kind: "package.run"; program: string; spec: string; pinned: boolean }
	| { kind: "net.read" | "net.write"; host?: string }
	| { kind: "git.remote"; forced?: boolean }
	| { kind: "git.destructive"; verb: string }
	| { kind: "resource.walk"; root: "disk" }
	| {
			kind: "unknown";
			why: string;
			marker?: UnknownMarker;
			program?: string;
			verb?: string;
			sink?: UnknownSink;
	  };

/** The stable one-line spelling of an effect atom, for verdicts, explanations and deduplication. */
export function atomLabel(atom: EffectAtom): string {
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			return `${atom.kind}(${atom.scope}) ${atom.path}`;
		case "process.exec":
			return `process.exec(${atom.origin}${atom.privileged === true ? ", privileged" : ""}) ${atom.program}`;
		case "package.run":
			return `package.run(${atom.pinned ? "pinned" : "unpinned"}) ${atom.program} ${atom.spec}`;
		case "net.read":
		case "net.write":
			return atom.host === undefined ? atom.kind : `${atom.kind} ${atom.host}`;
		case "git.remote":
			return atom.forced === true ? "git.remote(forced)" : "git.remote";
		case "git.destructive":
			return `git.destructive(${atom.verb})`;
		case "resource.walk":
			return `resource.walk(${atom.root})`;
		case "unknown":
			return `unknown(${atom.why})`;
	}
}

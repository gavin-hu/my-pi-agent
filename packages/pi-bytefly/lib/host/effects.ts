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
 * The seven surfaces a call can land on.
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

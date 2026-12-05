/**
 * The root contracts that are not laws yet, and why each is not one.
 *
 * A law is pure over a `Tree` — text in, violations out — so a contract that needs the runtime (a
 * registered tool, a rendered frame, a fake turn), git, the TypeScript AST, a spawned browser or a
 * process cannot be one, and stays a root contract in `test/suite-manifest.ts`.
 *
 * This list is the migration's ceiling and it may only fall: `laws.test.ts` asserts it equals
 * `ROOT_SUITES` minus the two suites that are this registry's own machinery, so a contract cannot be
 * dropped without being named here, and every row carries its reason so a reader sees a decision
 * rather than an omission.
 */

/** One contract that is not a law: the id `ROOT_SUITES` declares it by, and why it stays one. */
export interface Pending {
	/** The suite's manifest id, which is its path under `test/` without the suffix. */
	readonly id: string;
	/** What it needs that a tree cannot give it; never empty. */
	readonly why: string;
}

/** Every contract that is not a law, sorted by id. May only fall. */
export const NOT_YET_LAWS: readonly Pending[] = [
	{ id: "acceptance/session", why: "drives a real session manager and replays its entries" },
	{ id: "board-gate-actions", why: "asserts the write gate's tables against the registered tools" },
	{ id: "boundaries", why: "resolves the import graph and writes a temp module to prove the refusal" },
	{ id: "browser-budget", why: "reads a served page's source; converts once it reads a Tree" },
	{ id: "browser-handle", why: "launches a real Chrome and reads its exit" },
	{ id: "changelog-growth", why: "asks git for the changelog at a revision; only its text half can be a law" },
	{ id: "changelog-notes", why: "builds cards by hand and folds their headings" },
	{ id: "command-doors", why: "scans registered doors through the runtime" },
	{ id: "config-docs", why: "reads the config document and its page" },
	{ id: "conventions", why: "scans sources for banned forms through the AST" },
	{ id: "deferrals", why: "reads the tree and proves a deferral on a temp module" },
	{ id: "dependencies", why: "resolves the import graph per entry, through TypeScript" },
	{ id: "design-skill", why: "reads the skill's page and its rules" },
	{ id: "doc-counts", why: "counts what the docs state against the tree" },
	{ id: "doc-links", why: "resolves every link in every page to a file and an anchor" },
	{ id: "docs-parity", why: "compares the two entry READMEs row by row" },
	{ id: "doctor-skill", why: "reads the skill's page and its tables" },
	{ id: "drift", why: "holds the reserved-path tables to their page" },
	{ id: "effects", why: "loads every tool through the fake runtime to read its annotations" },
	{ id: "extension-docs", why: "reads each extension's page against its source" },
	{ id: "extension-load", why: "loads every entry through the fake runtime" },
	{ id: "layering", why: "resolves the import graph across the three rings" },
	{ id: "layout", why: "compares the test tree against the suite manifest" },
	{ id: "lib-index", why: "holds every module to its row in `lib/README.md`" },
	{ id: "lifecycle", why: "scans shutdown handlers, then drives the teardown seam" },
	{ id: "lock", why: "spawns holders of the test lock in a temp directory" },
	{ id: "module-sizes", why: "measures every module against the line bar and the fan-out bar" },
	{ id: "naming", why: "walks the registered tool surface and both entry READMEs" },
	{ id: "next-skill", why: "reads the skill's page and its evidence rules" },
	{ id: "pending-seam", why: "drives the drain over a fake turn" },
	{ id: "plan-start", why: "reads the plan entry's start path" },
	{ id: "prompt-budget", why: "builds every context through the runtime and compares sizes" },
	{ id: "property/paths", why: "drives seeded properties over the path module" },
	{ id: "property/text", why: "drives seeded properties over the text module" },
	{ id: "refactor-inventory", why: "spawns the skills' inventory script and reads git" },
	{ id: "refactor-skill", why: "reads the skill's page and its inventory" },
	{ id: "release", why: "asks git for the tag list" },
	{ id: "scripts-surface", why: "reads the scripts' own surface and its page" },
	{ id: "settings-coverage", why: "holds the settings catalogue to the loaders' defaults" },
	{ id: "shared-helpers", why: "parses sources with the TypeScript AST to find a copied body" },
	{ id: "shared-home", why: "derives each module's home from the entries and scripts that reach it" },
	{ id: "site-docs", why: "reads PNG headers and the site's bytes beside the pages" },
	{ id: "skill-bank", why: "reads the skills' bank page" },
	{ id: "skill-docs", why: "reads each skill's page against its file" },
	{ id: "spliced-bodies", why: "imports the page sources to splice their bodies" },
	{ id: "suite-sizes", why: "measures every suite and reads the ledger directory" },
	{ id: "theme", why: "does the palette maths over the shipped theme JSON" },
	{ id: "theme-ramp", why: "holds the ramp's steps to the palette" },
	{ id: "tool-caps", why: "walks the registered schemas through the fake runtime" },
	{ id: "tool-render", why: "renders every fixture through the shared frame" },
	{ id: "tool-rows", why: "reads a tool's rows; its render half needs the frame" },
	{ id: "tui-conventions", why: "reads the kit's own conventions across the tree" },
	{ id: "wait-budget", why: "walks the test tree's waits through the TypeScript AST" },
	{ id: "wait-load", why: "runs real waits against their budget" },
	{ id: "web-classes", why: "reads the served pages' class names against the kit's sheets" },
];

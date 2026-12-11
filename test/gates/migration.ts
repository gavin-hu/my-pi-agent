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
	{ id: "browser-handle", why: "launches a real Chrome and reads its exit" },
	{
		id: "browser-reap",
		why: "writes a boot's own record and drives the reap over an injected liveness, argv and kill",
	},
	{ id: "card-landed-close", why: "drives the landing door's close path over the board's own records (#1303)" },
	{ id: "changelog-growth", why: "asks git for the changelog at a revision; only its text half can be a law" },
	{ id: "command-doors", why: "scans registered doors through the runtime" },
	{ id: "deferrals", why: "reads the tree and proves a deferral on a temp module" },
	{
		id: "dependencies",
		why: "the runtime and restated-type halves — the deferral map, the injected-context rule and the bus's file layer; its entry budget is the `entry-budget` law",
	},
	{ id: "docs-parity", why: "compares the two entry READMEs row by row" },
	{ id: "doctor-skill", why: "reads the skill's page and its tables" },
	{ id: "effects", why: "loads every tool through the fake runtime to read its annotations" },
	{ id: "extension-docs", why: "reads each extension's page against its source" },
	{ id: "extension-load", why: "loads every entry through the fake runtime" },
	{
		id: "fixtures",
		why: "governs `test/helpers/fixtures/`: a suite harness, a capability name no shared helper owns, and no state of its own (#1397)",
	},
	{ id: "layering", why: "resolves the import graph across the three rings" },
	{ id: "lifecycle", why: "scans shutdown handlers, then drives the teardown seam" },
	{ id: "naming", why: "walks the registered tool surface and both entry READMEs" },
	{ id: "pending-seam", why: "drives the drain over a fake turn" },
	{
		id: "pictures",
		why: "reads PNG headers, walks the committed image tree and dry-runs the site's copy generator, which a text-only tree cannot",
	},
	{ id: "prompt-budget", why: "builds every context through the runtime and compares sizes" },
	{ id: "property/paths", why: "drives seeded properties over the path module" },
	{ id: "property/text", why: "drives seeded properties over the text module" },
	{ id: "refactor-inventory", why: "spawns the skills' inventory script and reads git" },
	{ id: "release", why: "asks git for the tag list" },
	{ id: "settings-coverage", why: "holds the settings catalogue to the loaders' defaults" },
	{ id: "shared-helpers", why: "parses sources with the TypeScript AST to find a copied body" },
	{ id: "site-docs", why: "reads PNG headers and the site's bytes beside the pages" },
	{ id: "skill-bank", why: "reads the skills' bank page" },
	{ id: "slots", why: "drives the lease over a real temp directory and an injected clock" },
	{ id: "spliced-bodies", why: "imports the page sources to splice their bodies" },
	{ id: "theme", why: "does the palette maths over the shipped theme JSON" },
	{ id: "tool-caps", why: "walks the registered schemas through the fake runtime" },
	{ id: "tool-render", why: "renders every fixture through the shared frame" },
	{ id: "tool-rows", why: "renders every fixture through the frame; its README numbers are `tui-tool-budget`" },
	{ id: "wait-budget", why: "walks the test tree's waits through the TypeScript AST" },
	{ id: "wait-load", why: "runs real waits against their budget" },
	{ id: "web-classes", why: "reads the served pages' class names against the kit's sheets" },
];

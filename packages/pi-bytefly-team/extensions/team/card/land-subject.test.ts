/**
 * A landing's words: the scope a card's paths name, and the subject and bullet it earns.
 *
 * Split out of `extensions/board/land.test.ts` when the verb's suite reached its 400-line bar; these
 * are pure string derivations, so they read without the git seam beside them.
 */

import { describe, expect, test } from "bun:test";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { CARD } from "../../../../../test/helpers/land-git.ts";
import { landScope, landScopeProblem, landSubject } from "./land-subject.ts";

describe("landSubject", () => {
	test("derives the scope from the extension the paths share, and strips a title's own prefix", () => {
		expect(landSubject(CARD)).toBe("merge(team): land is a reviewed card's verb, not a mode exit (#856)");
	});

	test("strips a typed scope and a bare one, and leaves an unprefixed title alone", () => {
		// A title that opens `type(scope):` is the shape this board writes, and the one the first
		// pattern missed: the subject would have named the surface twice, permanently.
		const typed = boardCard("857", {
			title: "docs(board): the seat's allow-list and its two phases, held to the constant",
		});
		// The prefix is the scope as well as the thing to strip: a card with no extension in its
		// paths is named by its title, and `docs(board)` is the scope the commit format gives it.
		expect(landSubject(typed)).toBe(
			"merge(docs(board)): the seat's allow-list and its two phases, held to the constant (#857)",
		);
		const bare = boardCard("1", { title: "docs: the seat's allow-list" });
		expect(landSubject(bare)).toBe("merge(docs): the seat's allow-list (#1)");
		const plain = boardCard("2", { title: "the seat's allow-list" });
		expect(landSubject(plain)).toBe("merge(team): the seat's allow-list (#2)");
	});

	test("names the one extension its paths are in, bare or nested", () => {
		expect(landScope(boardCard("1", { paths: ["extensions/plan/a.ts", "lib/record/workflow/b.ts"] }))).toBe("plan");
		// A directory hint names its extension as clearly as a file does: #866's paths were two
		// directories, and the first pattern needed a trailing slash to see either.
		expect(landScope(boardCard("2", { paths: ["extensions/session-bus"] }))).toBe("session-bus");
		// A path is data: the same card typed on Windows earns the same scope.
		expect(landScope(boardCard("3", { paths: ["extensions\\session-bus\\runtime.ts"] }))).toBe("session-bus");
	});

	test("a directory hint is the surface, so riders cannot outvote what it names", () => {
		// #1183's paths, verbatim, and its landing: `merge(docs)` over 34 `extensions/plan/` files and
		// ~1,371 added source lines, because one directory hint lost 1-to-4 to its doc and asset riders
		// and the title carried no `scope:` prefix to say otherwise.
		const riders = [
			"docs/extensions/plan.md",
			"docs/extensions/README.md",
			"docs/tools-and-commands.md",
			"docs/tutorials/first-plan.md",
			"test/suite-manifest.ts",
			"README.md",
			"assets/screens",
		];
		const card = (code: string) =>
			boardCard("1183", { title: "plan file schema 2: sections over a ledger", paths: [code, ...riders] });
		expect(landScope(card("extensions/plan"))).toBe("plan");
		// The other direction of one rule: a single file is not the surface, so the same riders still
		// outvote it — #931's shape, where a stray test beside another extension lost to its paths.
		expect(landScope(card("extensions/plan/a.ts"))).toBe("docs");
		// #1330: the directory need not be the extension's own. A hint one level down names every file
		// under it, so the same riders cannot outvote it — while a file under it stays one vote.
		expect(landScope(card("extensions/plan/src"))).toBe("plan");
		expect(landScope(card("extensions/plan/src/a.ts"))).toBe("docs");
		// #1330's own record: two root ledgers listed first, a directory under `extensions/bytefly/`, and
		// four `docs/` riders. The count rung saw one vote against four and the area rung answered `test`.
		expect(
			landScope(
				boardCard("1330", {
					title: "bytefly settings: the panel's own file",
					paths: [
						"test/site-docs.test.ts",
						"test/drift.test.ts",
						"extensions/bytefly/panel",
						"docs/design-system.md",
						"docs/_data/docs.json",
						"docs/tools-and-commands.md",
						"docs/extensions/README.md",
					],
				}),
			),
		).toBe("bytefly");
	});

	test("keeps the extension only while it is where the card's work is", () => {
		// #853's card holds: its own page, a guide, and the changelog are part of the work, and a tie
		// stays with the extension.
		expect(
			landScope(
				boardCard("1", {
					paths: ["extensions/plan/a.ts", "docs/extensions/plan.md", "docs/multi-session.md", "CHANGELOG.md"],
				}),
			),
		).toBe("plan");
		expect(landScope(boardCard("2", { paths: ["extensions/plan/a.ts", "test/suite-manifest.ts"] }))).toBe("plan");
		// #931's shape: one corrected docstring in another extension's suite, outnumbered by three
		// paths that name another surface, so the area rung answers. `merge(wechat)` went into the
		// history of a card that changed no wechat behaviour, and a landed sha cannot be repaired.
		expect(
			landScope(
				boardCard("3", {
					paths: [
						"docs/design-system.md",
						"docs/_data/docs.json",
						"docs/extensions/bytefly.md",
						"lib/tui",
						"lib/README.md",
						"package.json",
						"README.md",
						"README.zh-CN.md",
						"test/site-docs.test.ts",
						"test/tui-conventions.test.ts",
						"extensions/wechat/boundary.test.ts",
						"CHANGELOG.md",
					],
				}),
			),
		).toBe("docs");
		// A test sweep is test work, even when one of its suites sits beside an extension.
		expect(landScope(boardCard("4", { paths: ["extensions/x/a.test.ts", "test/a.test.ts", "test/b.test.ts"] }))).toBe(
			"test",
		);
		// The rule is the extension's OWN code: a helper in `lib/` is not it, so a suite beside an
		// extension with one root ledger and one shared helper is still a test sweep.
		expect(landScope(boardCard("6", { paths: ["extensions/x/a.test.ts", "test/a.test.ts", "lib/y.ts"] }))).toBe("test");
		// #992's shape: the extension's record, two shared helpers, and two ledgers that ride the
		// change. The ledgers are not the work, so they cannot outvote the extension.
		const recorded = ["extensions/session-bus", "lib/record/session/layout.ts", "lib/record/session/mail.ts"];
		expect(
			landScope(
				boardCard("5", { paths: [...recorded, "test/suite-manifest.ts", "test/dependencies.test.ts", "CHANGELOG.md"] }),
			),
		).toBe("session-bus");
	});

	test("names `docs` for a card whose subject is a documented root file", () => {
		// #932's landing, verbatim: the changelog rides every card and the manifest rides the code, so
		// the one test file that measured the change was the only path with a directory to name, and a
		// `CONTRIBUTING.md` card landed `merge(test)`.
		expect(landScope(boardCard("1", { paths: ["CONTRIBUTING.md", "test/drift.test.ts", "CHANGELOG.md"] }))).toBe(
			"docs",
		);
		expect(landScope(boardCard("2", { paths: ["README.md", "test/drift.test.ts"] }))).toBe("docs");
		expect(landScope(boardCard("4", { paths: ["CONTRIBUTING.md", "package.json"] }))).toBe("docs");
	});

	test("falls to the title when no extension is named, so a lib card is not the landing door's", () => {
		// #868's shape, which landed `merge(board)` under a `session-bus:` title.
		expect(
			landScope(
				boardCard("1", {
					title: "session-bus: a roster read of its own record",
					paths: ["lib/record/workflow/join.ts"],
				}),
			),
		).toBe("session-bus");
		// Disagreeing extensions are no single scope, and the title is the one fact left that can
		// name it — the line a later editor is likeliest to flip.
		expect(
			landScope(
				boardCard("2", {
					title: "session-bus: two doors",
					paths: ["extensions/plan/a.ts", "extensions/board/b.ts"],
				}),
			),
		).toBe("session-bus");
	});

	test("falls to the first path's area, and to board only when the card names nothing", () => {
		// No extension and no prefix: the area is the scope the commit format gives it, and
		// `extensions` is a container rather than an area, so two disagreeing extensions still
		// fall through to board instead of `merge(extensions)`.
		expect(landScope(boardCard("1", { paths: ["lib/record/workflow/b.ts", "CHANGELOG.md"] }))).toBe("lib");
		// The manifest answers nothing, so a rider cannot outvote the code it accompanies — and `lib` is
		// what this rung answers for it, which is the answer `landCard` refuses: the derivation still
		// names the area so the refusal can say which one, and `landScopeProblem` is the door's half.
		expect(landScope(boardCard("2", { paths: ["package.json", "lib/record/workflow/land.ts"] }))).toBe("lib");
		expect(landScope(boardCard("3", { paths: ["extensions/plan/a.ts", "extensions/board/b.ts"] }))).toBe("team");
		expect(landScope(boardCard("4", { paths: [] }))).toBe("team");
	});

	test("ignores a worktree hint, which is a working directory rather than a surface", () => {
		// #1234's landing: three source files beside one `.pi/worktrees/…` hint, and the subject came
		// out `merge(.pi)` — the hint answered the area rung and counted against the extension rung.
		expect(
			landScope(
				boardCard("1234", {
					paths: [
						"extensions/plan/a.ts",
						".pi/worktrees/card-1234-print-mode",
						".pi/worktrees/card-1234-print-mode-follow-up",
					],
				}),
			),
		).toBe("plan");
		// A hint that *is* the extension's own directory still names it: the rule is about `.pi/`, not
		// about directory hints.
		expect(landScope(boardCard("2", { paths: [".pi/worktrees/x", "extensions/session-bus"] }))).toBe("session-bus");
	});

	test("falls through a card whose only paths are working directories", () => {
		// Nothing a reader opens is named, so the title is the next fact — and `board` when it says
		// nothing either, never the dot-directory the worktree happens to sit in.
		expect(landScope(boardCard("1", { title: "plan: a schema over a ledger", paths: [".pi/worktrees/x"] }))).toBe(
			"plan",
		);
		expect(landScope(boardCard("2", { title: "a schema over a ledger", paths: [".pi/worktrees/x"] }))).toBe("team");
	});

	test("does not let a worktree hint hide a card that names no surface", () => {
		// The refusal is the door's half of the same rule: with the hint first, `.pi` used to answer the
		// area rung and `landScopeProblem` returned nothing, so a card whose work is all shared helpers
		// could land with a scope no reader opens.
		const card = boardCard("1", {
			title: "the landing's words",
			paths: [".pi/worktrees/x", "lib/record/workflow/b.ts"],
		});
		expect(landScope(card)).toBe("lib");
		expect(landScopeProblem(card)).toContain("names no surface");
	});

	test("refuses a card that names two surfaces and no title, naming them whatever the path order", () => {
		// #1277's record, verbatim: the chip's work in `extensions/bytefly/footer`, the domain move's
		// riders in `extensions/board`, and a title with no prefix. The area rung answered `lib` because
		// `lib/session` was listed first; rotated, the same record would have landed `merge(docs)`.
		const paths = [
			"lib/session",
			"lib/README.md",
			"extensions/board/card/join.ts",
			"extensions/board/card/join.test.ts",
			"extensions/bytefly/footer",
			"extensions/board",
			"docs/extensions/bytefly.md",
			"docs/extensions/session-bus.md",
			"test/suite-manifest.ts",
		];
		const title = "One floor predicate, standingOf, answers which bus row is this session and whether it is a member";
		const problem = landScopeProblem(boardCard("1277", { title, paths }));
		expect(problem).toContain("`board`");
		expect(problem).toContain("`bytefly`");
		expect(problem).toContain("Retitle it");
		// The hint that repairs a helper-only card cannot name one of two surfaces, so it is not offered.
		expect(problem).not.toContain("or add the");

		// Order no longer decides: whichever path the card lists first, the answer is the same refusal.
		for (const first of ["docs/extensions/session-bus.md", "test/suite-manifest.ts", "lib/session"]) {
			const rotated = [first, ...paths.filter((path) => path !== first)];
			expect(landScopeProblem(boardCard("1277", { title, paths: rotated }))).toBe(problem);
		}

		// The record that did land (4548fed): the same paths, titled, earn the surface the work is in.
		const retitled = boardCard("1277", {
			title: "session-bus: one predicate answers which bus row is this session and whether it is a member",
			paths,
		});
		expect(landScopeProblem(retitled)).toBeUndefined();
		expect(landScope(retitled)).toBe("session-bus");

		// The same rule where nothing under `lib/` is listed at all: `board` was a subject nobody chose.
		const disagreeing = boardCard("3", { paths: ["extensions/plan/a.ts", "extensions/board/b.ts"] });
		expect(landScope(disagreeing)).toBe("team");
		expect(landScopeProblem(disagreeing)).toContain("`plan`, `board`");
	});
});

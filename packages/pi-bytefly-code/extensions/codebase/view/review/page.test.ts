import { describe, expect, test } from "bun:test";
import type { ReviewSnapshot } from "../../diff/read.ts";
import type { Review } from "../../comment/store.ts";
import { comparisonOf } from "../../../../fixtures/review-scope.ts";
import { REVIEW_PRESETS } from "../../diff/scope.ts";
import { comparisonLine, renderReviewPage, renderReviewProblem, reviewData } from "./page.ts";
import { reviewClientJs } from "./client.ts";
import { reducedMotion } from "@gavin-hu/pi-bytefly/lib/surface/web/media.ts";
import { narrowShell } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { REVIEW_CSS, REVIEW_NARROW_PX, REVIEW_SHEET } from "./styles.ts";

/** A two-file snapshot with a hunk, a context row, and a deleted line. */
function snapshot(overrides: Partial<ReviewSnapshot> = {}): ReviewSnapshot {
	return {
		scope: comparisonOf("branch", "origin/main"),
		fromSha: "3f9c21a",
		toSha: "a5efbb9",
		label: "origin/main...HEAD",
		files: [
			{
				rel: "lib/surface/http/mount.ts",
				status: "M",
				add: 1,
				del: 1,
				binary: false,
				truncated: false,
				lines: [
					{ kind: "hunk", text: "@@ -1,2 +1,2 @@" },
					{ kind: "ctx", text: "const grace = 1000;", oldNo: 1, newNo: 1 },
					{ kind: "del", text: "mount(prefix);", oldNo: 2 },
					{ kind: "add", text: "mount(prefix, grace);", newNo: 2 },
				],
			},
			{
				rel: "docs/serve.md",
				status: "A",
				add: 2,
				del: 0,
				binary: false,
				truncated: true,
				lines: [{ kind: "add", text: "new", newNo: 1 }],
			},
		],
		omitted: 0,
		insertions: 3,
		deletions: 1,
		fingerprint: "abc123",
		...overrides,
	};
}

/** A review with one draft on the new side of the deleted line's neighbour. */
function review(overrides: Partial<Review> = {}): Review {
	return {
		id: "r7c1",
		scope: comparisonOf("branch", "origin/main"),
		rev: "abc123",
		comments: [
			{
				id: "c1",
				rel: "lib/surface/http/mount.ts",
				line: 2,
				side: "new",
				body: "name the ceiling <too>",
				state: "draft",
				at: 1,
			},
		],
		reviewed: ["docs/serve.md"],
		createdAt: 1,
		updatedAt: 2,
		...overrides,
	};
}

const REVIEW_CLIENT_JS = reviewClientJs();

const input = (over: { review?: Review; snapshot?: ReviewSnapshot } = {}) => ({
	base: "/code/review",
	pageBase: "/code",
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	token: "tok-123",
	preset: "branch" as const,
	snapshot: over.snapshot ?? snapshot(),
	...(over.review === undefined ? {} : { review: over.review }),
});

describe("the review page", () => {
	test("ships no transpiled namespace reference in the review client", () => {
		expect(REVIEW_CLIENT_JS).not.toMatch(/(?:^|[^\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/m);
	});

	test("parses and fills every shell token before serving the review client", () => {
		expect(() => new Function(REVIEW_CLIENT_JS.replace(/^import .*$/gm, ""))).not.toThrow();
		expect(REVIEW_CLIENT_JS).not.toMatch(/__[A-Z][A-Z0-9_]*__/);
	});

	test("loads theme, landing and client from the page root while the island keeps the view base", () => {
		const html = renderReviewPage(input());
		expect(html).toContain('<html lang="en" data-base="/code">');
		expect(html).toContain('<link rel="stylesheet" href="/code/review/app.css">');
		expect(html).not.toContain("<style>");
		expect(html).not.toMatch(/\sstyle="/);
		expect(html).toContain('<script src="/code/theme.js"></script>');
		expect(html).toContain('<script src="/code/landing.js"></script>');
		expect(html).toContain('<script type="module" src="/code/review.js"></script>');
		expect(html).toContain('"base":"/code/review"');
		expect(html).not.toContain("/code/review/theme.js");
		expect(html).not.toContain("/code/review/landing.js");
	});

	test("takes the review client's request base from the island", () => {
		expect(REVIEW_CLIENT_JS).toContain("var base = data.base || pageBase();");
	});

	test("draws every changed file under its own path, with the diff's rows", () => {
		const html = renderReviewPage(input());
		expect(html).toContain('data-path="lib/surface/http/mount.ts"');
		expect(html).toContain('data-path="docs/serve.md"');
		expect(html).toContain('class="cb-rail-row" href="#rv-file-0"');
		expect(html).toContain("bf-diff-line--del");
		expect(html).toContain("mount(prefix, grace);");
		expect(html).toContain("origin/main...HEAD");
		// The footer names the comparison it holds, not the fingerprint that keys a write.
		expect(html).not.toContain(`snapshot ${snapshot().fingerprint}`);
	});

	test("carries the review as data, with the token and no markup from a comment", () => {
		const html = renderReviewPage(input({ review: review() }));
		const start = html.indexOf('id="rv-data">');
		const island = html.slice(start, html.indexOf("</script>", start));
		expect(island).toContain('"token":"tok-123"');
		expect(island).toContain('"id":"r7c1"');
		// The breakpoint the sheet folds at is the one the client reads: a width spelled in both
		// would let the band and the wrap seed disagree.
		expect(island).toContain('"narrow":900');
		expect(island).toContain("name the ceiling");
		// A body cannot close the script it is carried in, and a tag stays text.
		expect(island).not.toContain("</script>");
		expect(island).toContain("\\u003ctoo>");
		expect(island).not.toContain("<too>");
	});

	test("names each file's state: a comment owed is commented, a mark is reviewed", () => {
		const html = renderReviewPage(input({ review: review() }));
		expect(html).toContain('data-path="lib/surface/http/mount.ts" data-state="commented"');
		expect(html).toContain('data-path="docs/serve.md" data-state="reviewed"');
		expect(html).toContain('data-reviewed="docs/serve.md" aria-label="Mark docs/serve.md reviewed" checked');
		expect(html).toContain("1 draft");
		expect(html).toContain("Send feedback 1");
	});

	test("counts the drafts as one or many, in the tab title and on the Send button", () => {
		// On the page the draft count has one home, the Send button; the tab title keeps its own,
		// because a backgrounded tab saying "2 drafts" is the one fact a reader can act on without
		// looking at the page. Each count is counted with its boundary: `toContain("1 draft")` is
		// green on "1 drafts".
		const many = renderReviewPage(
			input({
				review: review({
					comments: [
						...review().comments,
						{
							id: "c2",
							rel: "lib/surface/http/mount.ts",
							line: 2,
							side: "new",
							body: "and the floor",
							state: "draft",
							at: 2,
						},
					],
				}),
			}),
		);
		expect(many).toContain("<title>review · my-pi-agent · 2 drafts</title>");
		expect(many).toContain("Send feedback 2");
		// One, not two: the footer's copy left with the sentence that carried it.
		expect(many.match(/2 drafts/g)?.length).toBe(1);
		expect(many.match(/2 draft(?!s)/g)).toBeNull();

		const one = renderReviewPage(input({ review: review() }));
		expect(one).toContain("<title>review · my-pi-agent · 1 draft</title>");
		expect(one).toContain("Send feedback 1");
		expect(one.match(/1 draft(?!s)/g)?.length).toBe(1);
		expect(one.match(/1 drafts/g)).toBeNull();
	});

	test("wears the shell's rail and a flush search, never the control row's field", () => {
		// The rail is the frame's: the shell's sidebar with the kit's summary and panel, three parts
		// under it, and no page class of its own on either box.
		const html = renderReviewPage(input());
		expect(html).toContain('<details class="bf-app__sidebar" open>');
		expect(html).toContain('<summary class="bf-panel__summary">Files</summary>');
		expect(html).toContain('<aside class="bf-panel bf-rail" aria-label="Changed files">');
		expect(html).not.toContain("rv-sidebar");
		expect(html).not.toContain('class="bf-panel rv-side"');
		// The search is the shell's head field, which is the control row's variant: the kit scopes that
		// variant's auto margin to `.bf-app__ctl`, so a field in the rail is not pushed and the rule that
		// used to shove it right cannot reach here.
		const rail = html.indexOf('<details class="bf-app__sidebar');
		const side = html.slice(rail, html.indexOf("</details>", rail));
		expect(side).toContain('<label class="bf-field bf-field--filter"><span class="bf-field__prompt"');
		// The narrowing is the shell's strip, named from its own id, and the diff offers the two
		// segments it can answer — every file in it is changed, so Changed would be a control that
		// does nothing.
		expect(html).toContain('id="cb-filter-mode" role="group" aria-label="Filter"');
		expect(html).toContain('id="cb-filter-mode-all" data-value="all" aria-pressed="true"');
		expect(html).toContain('id="cb-filter-mode-commented" data-value="commented" aria-pressed="false"');
		expect(html).not.toContain('id="cb-filter-mode-changed"');
		expect(html).not.toContain("rv-only-commented");
	});

	test("splits the control row: the comparison left, the page's actions right", () => {
		const html = renderReviewPage(input());
		expect(html).toContain('<div class="bf-app__actions">');
		expect(html).toContain('id="rv-wrap"');
		expect(html).toContain('id="rv-copy"');
		expect(html).toContain('id="rv-send"');
		// The dialog's actions use the page's own words: the batch is feedback, and the dismiss
		// says what it does rather than repeating the header's Close.
		expect(html).toContain('id="rv-send-confirm">Send feedback</button>');
		expect(html).toContain('id="rv-send-cancel">Keep editing</button>');
		// One control names the comparison, and the list holds the routes to the others.
		expect(html).toContain('<span class="rv-compare__label">compare</span>');
	});

	test("says a binary change has no text, and that a cap cut a file short", () => {
		const binary = snapshot();
		binary.files[0] = { ...binary.files[0], binary: true, lines: [], add: 0, del: 0 };
		const html = renderReviewPage(input({ snapshot: binary }));
		expect(html).toContain("A binary or unreadable change");
		expect(html).toContain("Showing the first 1 diff lines");
	});

	test("says a file is unmerged instead of drawing an empty panel", () => {
		const unmerged: ReviewSnapshot["files"][number] = {
			rel: "f.ts",
			status: "U",
			add: 0,
			del: 0,
			lines: [],
			binary: false,
			unmerged: true,
			truncated: false,
		};
		const html = renderReviewPage(input({ snapshot: snapshot({ files: [unmerged] }) }));
		expect(html).toContain("This file is unmerged");
		expect(html).not.toContain("No text change is shown");
		expect(html).not.toContain('<pre class="bf-code');
		// The last section carries the tail whatever it drew, so a scope ending in a binary or unmerged
		// file still leaves the rows above it the room to reach the reading line (#930).
		expect(html).toContain('id="rv-tail"');
	});

	test("says when the file cap left files out, and when the tree moved", () => {
		const html = renderReviewPage(input({ snapshot: snapshot({ omitted: 3 }), review: review({ rev: "OLDER" }) }));
		expect(html).toContain("3 more files");
		expect(html).toContain("The diff moved");
	});

	test("draws an empty scope as an empty state instead of a diff", () => {
		const html = renderReviewPage(input({ snapshot: snapshot({ files: [], insertions: 0, deletions: 0 }) }));
		expect(html).toContain("No changes in this scope.");
		expect(html).not.toContain('class="rv-file"');
	});

	test("offers every preset as a link, with the page's own current and its title saying what it compares", () => {
		const html = renderReviewPage(input());
		for (const preset of REVIEW_PRESETS) {
			expect(html).toContain(`/review/new?scope=${preset}`);
		}
		// A preset is a route: the list is links, the current one says so, and the row names it in words.
		expect(html).toContain('title="the branch against its base" aria-current="page">commits only');
		expect(html).toContain('<span class="rv-compare__name">commits only</span>');
		expect(html).toContain('title="HEAD^...HEAD — the last commit, its first parent on a merge">last commit');
		expect(html).not.toContain('aria-current="page">whole change');
	});

	test("names what the footer holds, and never a sha it does not have", () => {
		expect(comparisonLine(snapshot())).toBe("3f9c21a → a5efbb9");
		expect(comparisonLine({ ...snapshot(), toSha: undefined })).toBe("origin/main...HEAD");
		const html = renderReviewPage(input({ snapshot: snapshot({ fromSha: undefined, toSha: undefined }) }));
		expect(html).not.toContain("undefined");
	});

	test("gives each fact one home: the rail's head, the footer's comparison, the Send button's drafts", () => {
		// The rule this replaced put the counts and the progress in the footer. Now the rail's head
		// carries everything about files — how many are shown, their totals, and how far the review
		// has got — the footer carries only the comparison, and on the page the draft count is the
		// Send button's. The header's facts zone is the page's state: the stream it follows and the
		// way out of a page the tree moved under. The three chips that restated the footer are gone,
		// not hidden.
		const empty = renderReviewPage(input());
		const withWork = renderReviewPage(input({ review: review() }));
		for (const html of [empty, withWork]) {
			expect(html).not.toContain('id="rv-state"');
			expect(html).not.toContain('id="rv-id"');
			expect(html).not.toContain('id="rv-scope"');
			expect(html).toContain('id="reload-hint"');
			expect(html).toContain('id="rv-live"');
		}
		// One line of the rail's head, one fact each: shown/total, the progress, the totals.
		expect(withWork).toContain('id="cb-count">2 of 2 files');
		expect(withWork).toContain('id="cb-progress" aria-live="polite">1 of 2 reviewed');
		expect(withWork).toContain('id="rv-totals"');
		// The footer keeps the comparison and nothing that belongs to a file.
		const footer = withWork.slice(withWork.indexOf("<footer"), withWork.indexOf("</footer>"));
		expect(footer).toContain('id="cb-facts"');
		expect(footer).not.toContain("reviewed");
		expect(footer).not.toContain("files");
		expect(footer).not.toContain("draft");
		expect(withWork).toContain("Send feedback 1");
	});

	/**
	 * The markup a reader relies on before any script runs, and which no filter case can see:
	 * a row that names its path on the hover, a directory that keeps its leaf in view (an rtl
	 * line box around a bdi path — the trap the card's risk section names), the progress a screen
	 * reader is told when it changes (never the count), and both empty-state hooks the client reveals.
	 */
	test("names each row's path and state, truncates its directory, and announces the progress", () => {
		const html = renderReviewPage(input());
		// The title carries what the row's own line no longer spends a line on: the whole path, then
		// the state. It is also the hover a reader gets for a name the rail had to shorten.
		expect(html).toContain('title="lib/surface/http/mount.ts — no comment"');
		expect(html).toContain('<span class="cb-rail-row__dir" dir="rtl"><bdi>lib/surface/http</bdi></span>');
		expect(html).toContain('id="cb-count">');
		expect(html).not.toContain('id="cb-count" aria-live');
		expect(html).toContain('aria-label="Mark lib/surface/http/mount.ts reviewed"');
		expect(html).toContain('id="rv-rail-empty" hidden');
		expect(html).toContain('id="rv-filter-note" hidden');
	});

	test("words each mark's kind, on the row's own name and at the file's head", () => {
		const html = renderReviewPage(input());
		// One added file draws two marks — its head and its row — and each is followed by the same word.
		expect([...html.matchAll(/<span class="sr-only">added<\/span>/g)]).toHaveLength(2);
	});

	test("keeps the state out of a row's own line, and in its title", () => {
		const html = renderReviewPage(input({ review: review() }));
		// The lines a row spends are the path's: name, then directory. The state word is what made
		// a third one, in a rail that is capped and scrolls (#817) — so it moves into the title,
		// where it is a sentence the row's own line does not carry.
		const notes = [...html.matchAll(/<span class="cb-rail-row__notes">([^<]*)<\/span>/g)].map((match) => match[1]);
		expect(notes).toEqual(["1 comment"]);
		// The head says a count, never a verdict: a file with nothing said about it says nothing, and the
		// paper's colour carries its state (#1640).
		expect(html).toContain('<span class="bf-tag" data-count></span>');
		// Each row's title is the whole path and the state a screen reader would otherwise miss: the
		// count here, and the state where the count leaves it unsaid (the fixture marks serve.md
		// reviewed, which is the row that used to spend a line saying so).
		expect(html).toContain('title="lib/surface/http/mount.ts — 1 comment"');
		expect(html).toContain('title="docs/serve.md — marked reviewed"');
	});

	test("puts a row's state in its title and paper, not a third line or a left rule", () => {
		const html = renderReviewPage(input({ review: review() }));
		// The notes cell is inline with the name and carries only the count; the state rides the title.
		expect(html).toContain(
			'<span class="cb-rail-row__text"><span class="cb-rail-row__name">mount.ts</span><span class="cb-rail-row__notes">1 comment</span></span>',
		);
		expect(html).toContain('title="lib/surface/http/mount.ts — 1 comment"');
		expect(html).toContain('title="docs/serve.md — marked reviewed"');
		// State is painted on the row's paper and role, never as a left-only rule.
		expect(REVIEW_CSS).toContain('.cb-rail-row[data-state="commented"]{--paper:var(--search-soft);--role:var(--warn)}');
		expect(REVIEW_CSS).not.toMatch(/\.cb-rail-row[^{}]*\{[^}]*border-left/);
		// Reviewed wears a tick as well as its paper, drawn from the row's own state attribute so the
		// client's repaint needs no second markup: a reader who does not separate the tint still sees it.
		expect(REVIEW_CSS).toContain(
			'.cb-rail-row[data-state="reviewed"] .cb-rail-row__text::after{content:"\\2713";flex:none;color:var(--role);font:var(--fw-semibold) var(--fs-xs)/1.5 var(--font-ui)}',
		);
	});

	test("gives the header the same 900px narrow answer as the rail's fold", () => {
		expect(REVIEW_CSS).toContain(narrowShell(REVIEW_NARROW_PX));
	});

	test("stops the toast's fade for a reader who asked for less motion", () => {
		expect(REVIEW_CSS).toContain(reducedMotion(".rv-toast{transition:none}"));
	});

	test("gives threads and send options the page's prose face and quoted lines the code face", () => {
		// Thread prose and the composer share the UI face; only a quoted line is mono.
		expect(REVIEW_CSS).toContain(
			".rv-thread{display:block;margin:0 var(--space-4) var(--space-1) calc(var(--diff-gutter) + var(--space-6));max-width:820px;background:var(--raised);border-radius:var(--radius-md);overflow:hidden;font-family:var(--font-ui);white-space:normal}",
		);
		// The kit's .bf-comment owns the ring and the rule under it: the wrapper draws no edge beside
		// the thread and the sent state stays a success rule under it, never an opacity that dims its text.
		expect(REVIEW_CSS).not.toMatch(/\.rv-thread\{[^}]*border-left/);
		expect(REVIEW_CSS).toContain(
			'.rv-thread[data-state="sent"] .bf-comment{box-shadow:inset 0 0 0 1px var(--inset-container),inset 0 -2px 0 var(--success)}',
		);
		expect(REVIEW_CSS).not.toMatch(/border-(?:left|top)\s*:/);
		expect(REVIEW_CSS).not.toContain("opacity:.86");
		expect(REVIEW_CSS).toContain(".rv-thread .bf-comment__quote{font-family:var(--font-mono)}");
		expect(REVIEW_CSS).toContain(
			".rv-compose{display:block;margin:0 var(--space-4) var(--space-1) calc(var(--diff-gutter) + var(--space-6));max-width:820px;font-family:var(--font-ui);white-space:normal}",
		);
		// The dialog's option is text in the prose face with its path reference in mono.
		expect(REVIEW_SHEET).toContain(".bf-option__ref{");
		expect(REVIEW_SHEET).toContain(".bf-option__text{");
		// At the phone fold the thread keeps the page's width, not the diff's.
		expect(REVIEW_CSS).toContain(".rv-thread,.rv-compose{margin-left:var(--space-4);max-width:100%}");
	});

	test("draws one file when the address names it, with one rail row and the way back", () => {
		const html = renderReviewPage({ ...input(), file: "lib/surface/http/mount.ts" });
		expect(html.match(/class="rv-file"/g)).toHaveLength(1);
		expect(html.match(/class="cb-rail-row"/g)).toHaveLength(1);
		expect(html).toContain('data-path="lib/surface/http/mount.ts"');
		expect(html).not.toContain("docs/serve.md");
		// The way back is the comparison alone: the file is what is being left behind.
		expect(html).toContain('id="rv-all-files"');
		expect(html).toContain('href="/code/review/new?scope=branch"');
		expect(html).not.toContain("file=lib/surface/http/mount.ts");
		// The count still names the scope, not the one file drawn from it.
		expect(html).toContain("1 of 2 files");
	});

	test("draws the whole scope when the named file is not in it", () => {
		const html = renderReviewPage({ ...input(), file: "gone.ts" });
		expect(html.match(/class="rv-file"/g)).toHaveLength(2);
		expect(html).not.toContain('id="rv-all-files"');
	});

	test("a focused page keeps the scope's rev, so the full page's writes are accepted", () => {
		// The one assertion that makes the focus a view: the snapshot is the whole scope
		// whether one file is drawn or all of them, so `store.write`'s `rev` comparison
		// cannot see a difference between the two pages.
		const full = reviewData(input());
		const focused = reviewData({ ...input(), file: "docs/serve.md" });
		expect(focused.rev).toBe(full.rev);
		expect(focused.rev).toBe("abc123");
		// The focus is a view, so the scope's size rides along: a page drawing one file still has to
		// say "1 of 2 files", and the client's count comes from here rather than from the rail.
		expect(focused.files).toBe(2);
	});

	test("each file's head offers the review's own whole mode, and nothing from another page", () => {
		const html = renderReviewPage(input());
		// The attribute is HTML-escaped for the document; a browser decodes it back before the route
		// reads it, so the round trip is asserted on the decoded form.
		const href = (/class="bf-btn" data-mode="whole" href="([^"]*)"/.exec(html)?.[1] ?? "").replaceAll("&amp;", "&");
		// The round trip is the contract: the router reads the selection and the mode back off the page's
		// own address, so the encoding belongs to `wholeHref` and not to the caller — and the mode is a
		// query on this page rather than a document beside it, which is what keeps one page.
		const url = new URL(href, "http://127.0.0.1");
		expect(url.pathname).toBe("/code/review/new");
		expect(url.searchParams.get("file")).toBe("lib/surface/http/mount.ts");
		expect(url.searchParams.get("scope")).toBe("branch");
		expect(url.searchParams.get("whole")).toBe("1");
		// The fixture's first changed row, which the client sharpens to the cursor as it moves.
		expect(url.searchParams.get("line")).toBe("2");
		// No token: the page is mounted already, so its link is a query on itself, not a credential.
		expect(url.searchParams.get("token")).toBeNull();
		expect(html).not.toContain('href="/files');
		expect(html).not.toContain(" download");
	});

	test("a focused page still counts the comments it does not draw", () => {
		// The Limits sentence has to be a fact: a draft on a hidden file is hidden from the
		// page and still the reader's, so the island and the send button keep it.
		const both = reviewData({ ...input({ review: review() }), file: "docs/serve.md" });
		expect(both.comments.map((comment) => comment.rel)).toEqual(["lib/surface/http/mount.ts"]);
		const html = renderReviewPage({ ...input({ review: review() }), file: "docs/serve.md" });
		expect(html.match(/class="rv-file"/g)).toHaveLength(1);
		// The one section is the file asked for; the draft on the other file is still the
		// reader's, so the button that sends it still counts it.
		expect(html).toContain('data-path="docs/serve.md"');
		expect(html).toContain("Send feedback 1");
	});

	test("a problem page names the reason and offers the way back, in the kit's empty block", () => {
		const html = renderReviewProblem({
			base: "/code/review",
			pageBase: "/code",
			title: "No diff to review",
			message: 'no base branch found — set "base"',
		});
		expect(html).toContain("No diff to review");
		expect(html).toContain("no base branch found");
		expect(html).toContain('href="/code/review/new"');
		// The header's theme toggle is a live control on this scriptless page: the tail loads only
		// the toggle wiring, from the page root, never the review client that needs an island.
		expect(html).toContain('id="theme-toggle"');
		expect(html).toContain('<script src="/code/theme-toggle.js"></script>');
		expect(html).not.toContain("/code/review.js");
		// The kit's empty block, not a page-local family no sheet draws — the same block the empty scope
		// above uses, and the names match the kit and the page's sheet.
		expect(html).toContain('class="bf-empty"');
		expect(html).toContain('class="bf-empty__title"');
		expect(html).toContain('class="bf-empty__sub"');
		expect(html).not.toContain("rv-empty");
	});
});

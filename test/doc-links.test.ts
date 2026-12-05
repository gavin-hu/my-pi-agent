/**
 * The doc tree's links, anchors, and tables.
 *
 * A contributor follows every one of these links and renders every one of these tables on
 * GitHub, and no compiler reads them: a renamed heading, a moved file, a raw `|` inside a cell,
 * or a path joined with the host's own separator is invisible until a reader hits it.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { posix as pathPosix } from "node:path";
import { describe, expect, test } from "bun:test";
import { anchorsIn, linksIn, resolveDocLink } from "../lib/kernel/core/markdown.ts";
import { posixPath } from "./helpers/files.ts";
import { filesIn, repo, textOf } from "./helpers/scan.ts";

/**
 * A path in posix form, from parts that may arrive with either separator.
 * The doc-link guard slices a path at `/` to find the linking doc's directory, so
 * the host's `join` returning backslashes on Windows would make every root doc's
 * links look broken.
 */
const docPath = (...parts: string[]): string => posixPath(pathPosix.join(...parts));

describe("doc links", () => {
	/** Every Markdown doc a user or contributor reads, from the root and the doc trees. */
	function docFiles(): string[] {
		const trees = ["docs", "extensions", "lib", "scripts", "skills", "test", ".github"].map((dir) =>
			docPath(repo, dir),
		);
		const rootDocs = readdirSync(repo)
			.filter((name) => name.endsWith(".md"))
			.map((name) => docPath(repo, name));
		return [...rootDocs, ...trees.flatMap((tree) => filesIn(tree))].filter((file) => file.endsWith(".md")).sort();
	}

	const FENCE = /^\s*(?:```|~~~)/;

	test("a doc path keeps one separator style whatever the host's join does", () => {
		expect(docPath("D:\\a\\my-pi-agent", "docs", "..", "README.md")).toBe("D:/a/my-pi-agent/README.md");
	});

	/** A table's `|---|:--:|` separator row, which fixes the column count its header opens. */
	function isSeparator(line: string): boolean {
		return line.trim().startsWith("|") && /^[\s|:-]+$/.test(line) && line.includes("-");
	}

	/** The unescaped `|` runs in a row: a `\|` is content, not a cell boundary. */
	function cellPipes(line: string): number {
		let count = 0;
		for (let at = 0; at < line.length; at++) {
			if (line[at] === "\\") at++;
			else if (line[at] === "|") count++;
		}
		return count;
	}

	test("every table row has as many cells as its header, fences excepted", () => {
		// A raw `|` inside a cell splits it, so the row renders with an extra column and
		// the text meant for the last one lands where a reader does not expect it. The
		// separator row fixes the count; one `\|` keeps a literal pipe inside the cell.
		const offenders: string[] = [];
		for (const file of docFiles()) {
			const relative = file.slice(repo.length + 1);
			const lines = textOf(file).split("\n");
			let fenced = false;
			for (const [index, line] of lines.entries()) {
				if (FENCE.test(line)) {
					fenced = !fenced;
					continue;
				}
				if (fenced || !line.trim().startsWith("|")) continue;
				if (!isSeparator(lines[index + 1] ?? "")) continue;
				const cells = cellPipes(line);
				for (let row = index + 1; row < lines.length && lines[row].trim().startsWith("|"); row++) {
					const got = cellPipes(lines[row]);
					if (got !== cells) {
						offenders.push(
							`${relative}:${row + 1}: ${got} pipes in a ${cells}-column row; escape a literal one as \\|`,
						);
					}
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("every relative doc link resolves, anchor included", () => {
		const offenders: string[] = [];
		for (const file of docFiles()) {
			const relative = file.slice(repo.length + 1);
			// A root doc links from the repository's own directory, which has no name to slice off.
			const slash = relative.lastIndexOf("/");
			const dir = slash === -1 ? "" : relative.slice(0, slash);
			for (const link of linksIn(textOf(file))) {
				// An anchor on the page itself resolves to this file. A relative link that names nothing
				// inside the repository is an escape; anything else (a URL, a mail address) is no link this
				// guard answers for — one rule, which the landing door reads too (`lib/kernel/core/markdown.ts`).
				const inside = resolveDocLink(dir, link.target);
				const relativeTarget = link.target.startsWith("./") || link.target.startsWith("../");
				if (relativeTarget && inside === undefined) {
					offenders.push(`${relative}: ${link.link} (outside the repository)`);
					continue;
				}
				if (!relativeTarget && link.target !== "") continue;
				const path = link.target === "" ? file : docPath(repo, inside ?? "");
				if (!existsSync(path)) {
					offenders.push(`${relative}: ${link.link} (no such path)`);
					continue;
				}
				if (link.anchor !== "" && (!statSync(path).isFile() || !anchorsIn(textOf(path)).has(link.anchor))) {
					offenders.push(`${relative}: ${link.link} (no such anchor)`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});

/**
 * The packaged-skill surface against `CONTRIBUTING.md#adding-a-packaged-skill`
 * and the question tool's limits. Every `packages/*\/skills/<name>/SKILL.md` is
 * held to its docs page on the template, its row in both entry READMEs and its
 * entries in `docs/skills/README.md` and `docs/_data/docs.json`; `init`'s
 * question bank and `D` rules are held to the shape its `SKILL.md` promises.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "../../..");
const PACKAGES_ROOT = join(REPO_ROOT, "packages");
const DOCS_ROOT = join(REPO_ROOT, "docs");
const SKILLS_DOCS = join(DOCS_ROOT, "skills");

function read(path: string): string {
	return readFileSync(path, "utf8");
}

function lineCount(text: string): number {
	const trimmed = text.endsWith("\n") ? text.slice(0, -1) : text;
	return trimmed.split("\n").length;
}

interface Skill {
	name: string;
	pack: string;
	sourcePath: string;
	skillMarkdown: string;
}

function findSkills(): Skill[] {
	const skills: Skill[] = [];
	for (const pack of readdirSync(PACKAGES_ROOT).sort()) {
		const skillsDir = join(PACKAGES_ROOT, pack, "skills");
		if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) continue;
		for (const name of readdirSync(skillsDir).sort()) {
			const dir = join(skillsDir, name);
			if (!statSync(dir).isDirectory()) continue;
			const sourcePath = join(dir, "SKILL.md");
			if (!existsSync(sourcePath)) continue;
			skills.push({ name, pack, sourcePath, skillMarkdown: read(sourcePath) });
		}
	}
	return skills;
}

function frontmatter(text: string): Record<string, string> {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
	expect(match, "SKILL.md opens with frontmatter").not.toBeNull();
	const fields: Record<string, string> = {};
	for (const line of (match?.[1] ?? "").split("\n")) {
		const at = line.indexOf(":");
		if (at < 0) continue;
		const value = line.slice(at + 1).trim();
		fields[line.slice(0, at).trim()] = value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
	}
	return fields;
}

function sectionLines(text: string, heading: string): string[] {
	const lines = text.split("\n");
	const start = lines.findIndex((line) => line.trim() === heading);
	expect(start, `has ${heading}`).toBeGreaterThan(-1);
	const body: string[] = [];
	for (let index = start + 1; index < lines.length; index++) {
		const line = lines[index];
		if (line.startsWith("## ")) break;
		body.push(line);
	}
	return body;
}

function tableRows(lines: string[]): string[][] {
	const rows: string[][] = [];
	for (const line of lines) {
		if (!line.startsWith("|")) continue;
		if (/^\|[\s:-]+\|/.test(line)) continue;
		const inner = line.endsWith("|") ? line.slice(1, -1) : line.slice(1);
		rows.push(inner.split("|").map((cell) => cell.trim()));
	}
	return rows.slice(1);
}

function templateProblem(headings: string[]): string | null {
	const core = ["What you can do", "Try it", "Reference", "Learn more"];
	const optional = ["Limits", "Settings"];
	let at = 0;
	for (const heading of headings) {
		if (at < core.length && heading === core[at]) {
			at++;
			continue;
		}
		if (at === 3 && optional.includes(heading)) continue;
		return `unexpected heading ${heading}`;
	}
	return at === core.length ? null : `missing ${core[at]}`;
}

const SKILLS = findSkills();

describe("packaged skills", () => {
	test("are discovered with valid frontmatter", () => {
		expect(SKILLS.length).toBeGreaterThan(0);
		expect(new Set(SKILLS.map((skill) => skill.name)).size).toBe(SKILLS.length);
		for (const skill of SKILLS) {
			expect(existsSync(skill.sourcePath), skill.sourcePath).toBe(true);
			const fields = frontmatter(skill.skillMarkdown);
			expect(fields.name, skill.name).toBe(skill.name);
			expect(fields.description?.trim().length ?? 0, `${skill.name} description`).toBeGreaterThan(0);
			expect(fields.description?.length ?? 0, `${skill.name} description`).toBeLessThanOrEqual(1024);
		}
	});

	test("each skill page follows the template and the 120-line cap", () => {
		for (const skill of SKILLS) {
			const pagePath = join(SKILLS_DOCS, `${skill.name}.md`);
			expect(existsSync(pagePath), pagePath).toBe(true);
			if (!existsSync(pagePath)) continue;
			const page = read(pagePath);
			expect(lineCount(page), `${skill.name} page lines`).toBeLessThanOrEqual(120);
			const headings = [...page.matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
			expect(templateProblem(headings), `${skill.name} page headings: ${headings.join(", ")}`).toBeNull();
			expect(page, `${skill.name} page names /skill:<name>`).toContain(`/skill:${skill.name}`);
		}
	});

	test("the catalogs list every skill everywhere and nothing stale", () => {
		expect(existsSync(join(REPO_ROOT, "README.md")), "repo root README.md").toBe(true);
		const readme = read(join(REPO_ROOT, "README.md"));
		const readmeZh = read(join(REPO_ROOT, "README.zh-CN.md"));
		const index = read(join(SKILLS_DOCS, "README.md"));
		const docs = JSON.parse(read(join(DOCS_ROOT, "_data/docs.json"))) as {
			pages: { path: string; title: string; group: string }[];
		};
		const documented = new Set(docs.pages.filter((page) => page.group === "Skills").map((page) => page.path));
		for (const skill of SKILLS) {
			const link = `./packages/${skill.pack}/skills/${skill.name}/SKILL.md`;
			expect(readme, `README.md links ${skill.name}`).toContain(link);
			expect(readmeZh, `README.zh-CN.md links ${skill.name}`).toContain(link);
			expect(index, `docs/skills/README.md links ${skill.name}`).toContain(`(./${skill.name}.md)`);
			const path = `skills/${skill.name}.md`;
			expect(documented.has(path), `docs.json lists ${skill.name}`).toBe(true);
			const entry = docs.pages.find((page) => page.path === path);
			expect(entry?.title, `docs.json title ${skill.name}`).toBe(skill.name);
		}
		const pages = readdirSync(SKILLS_DOCS)
			.filter((file) => file.endsWith(".md") && file !== "README.md")
			.map((file) => file.slice(0, -".md".length))
			.sort();
		expect(pages).toEqual(SKILLS.map((skill) => skill.name).sort());
		for (const path of documented) {
			const name = path.replace(/^skills\//, "").replace(/\.md$/, "");
			if (name === "README") continue;
			expect(
				SKILLS.some((skill) => skill.name === name),
				`stale docs.json entry ${path}`,
			).toBe(true);
		}
	});
});

describe("init question bank", () => {
	const questions = join(PACKAGES_ROOT, "pi-bytefly/skills/init/references/questions.md");
	const text = read(questions);
	const questionRows = tableRows(sectionLines(text, "## Questions"));
	const headers = questionRows.map((cells) => cells[0]);

	test("headers and options stay inside the question tool's limits", () => {
		expect(questionRows.length).toBeGreaterThan(0);
		for (const cells of questionRows) {
			const [header, shape] = cells;
			expect(header.length, `${header} header length`).toBeLessThanOrEqual(12);
			expect(header.trim().length, "empty header").toBeGreaterThan(0);
			if (shape === "Free-form") continue;
			const colon = shape.indexOf(":");
			expect(colon, `${header} shape names its options`).toBeGreaterThan(0);
			const kind = shape.slice(0, colon).trim();
			expect(["Single-select", "Multi-select"], `${header} kind`).toContain(kind);
			const options = shape
				.slice(colon + 1)
				.split(";")
				.map((option) => option.trim().replace(/`/g, ""));
			expect(options.length, `${header} option count`).toBeGreaterThanOrEqual(2);
			expect(options.length, `${header} option count`).toBeLessThanOrEqual(4);
			expect(new Set(options.map((option) => option.toLowerCase())).size, `${header} unique options`).toBe(
				options.length,
			);
			for (const option of options) {
				expect(option.length, `${header} option label`).toBeGreaterThan(0);
				expect(option.toLowerCase(), `${header} Other escape`).not.toBe("other");
			}
		}
		expect(new Set(headers.map((header) => header.toLowerCase())).size, "unique headers").toBe(headers.length);
	});

	test("default sets name known headers, at most four, with no repeats", () => {
		const known = new Set(headers.map((header) => header.toLowerCase()));
		const rows = tableRows(sectionLines(text, "## Default sets"));
		expect(rows.length).toBeGreaterThan(0);
		const used = new Set<string>();
		for (const cells of rows) {
			const names = cells[1].split(",").map((name) => name.trim());
			expect(names.length, `${cells[0]}: at least one header`).toBeGreaterThan(0);
			expect(names.length, `${cells[0]}: at most four headers`).toBeLessThanOrEqual(4);
			const seen = new Set<string>();
			for (const name of names) {
				const key = name.toLowerCase();
				expect(known.has(key), `${cells[0]} names ${name}`).toBe(true);
				expect(seen.has(key), `${cells[0]} repeats ${name}`).toBe(false);
				seen.add(key);
				used.add(key);
			}
		}
		expect(
			[...known].filter((header) => !used.has(header)),
			"question headers no default set asks",
		).toEqual([]);
	});

	test("modifiers that drop a header name a real one", () => {
		const known = new Set(headers.map((header) => header.toLowerCase()));
		for (const cells of tableRows(sectionLines(text, "## Modifiers"))) {
			const drop = /^drop:\s*(.+)$/.exec(cells[1]);
			if (!drop) continue;
			expect(known.has(drop[1].trim().toLowerCase()), `drop ${drop[1]}`).toBe(true);
		}
	});
});

describe("init draft rules", () => {
	const draft = read(join(PACKAGES_ROOT, "pi-bytefly/skills/init/references/draft.md"));
	const rules = [...draft.matchAll(/^### D(\d+)$/gm)].map((match) => Number(match[1]));

	test("D rules are contiguous and their range is cited consistently", () => {
		expect(rules.length).toBeGreaterThan(0);
		expect(rules).toEqual(rules.map((_, index) => index + 1));
		const range = `\`D1\`–\`D${rules.length}\``;
		const skill = read(join(PACKAGES_ROOT, "pi-bytefly/skills/init/SKILL.md"));
		const page = read(join(SKILLS_DOCS, "init.md"));
		for (const [name, content] of [
			["SKILL.md", skill],
			["docs/skills/init.md", page],
			["draft.md", draft],
		]) {
			expect(content, `${name} cites ${range}`).toContain(range);
		}
	});
});

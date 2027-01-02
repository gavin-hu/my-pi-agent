/**
 * The packaged skill surface: each pack declares its skills directory, every
 * skill carries a portable name and description, every relative reference
 * resolves, and the entry docs name the count the tree actually ships.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

/** The repository root: this suite sits in `scripts/`. */
const REPO = join(import.meta.dir, "..");

const PACKS = [
	"packages/pi-bytefly",
	"packages/pi-bytefly-code",
	"packages/pi-bytefly-team",
	"packages/pi-bytefly-wechat",
] as const;

const EN_NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"] as const;
const ZH_NUMBERS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"] as const;

interface Manifest {
	readonly pi?: { readonly skills?: readonly string[] };
}

interface Skill {
	/** Pack root, repository-relative. */
	readonly root: string;
	/** Skill directory name, matching the frontmatter name. */
	readonly name: string;
	/** Directory, repository-relative. */
	readonly dir: string;
	/** SKILL.md, repository-relative. */
	readonly file: string;
}

function readManifest(root: string): Manifest {
	return JSON.parse(readFileSync(join(REPO, root, "package.json"), "utf-8")) as Manifest;
}

/** The repository-relative directories one manifest declares for `pi.skills`. */
function declaredSkillDirs(root: string): string[] {
	const entries = readManifest(root).pi?.skills ?? [];
	return entries.map((entry) => {
		const declared = posix.normalize(entry.replace(/^\.\//, ""));
		return root === "" ? declared : posix.join(root, declared);
	});
}

function allSkills(): Skill[] {
	const skills: Skill[] = [];
	for (const root of PACKS) {
		for (const declared of declaredSkillDirs(root)) {
			const abs = join(REPO, declared);
			if (!existsSync(abs)) continue;
			for (const entry of readdirSync(abs, { withFileTypes: true })) {
				if (!entry.isDirectory()) continue;
				const file = posix.join(declared, entry.name, "SKILL.md");
				if (!existsSync(join(REPO, file))) continue;
				skills.push({
					root,
					name: entry.name,
					dir: posix.join(declared, entry.name),
					file,
				});
			}
		}
	}
	return skills;
}

function walkMarkdown(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(join(REPO, dir), { withFileTypes: true })) {
		const rel = posix.join(dir, entry.name);
		if (entry.isDirectory()) files.push(...walkMarkdown(rel));
		else if (entry.isFile() && entry.name.endsWith(".md")) files.push(rel);
	}
	return files;
}

function frontmatter(markdown: string): string | undefined {
	return markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
}

function scalar(frontmatterText: string, field: string): string | undefined {
	const match = frontmatterText.match(new RegExp(`^${field}:\\s*(.+)$`, "m"));
	if (!match?.[1]) return undefined;
	const raw = match[1].trim();
	if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
		return raw.slice(1, -1);
	}
	return raw;
}

function word(table: readonly string[], count: number, label: string): string {
	const value = table[count];
	if (value === undefined) throw new Error(`${label}: no number word for ${count}`);
	return value;
}

function readText(path: string): string {
	return readFileSync(join(REPO, path), "utf-8");
}

function sectionLines(text: string, heading: string): string[] {
	const lines = text.split("\n");
	const start = lines.findIndex((line) => line.trim() === heading);
	expect(start, `has ${heading}`).toBeGreaterThan(-1);
	const body: string[] = [];
	for (let index = start + 1; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		if (line.startsWith("## ")) break;
		body.push(line);
	}
	return body;
}

function tableRows(lines: readonly string[]): string[][] {
	const rows: string[][] = [];
	for (const line of lines) {
		if (!line.startsWith("|")) continue;
		if (/^\|[\s:-]+\|/.test(line)) continue;
		const inner = line.endsWith("|") ? line.slice(1, -1) : line.slice(1);
		rows.push(inner.split("|").map((cell) => cell.trim()));
	}
	return rows.slice(1);
}

describe("packaged skills", () => {
	test("declares each pack's skills directory in its manifest and the root manifest", () => {
		const rootSkills = new Set(declaredSkillDirs(""));
		for (const root of PACKS) {
			for (const declared of declaredSkillDirs(root)) {
				expect(existsSync(join(REPO, declared)), `${root}: ${declared}`).toBe(true);
				expect(rootSkills.has(declared), `${root}: ${declared} in root pi.skills`).toBe(true);
			}
		}
		for (const skill of allSkills()) {
			const declared = declaredSkillDirs(skill.root);
			expect(declared.includes(skill.dir.split("/").slice(0, -1).join("/")), skill.file).toBe(true);
		}
	});

	test("gives every skill a portable frontmatter name and description", () => {
		for (const skill of allSkills()) {
			const markdown = readFileSync(join(REPO, skill.file), "utf-8");
			const meta = frontmatter(markdown);
			expect(meta, `${skill.file}: frontmatter`).toBeDefined();
			const name = scalar(meta ?? "", "name");
			const description = scalar(meta ?? "", "description");
			expect(name, `${skill.file}: name`).toBe(skill.name);
			expect(name ?? "", `${skill.file}: name pattern`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect((name ?? "").length, `${skill.file}: name length`).toBeLessThanOrEqual(64);
			expect((description ?? "").length, `${skill.file}: description`).toBeGreaterThan(0);
			expect((description ?? "").length, `${skill.file}: description length`).toBeLessThanOrEqual(1024);
		}
	});

	test("resolves every relative Markdown link in a skill", () => {
		const link = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu;
		for (const skill of allSkills()) {
			for (const file of walkMarkdown(skill.dir)) {
				const text = readFileSync(join(REPO, file), "utf-8");
				for (const match of text.matchAll(link)) {
					const target = match[1];
					if (target === undefined || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/iu.test(target)) continue;
					const path = target.split("#")[0] ?? target;
					const resolved = posix.normalize(posix.join(posix.dirname(file), path));
					expect(existsSync(join(REPO, resolved)), `${file} -> ${target}`).toBe(true);
				}
			}
		}
	});

	test("entry docs name the skill count the tree ships", () => {
		const skills = allSkills();
		const count = skills.length;
		const baseCount = skills.filter((skill) => skill.root === "packages/pi-bytefly").length;
		const en = word(EN_NUMBERS, count, "README.md");
		const zh = word(ZH_NUMBERS, count, "README.zh-CN.md");
		const enBase = word(EN_NUMBERS, baseCount, "base README.md");
		const site = readFileSync(join(REPO, "site/index.html"), "utf-8");
		const root = readFileSync(join(REPO, "README.md"), "utf-8");
		const chinese = readFileSync(join(REPO, "README.zh-CN.md"), "utf-8");
		const base = readFileSync(join(REPO, "packages/pi-bytefly/README.md"), "utf-8");
		expect(site).toContain(`· ${count} skills ·`);
		expect(root).toContain(`${en} packaged skills`);
		expect(root).toContain(`${en} skills and six themes`);
		expect(chinese).toContain(`${zh}个随包技能`);
		expect(chinese).toContain(`${zh}个技能与六个主题`);
		expect(base).toContain(`${enBase} skills that load on demand`);
		expect(base).toContain(`the all-in-one carries all ${en}`);
	});
});

describe("init question bank", () => {
	const questions = readText("packages/pi-bytefly/skills/init/references/questions.md");
	const questionRows = tableRows(sectionLines(questions, "## Questions"));
	const headers = questionRows.map((cells) => cells[0] ?? "");

	test("headers and options stay inside the question tool's limits", () => {
		expect(questionRows.length).toBeGreaterThan(0);
		for (const cells of questionRows) {
			const header = cells[0] ?? "";
			const shape = cells[1] ?? "";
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
				expect(option.length, `${header} option label`).toBeLessThanOrEqual(80);
				expect(option.toLowerCase(), `${header} Other escape`).not.toBe("other");
			}
		}
		expect(new Set(headers.map((header) => header.toLowerCase())).size, "unique headers").toBe(headers.length);
	});

	test("default sets name known headers, at most four, with no repeats", () => {
		const known = new Set(headers.map((header) => header.toLowerCase()));
		const rows = tableRows(sectionLines(questions, "## Default sets"));
		expect(rows.length).toBeGreaterThan(0);
		const used = new Set<string>();
		for (const cells of rows) {
			const condition = cells[0] ?? "";
			const names = (cells[1] ?? "").split(",").map((name) => name.trim());
			expect(names.length, `${condition}: at least one header`).toBeGreaterThan(0);
			expect(names.length, `${condition}: at most four headers`).toBeLessThanOrEqual(4);
			const seen = new Set<string>();
			for (const name of names) {
				const key = name.toLowerCase();
				expect(known.has(key), `${condition} names ${name}`).toBe(true);
				expect(seen.has(key), `${condition} repeats ${name}`).toBe(false);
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
		for (const cells of tableRows(sectionLines(questions, "## Modifiers"))) {
			const drop = /^drop:\s*(.+)$/.exec(cells[1] ?? "");
			if (!drop) continue;
			expect(known.has((drop[1] ?? "").trim().toLowerCase()), `drop ${drop[1] ?? ""}`).toBe(true);
		}
	});
});

describe("init draft rules", () => {
	const draft = readText("packages/pi-bytefly/skills/init/references/draft.md");
	const skill = readText("packages/pi-bytefly/skills/init/SKILL.md");
	const rules = [...draft.matchAll(/^### D(\d+)$/gm)].map((match) => Number(match[1]));

	test("D rules are contiguous and their range is cited consistently", () => {
		expect(rules.length).toBeGreaterThan(0);
		expect(rules).toEqual(rules.map((_, index) => index + 1));
		const range = ["`D1`–`D", String(rules.length), "`"].join("");
		expect(skill, `SKILL.md cites ${range}`).toContain(range);
		expect(draft, `draft.md cites ${range}`).toContain(range);
		expect(skill, "SKILL.md links the question bank").toContain("](./references/questions.md)");
		expect(skill, "SKILL.md links the draft rules").toContain("](./references/draft.md)");
	});
});

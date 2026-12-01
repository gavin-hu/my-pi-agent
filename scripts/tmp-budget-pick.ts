/** Temp: for each over-budget entry, the single-parent subtrees worth deferring. Deleted before the commit. */

import { join, relative } from "node:path";
import { importEdges, resolveFile, staticGraph } from "../test/helpers/graph.ts";

const OVER: ReadonlyArray<readonly [string, number]> = [
	["job", 1],
	["session-bus", 1],
];

const ROOT = process.cwd();
const repo = (path: string): string => relative(ROOT, path);

for (const [name, deficit] of OVER) {
	const entry = join(ROOT, "extensions", name, "index.ts");
	const graph = new Set<string>([...staticGraph(entry)].map(repo));
	const children = new Map<string, string[]>();
	const parents = new Map<string, string[]>();
	for (const module of graph) {
		for (const edge of importEdges(join(ROOT, module))) {
			if (!edge.loadsValue) continue;
			const resolved = resolveFile(join(ROOT, module), edge.specifier);
			if (resolved === null) continue;
			const target = repo(resolved);
			if (!graph.has(target)) continue;
			children.set(module, [...(children.get(module) ?? []), target]);
			parents.set(target, [...(parents.get(target) ?? []), module]);
		}
	}
	const size = (start: string): number => {
		const seen = new Set<string>();
		const queue = [start];
		while (queue.length > 0) {
			const next = queue.pop()!;
			if (seen.has(next)) continue;
			seen.add(next);
			queue.push(...(children.get(next) ?? []));
		}
		return seen.size;
	};
	const candidates = [...parents.entries()]
		.filter(([module, owners]) => owners.length === 1 && module !== repo(entry))
		.map(([module, owners]) => ({ module, owner: owners[0]!, size: size(module) }))
		.filter((candidate) => candidate.size >= deficit)
		.sort((a, b) => a.size - b.size)
		.slice(0, 16);
	console.log(`\n== ${name} (needs ${deficit})`);
	for (const candidate of candidates) console.log(`   -${candidate.size}  ${candidate.owner} -> ${candidate.module}`);
}

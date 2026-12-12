/**
 * The cycle law: no two source modules load each other's values.
 *
 * A static value edge is the only way one module can read another's binding before the runtime has
 * initialised it, so a cycle is the one shape that can produce `Cannot access 'X' before initialization`
 * on a sound tree — and, read the other way, a tree with no cycles is proof that an init-order failure
 * came from a stale pane rather than from the modules themselves (#1608, `a4b475`). The rule the code
 * keeps is the layering one: a value moves down, a type may cross.
 *
 * The fixture is the shape that matters, not a minimal pair for its own sake: two modules that read
 * each other's *values*, which is what `import type` cannot hide — a value used through a type-only
 * import is a `tsc` error, so the only way to smuggle one is to write a real value import, and this
 * law is what forbids that pair.
 */

import type { Law } from "../law.ts";
import type { Tree } from "../tree.ts";
import { withFiles } from "../tree.ts";
import { valueCycles, valueSources } from "../graph.ts";

export const importCycles: Law = {
	id: "import-cycles",
	why: "no two source modules load each other's values, so an init-order failure is never a module that could not be read yet",
	check(tree: Tree): string[] {
		const modules = valueSources(tree);
		// A cycle list cannot tell "no cycles" from "no modules", so the walk says how far it got.
		const floor =
			modules.length <= 100
				? [`${modules.length} modules under extensions/ and lib/; the walk stopped resolving`]
				: [];
		return [...floor, ...valueCycles(tree).map((set) => `${set.join(" → ")} → ${set[0] ?? ""}`)];
	},
	broken(tree) {
		return withFiles(tree, {
			"lib/base/cycle-a.ts": 'import { b } from "./cycle-b.ts";\n\nexport function a(): string {\n\treturn b();\n}\n',
			"lib/base/cycle-b.ts": 'import { a } from "./cycle-a.ts";\n\nexport function b(): string {\n\treturn a();\n}\n',
		});
	},
};

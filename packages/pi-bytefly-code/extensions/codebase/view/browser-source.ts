/**
 * The codebase page's browser source files and the one composer both clients use.
 *
 * The shell, its browse fragments, and the review composition live as real `.js` files under
 * `browser/` rather than as `String.raw` template bodies, so their syntax is a file rather than
 * literal text. The loader resolves each path from this module's own location, caches the text,
 * and removes the file's trailing newline so the served text keeps the old template's exact end.
 *
 * `composeClient` is the one seam a template crosses: every `__SLOT__` it names must be filled,
 * no fill may name a slot the template does not carry, nothing may be left unfilled, and the
 * result may not carry a transpiler namespace read the page never defines.
 */

import { readFileSync } from "node:fs";

const sources = new Map<string, string>();

/** The text of one file under `./browser/`, without its file terminator, cached after its first read. */
export function browserSource(name: string): string {
	const cached = sources.get(name);
	if (cached !== undefined) return cached;
	const text = readFileSync(new URL(`./browser/${name}`, import.meta.url), "utf8");
	const source = text.endsWith("\n") ? text.slice(0, -1) : text;
	sources.set(name, source);
	return source;
}

const SLOT = /^__[A-Z][A-Z0-9_]*__$/;
const HOLE = /__[A-Z][A-Z0-9_]*__/;
// A transpiler's module namespace (`_clientState.byId`) never carries a `$`; the `$` names the
// temporary bindings an optional-chain transform emits (`_nodes$index.textContent`).
const NAMESPACE = /(?:^|[^\w$.])_[A-Za-z][\w]*\.[A-Za-z$][\w$]*/m;

/** Fill one template's named slots, refusing any drift in either direction or a stray namespace read. */
export function composeClient(template: string, slots: Readonly<Record<string, string>>): string {
	let source = template;
	for (const [token, value] of Object.entries(slots)) {
		if (!SLOT.test(token)) throw new Error(`client slot "${token}" is not a __TOKEN__ name`);
		if (!source.includes(token)) throw new Error(`client template carries no ${token} slot`);
		source = source.split(token).join(value);
	}
	const hole = HOLE.exec(source);
	if (hole !== null) throw new Error(`client template left ${hole[0]} unfilled`);
	const namespace = NAMESPACE.exec(source);
	if (namespace !== null) {
		throw new Error(`client source carries a transpiled namespace reference: ${namespace[0].trim()}`);
	}
	return source;
}

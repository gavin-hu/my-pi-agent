/**
 * Two Markdown hosts, described in one vocabulary, so a corpus can compare them.
 *
 * The review draws a document from an island of blocks into DOM; the browse file view writes the
 * same document as an HTML string on the server. They are two mediums and can never be one
 * executable walk, so what a suite can hold is what the *document* says: the sequence of blocks,
 * each block's primitive, and the text inside it — never the serialized markup, which differs on
 * attribute order, on ids the outline owns, and on wrappers each page keeps for itself.
 *
 * The one fold here is a **run of adjacent lists**: the review draws one list per block, because a
 * comment anchors to an item, while browse stitches a run into one `<ul>`. A reader sees one list in
 * both cases, so the comparator folds a run and says so, rather than loosening the comparison
 * everywhere. Everything else is compared as written: a fence that comes back a paragraph, or a
 * heading whose level was lost, is a divergence with a path to it.
 */

/** One node of a rendered document, whatever the host wrote it in. */
export interface Structure {
	/** The element's tag, lower case; `#text` for a text node. */
	tag: string;
	/** The element's class list as written, joined by single spaces (`""` when it has none). */
	class: string;
	/** A text node's own text, or an element's whole text with whitespace collapsed. */
	text: string;
	children: Structure[];
}

/** One block of a document, in the terms the corpus compares: what it is, and what it says. */
export interface Block {
	/**
	 * The primitive a reader sees: `heading`, `paragraph`, `fence`, `table`, `list`, `quote`, `hr`,
	 * or the raw tag for anything this vocabulary does not name.
	 */
	primitive: string;
	/** The block's text, whitespace collapsed, so a run of lines and a wrapped run agree. */
	text: string;
}

/** The tags a document block is written as, and the primitive each one is to a reader. */
const PRIMITIVE: Readonly<Record<string, string>> = {
	h1: "heading",
	h2: "heading",
	h3: "heading",
	h4: "heading",
	h5: "heading",
	h6: "heading",
	p: "paragraph",
	pre: "fence",
	ul: "list",
	ol: "list",
	blockquote: "quote",
	hr: "hr",
};

/** Elements that never carry children, so the parser never pushes them. */
const VOID = new Set(["hr", "input", "br", "img", "meta", "link"]);

/** A document block's class names that stand for the block itself rather than something inside it. */
const WRAPPERS: Readonly<Record<string, string>> = {
	"md-table-frame": "table",
	"bf-row": "row",
};

/** Whitespace collapsed to one space, and trimmed: a wrapped run and a joined run read the same. */
function collapsed(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

/** The primitive one element stands for, in this document vocabulary. */
function primitiveOf(node: Structure): string {
	for (const name of node.class.split(" ")) {
		const wrapper = WRAPPERS[name];
		if (wrapper !== undefined) return wrapper;
	}
	return PRIMITIVE[node.tag] ?? node.tag;
}

/** A node's own text, descended: an element's label is everything a reader would read in it. */
function textOf(node: Structure): string {
	if (node.tag === "#text") return node.text;
	return collapsed(node.children.map((child) => (child.tag === "#text" ? child.text : textOf(child))).join(" "));
}

/**
 * The blocks of a rendered document, top level only, with adjacent lists folded into one.
 *
 * A block is a top-level node whose tag is a document primitive (or a page's wrapper for one): the
 * frame around a table, not the table inside it. Anything else at the top level — a page's own
 * chrome, a comment rail — is not the document and is skipped by the caller before it gets here.
 */
export function blocks(root: Structure): Block[] {
	const found: Block[] = [];
	for (const node of root.children) {
		if (node.tag === "#text") continue;
		const primitive = primitiveOf(node);
		if (!(primitive in PRIMITIVE || primitive === "table" || primitive === "row")) continue;
		const previous = found[found.length - 1];
		// A run of lists is one list to a reader: the review draws an item per block, browse a run.
		if (primitive === "list" && previous?.primitive === "list") {
			previous.text = collapsed(`${previous.text} ${textOf(node)}`);
			continue;
		}
		found.push({ primitive, text: textOf(node) });
	}
	return found;
}

/** Every node of a tree depth-first, as `parent > tag.class` paths, for a divergence report. */
function paths(node: Structure, at = ""): { path: string; node: Structure }[] {
	const here =
		node.tag === "#text"
			? at
			: `${at}${at === "" ? "" : " > "}${node.tag}${node.class === "" ? "" : `.${node.class.split(" ")[0]}`}`;
	return [{ path: here, node }, ...node.children.flatMap((child) => paths(child, here))];
}

/** The first place two documents' block lists disagree, or `""` when they say the same thing. */
export function compareBlocks(want: readonly Block[], got: readonly Block[]): string {
	const length = Math.max(want.length, got.length);
	for (let index = 0; index < length; index += 1) {
		const a = want[index];
		const b = got[index];
		if (a === undefined) return `block ${index}: missing, expected ${b?.primitive ?? ""}`;
		if (b === undefined) return `block ${index}: unexpected ${a.primitive}`;
		if (a.primitive !== b.primitive) return `block ${index}: primitive ${a.primitive} ≠ ${b.primitive}`;
		if (a.text !== b.text)
			return `block ${index} (${a.primitive}): text ${JSON.stringify(a.text)} ≠ ${JSON.stringify(b.text)}`;
	}
	return "";
}

/** The first place two rendered trees disagree, for a suite that wants the node and not the word. */
export function divergence(want: Structure, got: Structure): string {
	const a = paths(want);
	const b = paths(got);
	for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
		const left = a[index];
		const right = b[index];
		if (left === undefined) return `${right?.path ?? ""}: unexpected`;
		if (right === undefined) return `${left.path}: missing`;
		if (left.node.tag !== right.node.tag) return `${left.path}: tag ${left.node.tag} ≠ ${right.node.tag}`;
		if (left.node.tag === "#text" && collapsed(left.node.text) !== collapsed(right.node.text)) {
			return `${left.path}: text ${JSON.stringify(collapsed(left.node.text))} ≠ ${JSON.stringify(collapsed(right.node.text))}`;
		}
	}
	return "";
}

/**
 * The tree of an HTML string a server wrote.
 *
 * Only what the two Markdown emitters write: elements with `class`, text, and the void tags. A
 * comment, a doctype or a script is not a document and is dropped rather than guessed at — a host
 * that started writing one would show up as a divergence in the blocks, not as a parse.
 */
export function structure(html: string): Structure {
	const root: Structure = { tag: "#root", class: "", text: "", children: [] };
	const stack: Structure[] = [root];
	const attribute = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
	let at = 0;
	for (let match = attribute.exec(html); match !== null; match = attribute.exec(html)) {
		const [whole, closing, rawTag, rawAttributes] = match;
		const text = html.slice(at, match.index);
		at = match.index + whole.length;
		if (text !== "") stack[stack.length - 1]?.children.push({ tag: "#text", class: "", text, children: [] });
		const tag = (rawTag ?? "").toLowerCase();
		if (closing === "/") {
			const open = stack.pop();
			if (open === undefined || open.tag !== tag) throw new Error(`unbalanced </${tag}> in ${html.slice(0, 120)}`);
			continue;
		}
		const classes = /class\s*=\s*"([^"]*)"/.exec(rawAttributes ?? "")?.[1] ?? "";
		const node: Structure = { tag, class: classes, text: "", children: [] };
		stack[stack.length - 1]?.children.push(node);
		if (!VOID.has(tag) && match[4] !== "/") stack.push(node);
	}
	const rest = html.slice(at);
	if (rest !== "") stack[stack.length - 1]?.children.push({ tag: "#text", class: "", text: rest, children: [] });
	if (stack.length !== 1) throw new Error(`unclosed <${stack[stack.length - 1]?.tag ?? ""}> in ${html.slice(0, 120)}`);
	return root;
}
